import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Inject,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { writeAuctionAudit, writeOutbox } from './outbox/outbox-writer.util.js';
import {
  ELIGIBILITY_PORT,
  type EligibilityPort,
} from './eligibility/eligibility.port.js';

export interface Actor {
  id: string;
  permissions: string[];
  roles: string[];
}

export interface CreateAuctionInput {
  productId: string;
  skuId: string;
  startingPrice: string;
  bidIncrement: string;
  startAt: string;
  endAt: string;
  visibility?: 'PUBLIC' | 'RESTRICTED';
  invitedUserIds?: string[];
}
export interface UpdateAuctionInput {
  startingPrice?: string;
  bidIncrement?: string;
  startAt?: string;
  endAt?: string;
  visibility?: 'PUBLIC' | 'RESTRICTED';
  invitedUserIds?: string[];
}

export interface PlaceBidInput {
  amount: string;
}

interface BidRow {
  id: string;
  auction_id: string;
  bidder_id: string;
  amount: string;
  placed_at: Date | string;
}

const MAX_MONEY_CENTS = 99_999_999_999_999n;
const BID_CURRENCY = 'VND';
const MAX_BID_VERSION_ATTEMPTS = 3;

function parseMoneyCents(value: string): bigint {
  if (!/^\d+(\.\d{1,2})?$/.test(value)) {
    throw new BadRequestException('Amount must be a decimal string.');
  }
  const [whole, fraction = ''] = value.split('.');
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (cents > MAX_MONEY_CENTS) {
    throw new BadRequestException('Amount exceeds the supported price range.');
  }
  return cents;
}

function formatMoneyCents(cents: bigint): string {
  return `${cents / 100n}.${(cents % 100n).toString().padStart(2, '0')}`;
}

function isActiveAuctionSkuConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as {
    code?: unknown;
    constraint?: unknown;
    driverError?: { code?: unknown; constraint?: unknown };
  };
  const databaseError = candidate.driverError ?? candidate;
  return (
    databaseError.code === '23505' &&
    databaseError.constraint === 'idx_auctions_active_product_sku'
  );
}

function toBidResponse(row: BidRow) {
  return {
    id: row.id,
    auctionId: row.auction_id,
    bidderId: row.bidder_id,
    amount: row.amount,
    placedAt: new Date(row.placed_at).toISOString(),
  };
}

function toPublicBidResponse(row: BidRow) {
  return {
    id: row.id,
    auctionId: row.auction_id,
    amount: row.amount,
    placedAt: new Date(row.placed_at).toISOString(),
  };
}

@Injectable()
export class AuctionServiceService {
  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
    @Inject(ELIGIBILITY_PORT) private readonly eligibility: EligibilityPort,
  ) {}

  private isAdmin(actor: Actor): boolean {
    return (
      actor.roles.includes('Admin') ||
      actor.permissions.includes('AUCTION.ADMIN_CANCEL')
    );
  }
  private async assertProductExists(
    productId: string,
    skuId: string,
  ): Promise<void> {
    const base =
      this.config.get<string>('CATALOG_BASE_URL') ?? 'http://127.0.0.1:3103';
    const normalizedBase = base.replace(/\/+$/, '');
    const apiBase = normalizedBase.endsWith('/api/v1')
      ? normalizedBase
      : `${normalizedBase}/api/v1`;
    let response: Response;
    try {
      response = await fetch(`${apiBase}/products/${productId}`, {
        signal: AbortSignal.timeout(2500),
      });
    } catch {
      throw new UnprocessableEntityException(
        'Catalog product validation is unavailable.',
      );
    }
    if (response.status === 404)
      throw new NotFoundException('Product not found.');
    if (!response.ok)
      throw new UnprocessableEntityException(
        'Catalog product validation failed.',
      );
    let product: {
      id?: unknown;
      skus?: Array<{ id?: unknown; is_active?: unknown }>;
    } | null;
    try {
      const payload = (await response.json()) as {
        data?: typeof product;
      } | null;
      product = payload?.data ?? null;
    } catch {
      throw new UnprocessableEntityException(
        'Catalog product validation failed.',
      );
    }
    if (
      product?.id !== productId ||
      !product.skus?.some((sku) => sku.id === skuId && sku.is_active === true)
    ) {
      throw new NotFoundException('Active product SKU not found.');
    }
  }
  private async visible(
    row: { id: string; seller_id: string; visibility: string },
    actor?: Actor,
  ): Promise<boolean> {
    if (row.visibility === 'PUBLIC') return true;
    if (!actor) return false;
    if (actor.id === row.seller_id) return true;
    const [invite] = await this.db.query(
      'SELECT 1 FROM auction_invites WHERE auction_id=$1 AND user_id=$2',
      [row.id, actor.id],
    );
    return Boolean(invite);
  }
  async create(actor: Actor, input: CreateAuctionInput) {
    if (
      this.config.get('FEATURE_AUCTION_ENABLED') === 'false' ||
      this.config.get('PRODUCT_AUCTION_ENABLED') === 'false'
    )
      throw new UnprocessableEntityException(
        'Auctions are disabled by configuration.',
      );
    await this.assertProductExists(input.productId, input.skuId);
    await this.eligibility.assertEligible(actor.id, 'AUCTION.CREATE');
    const start = new Date(input.startAt);
    const end = new Date(input.endAt);
    const duration = (end.getTime() - start.getTime()) / 60000;
    if (
      !Number.isFinite(start.getTime()) ||
      !Number.isFinite(end.getTime()) ||
      duration < 60 ||
      duration > 10080 ||
      start <= new Date()
    )
      throw new BadRequestException(
        'Auction duration must be 60 minutes to 168 hours and start in the future.',
      );
    if (
      !/^\d+(\.\d{1,2})?$/.test(input.startingPrice) ||
      !/^\d+(\.\d{1,2})?$/.test(input.bidIncrement) ||
      Number(input.startingPrice) < 0 ||
      Number(input.bidIncrement) <= 0
    )
      throw new BadRequestException(
        'Prices must be decimal strings and bid increment must be positive.',
      );
    const maxActive = Number(
      this.config.get('MAX_ACTIVE_AUCTIONS_PER_SELLER') ?? 5,
    );
    try {
      return await this.db.transaction(async (manager) => {
        const [count] = await manager.query(
          "SELECT count(*)::int AS n FROM auctions WHERE seller_id=$1 AND status IN ('SCHEDULED','ACTIVE')",
          [actor.id],
        );
        if (count.n >= maxActive)
          throw new ConflictException(
            'Seller has reached the active auction limit.',
          );
        // Calculate deposit based on config and starting price
        const depositRate = Number(
          this.config.getOrThrow('AUCTION_DEPOSIT_RATE'),
        );
        const depositMin = Number(
          this.config.getOrThrow('AUCTION_DEPOSIT_MIN_AMOUNT'),
        );
        const depositMax = Number(
          this.config.getOrThrow('AUCTION_DEPOSIT_MAX_AMOUNT'),
        );
        const rawDeposit = Number(input.startingPrice) * depositRate;
        const depositAmount = Math.round(
          Math.max(Math.min(rawDeposit, depositMax), depositMin),
        );

        const id = (
          await manager.query(
            `INSERT INTO auctions(auction_code,product_id,sku_id,seller_id,starting_price,bid_increment,start_at,end_at,status,visibility,deposit_rate,deposit_amount) VALUES('AUC-' || TO_CHAR(NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYYMMDD') || '-' || UPPER(SUBSTRING(REPLACE(gen_random_uuid()::text, '-', '') FROM 1 FOR 8)),$1,$2,$3,$4,$5,$6,$7,'SCHEDULED',$8,$9,$10) RETURNING *`,
            [
              input.productId,
              input.skuId,
              actor.id,
              input.startingPrice,
              input.bidIncrement,
              start,
              end,
              input.visibility ?? 'PUBLIC',
              depositRate.toString(),
              depositAmount.toString(),
            ],
          )
        )[0];
        for (const userId of new Set(input.invitedUserIds ?? []))
          await manager.query(
            'INSERT INTO auction_invites(auction_id,user_id,invited_by) VALUES($1,$2,$3)',
            [id.id, userId, actor.id],
          );
        await writeAuctionAudit(manager, {
          auctionId: id.id,
          actorId: actor.id,
          action: 'AUCTION_CREATED',
          details: { visibility: id.visibility },
        });
        await writeOutbox(manager, {
          aggregateId: id.id,
          eventType: 'AuctionCreated',
          eventVersion: 1,
          payload: {
            auctionId: id.id,
            productId: id.product_id,
            skuId: id.sku_id,
            sellerId: actor.id,
            startingPrice: input.startingPrice,
            bidIncrement: input.bidIncrement,
            startAt: start.toISOString(),
            endAt: end.toISOString(),
            visibility: id.visibility,
          },
        });
        await writeOutbox(manager, {
          aggregateId: id.id,
          eventType: 'AuctionScheduled',
          eventVersion: 1,
          payload: {
            auctionId: id.id,
            startAt: start.toISOString(),
            endAt: end.toISOString(),
          },
        });
        return id;
      });
    } catch (error) {
      if (isActiveAuctionSkuConflict(error)) {
        throw new ConflictException(
          'SKU này đã có phiên đấu giá đang diễn ra hoặc đã lên lịch.',
        );
      }
      throw error;
    }
  }
  async get(id: string, actor?: Actor) {
    const [row] = await this.db.query('SELECT * FROM auctions WHERE id=$1', [
      id,
    ]);
    if (!row) throw new NotFoundException('Auction not found.');
    if (!(await this.visible(row, actor)))
      throw new NotFoundException('Auction not found.');
    if (!actor) {
      const publicRow = { ...row };
      delete publicRow.highest_bidder_id;
      return publicRow;
    }
    return row;
  }
  async list(query: Record<string, string | undefined>, actor?: Actor) {
    const visibilityFilter =
      actor && this.isAdmin(actor)
        ? 'TRUE'
        : "(a.visibility='PUBLIC' OR a.seller_id=$4 OR EXISTS(SELECT 1 FROM auction_invites i WHERE i.auction_id=a.id AND i.user_id=$4))";
    const rows = await this.db.query(
      `SELECT a.*, a.auction_code FROM auctions a WHERE ($1::text IS NULL OR a.status=$1) AND ($2::uuid IS NULL OR a.seller_id=$2) AND ($3::text IS NULL OR a.product_id::text ILIKE '%'||$3||'%' OR a.auction_code ILIKE '%'||$3||'%') AND ${visibilityFilter} ORDER BY ${query.sort === 'endAt' ? 'a.end_at' : 'a.created_at'} ${query.order === 'ASC' ? 'ASC' : 'DESC'} LIMIT $5 OFFSET $6`,
      [
        query.status ?? null,
        query.sellerId ?? null,
        query.search ?? null,
        actor?.id ?? null,
        Math.min(Number(query.limit) || 20, 100),
        (Math.max(Number(query.page) || 1, 1) - 1) *
          Math.min(Number(query.limit) || 20, 100),
      ],
    );
    return {
      data: rows.length ? rows : 'No Data',
      page: Number(query.page) || 1,
      limit: Number(query.limit) || 20,
    };
  }
  async update(id: string, actor: Actor, input: UpdateAuctionInput) {
    return this.db.transaction(async (m) => {
      const [row] = await m.query(
        'SELECT * FROM auctions WHERE id=$1 FOR UPDATE',
        [id],
      );
      if (!row) throw new NotFoundException('Auction not found.');
      if (row.seller_id !== actor.id && !this.isAdmin(actor))
        throw new ForbiddenException();
      if (
        !['DRAFT', 'SCHEDULED'].includes(row.status) ||
        new Date(row.start_at) <= new Date()
      )
        throw new ConflictException(
          'Auction can only be updated before it starts.',
        );
      const start = input.startAt
          ? new Date(input.startAt)
          : new Date(row.start_at),
        end = input.endAt ? new Date(input.endAt) : new Date(row.end_at);
      const mins = (end.getTime() - start.getTime()) / 60000;
      if (
        !Number.isFinite(start.getTime()) ||
        !Number.isFinite(end.getTime()) ||
        mins < 60 ||
        mins > 10080
      )
        throw new BadRequestException(
          'Duration must be 60 minutes to 168 hours.',
        );
      if (
        (input.startingPrice !== undefined &&
          (!/^\d+(\.\d{1,2})?$/.test(input.startingPrice) ||
            Number(input.startingPrice) < 0)) ||
        (input.bidIncrement !== undefined &&
          (!/^\d+(\.\d{1,2})?$/.test(input.bidIncrement) ||
            Number(input.bidIncrement) <= 0))
      )
        throw new BadRequestException(
          'Prices must be decimal strings and bid increment must be positive.',
        );
      const [updated] = await m.query(
        `UPDATE auctions SET starting_price=COALESCE($2,starting_price),bid_increment=COALESCE($3,bid_increment),start_at=$4,end_at=$5,visibility=COALESCE($6,visibility),version=version+1,updated_at=now() WHERE id=$1 RETURNING *`,
        [
          id,
          input.startingPrice ?? null,
          input.bidIncrement ?? null,
          start,
          end,
          input.visibility ?? null,
        ],
      );
      if (input.invitedUserIds) {
        await m.query('DELETE FROM auction_invites WHERE auction_id=$1', [id]);
        for (const uid of new Set(input.invitedUserIds))
          await m.query(
            'INSERT INTO auction_invites(auction_id,user_id,invited_by) VALUES($1,$2,$3)',
            [id, uid, actor.id],
          );
      }
      await writeAuctionAudit(m, {
        auctionId: id,
        actorId: actor.id,
        action: 'AUCTION_UPDATED',
      });
      return updated;
    });
  }
  async cancel(id: string, actor: Actor, admin = false) {
    return this.db.transaction(async (m) => {
      const [row] = await m.query(
        'SELECT * FROM auctions WHERE id=$1 FOR UPDATE',
        [id],
      );
      if (!row) throw new NotFoundException('Auction not found.');
      if (admin && !this.isAdmin(actor)) throw new ForbiddenException();
      if (!admin && row.seller_id !== actor.id) throw new ForbiddenException();
      if (!['DRAFT', 'SCHEDULED', 'ACTIVE'].includes(row.status))
        throw new ConflictException(
          'Auction cannot be cancelled in its current state.',
        );
      if (!admin && row.status === 'ACTIVE')
        throw new ConflictException('Seller cannot cancel an active auction.');
      const [updated] = await m.query(
        "UPDATE auctions SET status='CANCELLED',version=version+1,updated_at=now() WHERE id=$1 RETURNING *",
        [id],
      );
      await writeAuctionAudit(m, {
        auctionId: id,
        actorId: actor.id,
        action: 'AUCTION_CANCELLED',
        details: { admin },
      });
      await writeOutbox(m, {
        aggregateId: id,
        eventType: 'AuctionCancelled',
        eventVersion: 1,
        payload: {
          auctionId: id,
          actorId: actor.id,
          actorType: admin ? 'ADMIN' : 'SELLER',
          cancelledAt: new Date().toISOString(),
        },
      });
      return updated;
    });
  }
  async invite(id: string, actor: Actor, userIds: string[]) {
    const [row] = await this.db.query('SELECT * FROM auctions WHERE id=$1', [
      id,
    ]);
    if (!row) throw new NotFoundException('Auction not found.');
    if (row.seller_id !== actor.id && !this.isAdmin(actor))
      throw new ForbiddenException();
    if (row.visibility !== 'RESTRICTED')
      throw new ConflictException('Invites apply only to restricted auctions.');
    for (const uid of new Set(userIds))
      await this.db.query(
        'INSERT INTO auction_invites(auction_id,user_id,invited_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
        [id, uid, actor.id],
      );
    return { auctionId: id, invitedUserIds: [...new Set(userIds)] };
  }
  async removeInvite(id: string, actor: Actor, userId: string) {
    const [row] = await this.db.query(
      'SELECT seller_id FROM auctions WHERE id=$1',
      [id],
    );
    if (!row) throw new NotFoundException('Auction not found.');
    if (row.seller_id !== actor.id && !this.isAdmin(actor))
      throw new ForbiddenException();
    const result = await this.db.query(
      'DELETE FROM auction_invites WHERE auction_id=$1 AND user_id=$2 RETURNING user_id',
      [id, userId],
    );
    if (!result.length) throw new NotFoundException('Invitation not found.');
    return { auctionId: id, userId, removed: true };
  }

  async placeBid(
    id: string,
    actor: Actor,
    amount: string,
    idempotencyKey: string,
  ) {
    if (!actor.permissions.includes('AUCTION.BID')) {
      throw new ForbiddenException({
        code: 'INSUFFICIENT_PRIVILEGES',
        message: 'AUCTION.BID privilege is required.',
      });
    }
    if (
      typeof idempotencyKey !== 'string' ||
      idempotencyKey.trim().length === 0 ||
      idempotencyKey.length > 120
    ) {
      throw new BadRequestException(
        'Idempotency-Key is required and must not exceed 120 characters.',
      );
    }

    const amountCents = parseMoneyCents(amount);
    if (amountCents <= 0n) {
      throw new BadRequestException('Bid amount must be positive.');
    }
    const normalizedAmount = formatMoneyCents(amountCents);

    const existing = await this.findBidByIdempotencyKey(
      id,
      actor.id,
      idempotencyKey,
    );
    if (existing) {
      if (parseMoneyCents(existing.amount) !== amountCents) {
        throw new ConflictException(
          'Idempotency-Key was already used with a different bid amount.',
        );
      }
      return toBidResponse(existing);
    }

    await this.eligibility.assertEligible(actor.id, 'AUCTION.BID');

    for (let attempt = 1; attempt <= MAX_BID_VERSION_ATTEMPTS; attempt += 1) {
      const result = await this.db.transaction(async (manager) => {
        const [duplicate] = (await manager.query(
          `SELECT id, auction_id, bidder_id, amount, placed_at
           FROM bids WHERE auction_id=$1 AND bidder_id=$2 AND idempotency_key=$3`,
          [id, actor.id, idempotencyKey],
        )) as BidRow[];
        if (duplicate) {
          if (parseMoneyCents(duplicate.amount) !== amountCents) {
            throw new ConflictException(
              'Idempotency-Key was already used with a different bid amount.',
            );
          }
          return { kind: 'replay' as const, bid: duplicate };
        }

        const [auction] = await manager.query(
          `SELECT a.id, a.product_id, a.sku_id, a.seller_id, a.status, a.visibility, a.starting_price,
                  a.current_highest_bid, a.highest_bidder_id, a.bid_increment,
                  a.end_at, a.extension_count, a.version,
                  EXISTS (
                    SELECT 1 FROM auction_invites i
                    WHERE i.auction_id=a.id AND i.user_id=$2
                  ) AS is_invited
           FROM auctions a WHERE a.id=$1
           FOR UPDATE`,
          [id, actor.id],
        );
        if (!auction) throw new NotFoundException('Auction not found.');
        if (
          auction.visibility === 'RESTRICTED' &&
          auction.seller_id !== actor.id &&
          !this.isAdmin(actor) &&
          !auction.is_invited
        ) {
          throw new NotFoundException('Auction not found.');
        }
        if (auction.seller_id === actor.id) {
          throw new ForbiddenException({
            code: 'AUCTION_SELLER_CANNOT_BID',
            message: 'The seller cannot bid on their own auction.',
          });
        }
        if (
          auction.status !== 'ACTIVE' ||
          new Date(auction.end_at).getTime() <= Date.now()
        ) {
          throw new UnprocessableEntityException({
            code: 'AUCTION_NOT_BIDDABLE',
            message: 'Auction is not active or has already ended.',
          });
        }

        const currentCents =
          auction.current_highest_bid === null
            ? null
            : parseMoneyCents(String(auction.current_highest_bid));
        const incrementCents = parseMoneyCents(String(auction.bid_increment));
        const minimumCents =
          currentCents === null
            ? parseMoneyCents(String(auction.starting_price))
            : currentCents + incrementCents;
        if (amountCents < minimumCents) {
          throw new UnprocessableEntityException({
            code: 'BID_BELOW_MINIMUM',
            message: `Bid must be at least ${formatMoneyCents(minimumCents)} VND.`,
            minimumBid: formatMoneyCents(minimumCents),
          });
        }

        const antiSnipingEnabled =
          this.config.get<string>('ANTI_SNIPING_ENABLED') !== 'false';
        const extensionMinutes = this.positiveConfigInteger(
          'ANTI_SNIPING_EXTENSION_MINUTES',
          5,
        );
        const maxExtensions = this.nonNegativeConfigInteger(
          'ANTI_SNIPING_MAX_EXTENSIONS',
          10,
        );
        const updated = await manager.query(
          `UPDATE auctions
           SET current_highest_bid=$3::numeric, highest_bidder_id=$4,
               end_at=CASE
                 WHEN $5::boolean AND extension_count<$6::integer
                   AND end_at > now()
                   AND end_at <= now() + ($7::integer * INTERVAL '1 minute')
                 THEN end_at + ($8::integer * INTERVAL '1 minute')
                 ELSE end_at
               END,
               extension_count=extension_count+CASE
                 WHEN $5::boolean AND extension_count<$6::integer
                   AND end_at > now()
                   AND end_at <= now() + ($7::integer * INTERVAL '1 minute')
                 THEN 1 ELSE 0
               END,
               version=version+1, updated_at=now()
           WHERE id=$1 AND version=$2 AND status='ACTIVE' AND end_at>now()
             AND $3::numeric >= COALESCE(current_highest_bid + bid_increment, starting_price)
           RETURNING version, end_at, extension_count`,
          [
            id,
            auction.version,
            normalizedAmount,
            actor.id,
            antiSnipingEnabled,
            maxExtensions,
            extensionMinutes,
            extensionMinutes,
          ],
        );
        if (!updated.length) return { kind: 'retry' as const };

        const [bid] = (await manager.query(
          `INSERT INTO bids(auction_id, bidder_id, amount, idempotency_key)
           VALUES($1, $2, $3::numeric, $4)
           RETURNING id, auction_id, bidder_id, amount, placed_at`,
          [id, actor.id, normalizedAmount, idempotencyKey],
        )) as BidRow[];
        const response = toBidResponse(bid);

        await writeOutbox(manager, {
          aggregateId: id,
          eventType: 'BidPlaced',
          eventVersion: 1,
          payload: {
            auctionId: id,
            bidId: bid.id,
            bidderId: actor.id,
            amount: response.amount,
            placedAt: response.placedAt,
            currency: BID_CURRENCY,
          },
        });
        if (
          auction.highest_bidder_id &&
          auction.highest_bidder_id !== actor.id &&
          auction.current_highest_bid !== null
        ) {
          await writeOutbox(manager, {
            aggregateId: id,
            eventType: 'Outbid',
            eventVersion: 1,
            payload: {
              auctionId: id,
              previousBidderId: auction.highest_bidder_id,
              previousBidAmount: String(auction.current_highest_bid),
              newBidAmount: response.amount,
              outbidAt: response.placedAt,
              currency: BID_CURRENCY,
            },
          });
        }
        return { kind: 'placed' as const, bid };
      });

      if (result.kind === 'retry') continue;
      return toBidResponse(result.bid);
    }

    throw new ConflictException(
      'Auction changed repeatedly while placing the bid. Please retry.',
    );
  }

  async listBids(
    auctionId: string,
    actor: Actor | undefined,
    query: Record<string, string | undefined> = {},
  ) {
    const page = this.parsePositiveInteger(query.page, 1, 'page');
    const limit = this.parsePositiveInteger(query.limit, 50, 'limit');
    if (limit > 100) {
      throw new BadRequestException('limit must not exceed 100.');
    }
    await this.get(auctionId, actor);
    const bids = (await this.db.query(
      `SELECT id, auction_id, bidder_id, amount, placed_at
       FROM bids WHERE auction_id=$1
       ORDER BY placed_at DESC, id DESC LIMIT $2 OFFSET $3`,
      [auctionId, limit, (page - 1) * limit],
    )) as BidRow[];
    return {
      data: bids.map(toPublicBidResponse),
      page,
      limit,
    };
  }

  private async findBidByIdempotencyKey(
    auctionId: string,
    bidderId: string,
    idempotencyKey: string,
  ): Promise<BidRow | undefined> {
    const [bid] = (await this.db.query(
      `SELECT id, auction_id, bidder_id, amount, placed_at
       FROM bids WHERE auction_id=$1 AND bidder_id=$2 AND idempotency_key=$3`,
      [auctionId, bidderId, idempotencyKey],
    )) as BidRow[];
    return bid;
  }

  private parsePositiveInteger(
    value: string | undefined,
    fallback: number,
    name: string,
  ): number {
    if (value === undefined) return fallback;
    if (!/^\d+$/.test(value)) {
      throw new BadRequestException(`${name} must be a positive integer.`);
    }
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      throw new BadRequestException(`${name} must be a positive integer.`);
    }
    return parsed;
  }

  private positiveConfigInteger(key: string, fallback: number): number {
    const value = Number(this.config.get<string>(key));
    return Number.isSafeInteger(value) && value > 0 ? value : fallback;
  }

  private nonNegativeConfigInteger(key: string, fallback: number): number {
    const value = Number(this.config.get<string>(key));
    return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
  }
}
