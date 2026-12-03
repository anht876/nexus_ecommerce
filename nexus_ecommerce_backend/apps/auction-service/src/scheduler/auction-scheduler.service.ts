import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { writeOutbox } from '../outbox/outbox-writer.util.js';
import {
  AuctionSchedulerMetricsService,
  type AuctionSchedulerTransition,
} from './auction-scheduler-metrics.service.js';

interface DueAuction {
  id: string;
  product_id: string;
  seller_id: string;
  scheduled_at: Date | string;
  highest_bidder_id?: string | null;
  current_highest_bid?: string | null;
  sku_id?: string | null;
}

interface ProcessedTransition {
  count: number;
  lagSamples: Array<{
    transition: AuctionSchedulerTransition;
    scheduledAt: Date | string;
  }>;
}

export interface AuctionSchedulerRunResult {
  started: number;
  ended: number;
}

const DEFAULT_INTERVAL_MS = 1000;
const DEFAULT_BATCH_SIZE = 100;

@Injectable()
export class AuctionSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AuctionSchedulerService.name);
  private timer?: NodeJS.Timeout;
  private inFlight?: Promise<void>;
  private isProcessing = false;

  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
    private readonly metrics: AuctionSchedulerMetricsService,
  ) {}

  onModuleInit(): void {
    const intervalMs = this.positiveInteger(
      this.config.get<string>('AUCTION_SCHEDULER_INTERVAL_MS'),
      DEFAULT_INTERVAL_MS,
    );
    this.timer = setInterval(() => void this.runSafely(), intervalMs);
    void this.runSafely();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    await this.inFlight;
  }

  /** Exposed for deterministic tests and one immediate recovery pass. */
  async processDueAuctions(
    processedAt = new Date(),
  ): Promise<AuctionSchedulerRunResult> {
    const batchSize = this.positiveInteger(
      this.config.get<string>('AUCTION_SCHEDULER_BATCH_SIZE'),
      DEFAULT_BATCH_SIZE,
    );
    const starts = await this.activateDueAuctions(processedAt, batchSize);
    const ends = await this.endDueAuctions(processedAt, batchSize);
    await this.expirePaymentDeadlines(processedAt, batchSize);
    this.recordLagSamples(starts.lagSamples, processedAt);
    this.recordLagSamples(ends.lagSamples, processedAt);
    return { started: starts.count, ended: ends.count };
  }

  private async activateDueAuctions(
    processedAt: Date,
    batchSize: number,
  ): Promise<ProcessedTransition> {
    const result = await this.db.transaction(async (manager) => {
      const due = (await manager.query(
        `SELECT id, product_id, seller_id, start_at AS scheduled_at
         FROM auctions
         WHERE status='SCHEDULED' AND start_at <= $1
         ORDER BY start_at ASC, id ASC
         LIMIT $2 FOR UPDATE SKIP LOCKED`,
        [processedAt, batchSize],
      )) as DueAuction[];
      const lagSamples: ProcessedTransition['lagSamples'] = [];
      for (const auction of due) {
        const changed = await manager.query(
          `UPDATE auctions
           SET status='ACTIVE', version=version+1, updated_at=$2
           WHERE id=$1 AND status='SCHEDULED' AND start_at <= $2
           RETURNING id`,
          [auction.id, processedAt],
        );
        if (!changed.length) continue;
        await writeOutbox(manager, {
          aggregateId: auction.id,
          eventType: 'AuctionStarted',
          eventVersion: 1,
          payload: {
            auctionId: auction.id,
            productId: auction.product_id,
            sellerId: auction.seller_id,
            startedAt: processedAt.toISOString(),
          },
        });
        lagSamples.push({
          transition: 'start',
          scheduledAt: auction.scheduled_at,
        });
      }
      return { count: lagSamples.length, lagSamples };
    });
    return result;
  }

  private async endDueAuctions(
    processedAt: Date,
    batchSize: number,
  ): Promise<ProcessedTransition> {
    const result = await this.db.transaction(async (manager) => {
      const due = (await manager.query(
        `SELECT id, product_id, sku_id, seller_id, end_at AS scheduled_at
         FROM auctions
         WHERE status='ACTIVE' AND end_at <= $1
         ORDER BY end_at ASC, id ASC
         LIMIT $2 FOR UPDATE SKIP LOCKED`,
        [processedAt, batchSize],
      )) as DueAuction[];
      const lagSamples: ProcessedTransition['lagSamples'] = [];
      for (const auction of due) {
        const [winningBid] = await manager.query(
          `SELECT id, bidder_id, amount, placed_at
           FROM bids WHERE auction_id=$1
           ORDER BY amount DESC, placed_at ASC, id ASC LIMIT 1`,
          [auction.id],
        );
        const settlementId = randomUUID();
        const winnerId = winningBid?.bidder_id ?? null;
        const finalPrice = winningBid ? String(winningBid.amount) : null;
        const paymentDeadline = winnerId
          ? new Date(
              processedAt.getTime() +
                this.positiveInteger(
                  this.config.get<string>('AUCTION_PAYMENT_DEADLINE_HOURS'),
                  24,
                ) *
                  60 *
                  60_000,
            )
          : null;
        const changed = await manager.query(
          `UPDATE auctions
           SET status='SETTLED', winner_id=$3, final_price=$4,
               settled_at=$2, version=version+1, updated_at=$2
           WHERE id=$1 AND status='ACTIVE' AND end_at <= $2
           RETURNING id`,
          [auction.id, processedAt, winnerId, finalPrice],
        );
        if (!changed.length) continue;
        const insertedSettlement = await manager.query(
          `INSERT INTO auction_settlements
             (id, auction_id, winner_id, final_price, payment_deadline, status, settled_at)
           VALUES($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (auction_id) DO NOTHING
           RETURNING id`,
          [
            settlementId,
            auction.id,
            winnerId,
            finalPrice,
            paymentDeadline,
            winnerId ? 'AWAITING_ORDER' : 'FAILED',
            processedAt,
          ],
        );
        if (!insertedSettlement.length) continue;
        await writeOutbox(manager, {
          aggregateId: auction.id,
          eventType: 'AuctionEnded',
          eventVersion: 1,
          aggregateSequence: 1,
          payload: {
            auctionId: auction.id,
            productId: auction.product_id,
            sellerId: auction.seller_id,
            endedAt: processedAt.toISOString(),
            winnerId,
            finalPrice,
            currency: 'VND',
          },
        });
        if (winnerId && finalPrice !== null && paymentDeadline) {
          await writeOutbox(manager, {
            aggregateId: auction.id,
            eventType: 'AuctionWon',
            eventVersion: 1,
            aggregateSequence: 2,
            payload: {
              auctionId: auction.id,
              settlementId,
              productId: auction.product_id,
              ...(auction.sku_id ? { skuId: auction.sku_id } : {}),
              quantity: 1,
              winnerId,
              sellerId: auction.seller_id,
              finalPrice,
              endedAt: processedAt.toISOString(),
              paymentDeadline: paymentDeadline.toISOString(),
              currency: 'VND',
            },
          });
        } else {
          await writeOutbox(manager, {
            aggregateId: auction.id,
            eventType: 'AuctionFailed',
            eventVersion: 1,
            aggregateSequence: 2,
            payload: {
              auctionId: auction.id,
              productId: auction.product_id,
              sellerId: auction.seller_id,
              endedAt: processedAt.toISOString(),
              reasonCode: 'NO_VALID_BIDS',
            },
          });
        }
        await writeOutbox(manager, {
          aggregateId: auction.id,
          eventType: 'AuctionSettled',
          eventVersion: 1,
          aggregateSequence: 3,
          payload: {
            auctionId: auction.id,
            settlementId,
            settledAt: processedAt.toISOString(),
            outcome: winnerId ? 'WON' : 'FAILED',
            winnerId,
            finalPrice,
            currency: 'VND',
          },
        });
        lagSamples.push({
          transition: 'end',
          scheduledAt: auction.scheduled_at,
        });
      }
      return { count: lagSamples.length, lagSamples };
    });
    return result;
  }

  private async expirePaymentDeadlines(
    processedAt: Date,
    batchSize: number,
  ): Promise<void> {
    await this.db.transaction(async (manager) => {
      const due = (await manager.query(
        `SELECT id, auction_id, winner_id, order_id, payment_deadline
         FROM auction_settlements
         WHERE status IN ('AWAITING_ORDER','AWAITING_PAYMENT')
           AND payment_deadline <= $1
         ORDER BY payment_deadline ASC, id ASC
         LIMIT $2 FOR UPDATE SKIP LOCKED`,
        [processedAt, batchSize],
      )) as Array<{
        id: string;
        auction_id: string;
        winner_id: string;
        order_id: string | null;
        payment_deadline: Date | string;
      }>;
      for (const settlement of due) {
        const updated = await manager.query(
          `UPDATE auction_settlements
           SET status='PAYMENT_TIMEOUT', timeout_emitted_at=$2, updated_at=$2
           WHERE id=$1 AND status IN ('AWAITING_ORDER','AWAITING_PAYMENT')
           RETURNING id`,
          [settlement.id, processedAt],
        );
        if (!updated.length) continue;
        await writeOutbox(manager, {
          aggregateId: settlement.auction_id,
          eventType: 'AuctionPaymentTimeout',
          eventVersion: 1,
          aggregateSequence: 4,
          payload: {
            auctionId: settlement.auction_id,
            settlementId: settlement.id,
            orderId: settlement.order_id,
            winnerId: settlement.winner_id,
            paymentDeadline: new Date(
              settlement.payment_deadline,
            ).toISOString(),
            timedOutAt: processedAt.toISOString(),
            penaltyScore: 10,
          },
        });
      }
    });
  }

  private recordLagSamples(
    samples: ProcessedTransition['lagSamples'],
    processedAt: Date,
  ): void {
    for (const sample of samples) {
      const lagSeconds = this.metrics.observeLag(
        sample.transition,
        sample.scheduledAt,
        processedAt,
      );
      this.logger.log(
        `Auction scheduler transition=${sample.transition} lag_seconds=${lagSeconds.toFixed(3)}`,
      );
    }
  }

  private async runSafely(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;
    this.inFlight = this.processDueAuctions()
      .then(() => undefined)
      .catch((error: unknown) => {
        this.logger.error(
          `Auction scheduler cycle failed: ${(error as Error).message}`,
        );
      })
      .finally(() => {
        this.isProcessing = false;
        this.inFlight = undefined;
      });
    await this.inFlight;
  }

  private positiveInteger(value: string | undefined, fallback: number): number {
    if (value === undefined) return fallback;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
  }
}
