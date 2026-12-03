import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource } from 'typeorm';

@Injectable()
export class CartCleanupService {
  private readonly logger = new Logger(CartCleanupService.name);
  private readonly retentionDays: number;

  constructor(
    private readonly db: DataSource,
    config: ConfigService,
  ) {
    const retentionDays = Number(
      config.get<string>('CART_EXPIRED_RETENTION_DAYS') ?? 30,
    );
    if (!Number.isInteger(retentionDays) || retentionDays < 1) {
      throw new Error(
        'CART_EXPIRED_RETENTION_DAYS must be a positive integer.',
      );
    }
    this.retentionDays = retentionDays;
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async cleanExpiredCarts(): Promise<void> {
    try {
      await this.db.query(
        `WITH due AS (
           SELECT id FROM commerce.carts
           WHERE status = 'ACTIVE' AND expires_at <= NOW()
           ORDER BY expires_at
           LIMIT 500
           FOR UPDATE SKIP LOCKED
         )
         UPDATE commerce.carts AS carts
         SET status = 'EXPIRED', updated_at = NOW()
         FROM due
         WHERE carts.id = due.id`,
      );

      await this.db.query(
        `WITH stale AS (
           SELECT id FROM commerce.carts
           WHERE (status = 'EXPIRED'
                  AND expires_at <= NOW() - make_interval(days => $1::int))
              OR (status = 'CONVERTED'
                  AND updated_at <= NOW() - make_interval(days => $1::int))
           ORDER BY updated_at
           LIMIT 500
           FOR UPDATE SKIP LOCKED
         )
         DELETE FROM commerce.carts AS carts
         USING stale
         WHERE carts.id = stale.id`,
        [this.retentionDays],
      );
    } catch (error) {
      this.logger.error(
        `Failed to clean expired carts: ${(error as Error).message}`,
        (error as Error).stack,
      );
    }
  }
}
