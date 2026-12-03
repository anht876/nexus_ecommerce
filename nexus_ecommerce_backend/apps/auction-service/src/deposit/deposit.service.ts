import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { Actor } from '../auction-service.service.js';
import { ELIGIBILITY_PORT } from '../eligibility/eligibility.port.js';
import type { EligibilityPort } from '../eligibility/eligibility.port.js';
import { CommerceWalletClient } from './commerce-wallet.client.js';

interface AuctionDepositRow {
  id: string;
  seller_id: string;
  visibility: string;
  status: string;
  deposit_amount: string | null;
  visible_to_caller: boolean;
}

interface DepositRow {
  user_id: string;
  auction_id: string;
  amount: string;
  idempotency_key: string;
  created_at: Date | string;
}

@Injectable()
export class DepositService {
  constructor(
    private readonly db: DataSource,
    @Inject(ELIGIBILITY_PORT) private readonly eligibility: EligibilityPort,
    private readonly commerceWallet: CommerceWalletClient,
  ) {}

  async getDeposit(auctionId: string, actor: Actor) {
    const auction = await this.findVisibleAuction(auctionId, actor.id);
    const deposit = (await this.db.query(
      `SELECT user_id, auction_id, amount, idempotency_key, created_at
       FROM auction_deposits WHERE auction_id = $1 AND user_id = $2`,
      [auctionId, actor.id],
    )) as DepositRow[];
    const row = deposit[0];
    return {
      auctionId,
      requiredAmount: auction.deposit_amount,
      currencyCode: 'VND',
      status: row ? 'HELD' : 'NOT_PLACED',
      deposit: row
        ? {
            amount: row.amount,
            currencyCode: 'VND',
            createdAt: new Date(row.created_at).toISOString(),
          }
        : null,
    };
  }

  async placeDeposit(auctionId: string, actor: Actor, keyInput: string) {
    const idempotencyKey = keyInput.trim();
    if (!idempotencyKey || idempotencyKey.length > 100) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_INVALID',
        message:
          'Idempotency-Key must contain 1 to 100 non-whitespace characters.',
      });
    }

    const auction = await this.findVisibleAuction(auctionId, actor.id);
    if (auction.seller_id === actor.id) {
      throw new ForbiddenException({
        code: 'AUCTION_SELLER_CANNOT_DEPOSIT',
        message:
          'The seller cannot place a bidder deposit on their own auction.',
      });
    }
    if (!['SCHEDULED', 'ACTIVE'].includes(auction.status)) {
      throw new ConflictException({
        code: 'AUCTION_NOT_ACCEPTING_DEPOSITS',
        message: 'Deposits are accepted only before an auction ends.',
      });
    }
    if (!auction.deposit_amount || BigInt(auction.deposit_amount) <= 0n) {
      throw new ServiceUnavailableException({
        code: 'AUCTION_DEPOSIT_NOT_CONFIGURED',
        message: 'This auction does not have a valid deposit amount.',
      });
    }
    await this.eligibility.assertEligible(actor.id, 'AUCTION.BID');

    const keyUse = (await this.db.query(
      `SELECT auction_id FROM auction_deposits
       WHERE user_id = $1 AND idempotency_key = $2`,
      [actor.id, idempotencyKey],
    )) as Array<{ auction_id: string }>;
    if (keyUse[0] && keyUse[0].auction_id !== auctionId) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message: 'This Idempotency-Key was already used for another auction.',
      });
    }

    await this.commerceWallet.holdAuctionDeposit({
      userId: actor.id,
      auctionId,
      amount: auction.deposit_amount,
    });

    const created = (await this.db.query(
      `INSERT INTO auction_deposits (user_id, auction_id, amount, idempotency_key)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, auction_id) DO NOTHING
       RETURNING user_id, auction_id, amount, idempotency_key, created_at`,
      [actor.id, auctionId, auction.deposit_amount, idempotencyKey],
    )) as DepositRow[];
    const row =
      created[0] ??
      (
        (await this.db.query(
          `SELECT user_id, auction_id, amount, idempotency_key, created_at
         FROM auction_deposits WHERE auction_id = $1 AND user_id = $2`,
          [auctionId, actor.id],
        )) as DepositRow[]
      )[0];
    if (!row) {
      throw new ServiceUnavailableException({
        code: 'AUCTION_DEPOSIT_NOT_PERSISTED',
        message:
          'The deposit was held but its Auction record could not be loaded. Retry with the same Idempotency-Key.',
      });
    }
    if (row.idempotency_key !== idempotencyKey && !created[0]) {
      // Another concurrent request may have completed the same deposit.
      return this.toResponse(row);
    }
    return this.toResponse(row);
  }

  private async findVisibleAuction(
    auctionId: string,
    userId: string,
  ): Promise<AuctionDepositRow> {
    const rows = (await this.db.query(
      `SELECT a.id, a.seller_id, a.visibility, a.status, a.deposit_amount,
              (a.visibility = 'PUBLIC' OR a.seller_id = $2 OR EXISTS (
                SELECT 1 FROM auction_invites i
                WHERE i.auction_id = a.id AND i.user_id = $2
              )) AS visible_to_caller
       FROM auctions a WHERE a.id = $1`,
      [auctionId, userId],
    )) as AuctionDepositRow[];
    const auction = rows[0];
    if (!auction || !auction.visible_to_caller) {
      throw new NotFoundException({
        code: 'AUCTION_NOT_FOUND',
        message: 'Auction was not found or is not visible to this user.',
      });
    }
    return auction;
  }

  private toResponse(row: DepositRow) {
    return {
      auctionId: row.auction_id,
      requiredAmount: row.amount,
      currencyCode: 'VND',
      status: 'HELD',
      deposit: {
        amount: row.amount,
        currencyCode: 'VND',
        createdAt: new Date(row.created_at).toISOString(),
      },
    };
  }
}
