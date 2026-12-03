import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DataSource, EntityManager } from 'typeorm';
import { FulfillmentInventoryClient } from './fulfillment-inventory.client.js';

interface CheckoutStatusRow {
  id: string;
  buyer_user_id: string;
  status: 'OPEN' | 'ORDER_CREATED' | 'EXPIRED' | 'CANCELLED';
  is_expired: boolean;
  inventory_reservation_id: string | null;
  inventory_reservation_status: 'PENDING' | 'RESERVED' | 'RELEASED';
}

@Injectable()
export class CheckoutLifecycleService {
  private readonly logger = new Logger(CheckoutLifecycleService.name);

  constructor(
    private readonly db: DataSource,
    private readonly fulfillment: FulfillmentInventoryClient,
  ) {}

  async cancel(userId: string, checkoutSessionId: string) {
    return this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT id, buyer_user_id, status, expires_at <= NOW() AS is_expired,
                inventory_reservation_id, inventory_reservation_status
         FROM commerce.checkout_sessions WHERE id = $1 FOR UPDATE`,
        [checkoutSessionId],
      )) as CheckoutStatusRow[];
      const session = rows[0];
      if (!session || session.buyer_user_id !== userId) {
        throw new NotFoundException({
          code: 'CHECKOUT_SESSION_NOT_FOUND',
          message: 'Checkout session was not found.',
        });
      }
      if (session.status === 'CANCELLED' || session.status === 'EXPIRED') {
        return { checkoutSessionId, status: session.status };
      }
      if (session.status !== 'OPEN') {
        throw new ConflictException({
          code: 'CHECKOUT_SESSION_NOT_CANCELLABLE',
          message: 'Only an open checkout session can be cancelled.',
        });
      }
      if (session.is_expired) {
        await manager.query(
          `UPDATE commerce.checkout_sessions
           SET status = 'EXPIRED', updated_at = NOW()
           WHERE id = $1`,
          [checkoutSessionId],
        );
        await this.releaseReservation(manager, session);
        return { checkoutSessionId, status: 'EXPIRED' };
      }
      await manager.query(
        `UPDATE commerce.checkout_sessions
         SET status = 'CANCELLED', updated_at = NOW()
         WHERE id = $1`,
        [checkoutSessionId],
      );
      await this.releaseReservation(manager, session);
      return { checkoutSessionId, status: 'CANCELLED' };
    });
  }

  async recordPaymentResult(
    checkoutSessionId: string,
    result: 'SUCCEEDED' | 'FAILED',
    orderId?: string,
  ) {
    return this.db.transaction(async (manager) => {
      const rows = (await manager.query(
        `SELECT id, buyer_user_id, status, expires_at <= NOW() AS is_expired,
                inventory_reservation_id, inventory_reservation_status
         FROM commerce.checkout_sessions WHERE id = $1 FOR UPDATE`,
        [checkoutSessionId],
      )) as CheckoutStatusRow[];
      const session = rows[0];
      if (!session) {
        throw new NotFoundException({
          code: 'CHECKOUT_SESSION_NOT_FOUND',
          message: 'Checkout session was not found.',
        });
      }
      if (result === 'FAILED') {
        if (session.status === 'CANCELLED' || session.status === 'EXPIRED') {
          return { checkoutSessionId, status: session.status };
        }
        if (session.status !== 'OPEN') {
          throw new ConflictException({
            code: 'CHECKOUT_PAYMENT_RESULT_CONFLICT',
            message:
              'A terminal payment failure cannot be applied to this checkout session.',
          });
        }
        if (session.is_expired) {
          await manager.query(
            `UPDATE commerce.checkout_sessions
             SET status = 'EXPIRED', updated_at = NOW()
             WHERE id = $1`,
            [checkoutSessionId],
          );
          await this.releaseReservation(manager, session);
          return { checkoutSessionId, status: 'EXPIRED' };
        }
        await manager.query(
          `UPDATE commerce.checkout_sessions
           SET status = 'CANCELLED', updated_at = NOW()
           WHERE id = $1`,
          [checkoutSessionId],
        );
        await this.releaseReservation(manager, session);
        return { checkoutSessionId, status: 'CANCELLED' };
      }

      if (session.inventory_reservation_status !== 'RESERVED') {
        throw new ConflictException({
          code: 'CHECKOUT_SESSION_NOT_RESERVED',
          message:
            'A successful payment result requires an inventory reservation on this checkout session.',
        });
      }
      if (!orderId) {
        throw new ConflictException({
          code: 'CHECKOUT_ORDER_REQUIRED',
          message:
            'A paid orderId is required to commit a promotion redemption.',
        });
      }
      if (session.status === 'ORDER_CREATED') {
        const existingOrder = await manager.query(
          'SELECT id FROM commerce.orders WHERE checkout_session_id = $1 AND id = $2',
          [checkoutSessionId, orderId],
        );
        if (existingOrder.length > 0) {
          return { checkoutSessionId, status: 'ORDER_CREATED', orderId };
        }
        throw new ConflictException({
          code: 'CHECKOUT_PAYMENT_RESULT_CONFLICT',
          message:
            'This checkout session has already been committed to a different order.',
        });
      }
      if (session.status !== 'OPEN') {
        throw new ConflictException({
          code: 'CHECKOUT_PAYMENT_RESULT_CONFLICT',
          message:
            'Payment success cannot be applied to a cancelled or expired checkout session.',
        });
      }
      if (session.is_expired) {
        await manager.query(
          `UPDATE commerce.checkout_sessions
           SET status = 'EXPIRED', updated_at = NOW()
           WHERE id = $1`,
          [checkoutSessionId],
        );
        await this.releaseReservation(manager, session);
        return { checkoutSessionId, status: 'EXPIRED' };
      }

      const orders = await manager.query(
        `SELECT id FROM commerce.orders
         WHERE id = $1 AND checkout_session_id = $2 AND buyer_user_id = $3
           AND payment_status = 'PAID'
         FOR UPDATE`,
        [orderId, checkoutSessionId, session.buyer_user_id],
      );
      if (orders.length === 0) {
        throw new ConflictException({
          code: 'PAID_ORDER_NOT_FOUND',
          message:
            'The supplied order must belong to this checkout session and already be marked PAID.',
        });
      }

      await manager.query(
        `UPDATE commerce.promotion_redemptions
         SET status = 'COMMITTED', order_id = $2, committed_at = NOW(), redeemed_at = NOW()
         WHERE checkout_session_id = $1 AND status = 'RESERVED'`,
        [checkoutSessionId, orderId],
      );
      await manager.query(
        `UPDATE commerce.checkout_sessions
         SET status = 'ORDER_CREATED', updated_at = NOW()
         WHERE id = $1`,
        [checkoutSessionId],
      );
      return { checkoutSessionId, status: 'ORDER_CREATED', orderId };
    });
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async expireOpenSessions(): Promise<void> {
    try {
      await this.db.transaction(async (manager) => {
        const expired = (await manager.query(
          `WITH due AS (
             SELECT cs.id FROM commerce.checkout_sessions cs
             WHERE cs.status = 'OPEN'
               AND cs.expires_at <= NOW()
               AND NOT EXISTS (
                 SELECT 1 FROM commerce.orders o
                 WHERE o.checkout_session_id = cs.id
               )
             ORDER BY cs.expires_at
             LIMIT 500
             FOR UPDATE OF cs SKIP LOCKED
           )
           UPDATE commerce.checkout_sessions AS sessions
           SET status = 'EXPIRED', updated_at = NOW()
           FROM due
           WHERE sessions.id = due.id
           RETURNING sessions.id, sessions.inventory_reservation_id,
             sessions.inventory_reservation_status`,
        )) as Array<{
          id: string;
          inventory_reservation_id: string | null;
          inventory_reservation_status: 'PENDING' | 'RESERVED' | 'RELEASED';
        }>;
        if (expired.length > 0) {
          const reservations = expired.flatMap((session) =>
            session.inventory_reservation_status === 'RESERVED' &&
            session.inventory_reservation_id
              ? [
                  {
                    id: session.id,
                    reservationId: session.inventory_reservation_id,
                  },
                ]
              : [],
          );
          for (const reservation of reservations) {
            try {
              await this.fulfillment.release(reservation.reservationId);
            } catch (err) {
              this.logger.warn(
                `Failed to release fulfillment reservation ${reservation.reservationId}: ${(err as Error).message}`,
              );
            }
          }
          await manager.query(
            `UPDATE commerce.promotion_redemptions
             SET status = 'RELEASED', released_at = NOW()
             WHERE checkout_session_id = ANY($1::uuid[]) AND status = 'RESERVED'`,
            [expired.map(({ id }) => id)],
          );
          await manager.query(
            `UPDATE commerce.checkout_sessions
             SET inventory_reservation_status = 'RELEASED', updated_at = NOW()
             WHERE id = ANY($1::uuid[])
               AND inventory_reservation_status = 'RESERVED'`,
            [reservations.map(({ id }) => id)],
          );
        }
      });
    } catch (error) {
      this.logger.error(
        `Failed to expire open checkout sessions: ${(error as Error).message}`,
        (error as Error).stack,
      );
    }
  }

  private async releaseReservation(
    manager: EntityManager,
    session: CheckoutStatusRow,
  ) {
    if (
      session.inventory_reservation_status === 'RESERVED' &&
      session.inventory_reservation_id
    ) {
      await this.fulfillment.release(session.inventory_reservation_id);
      await manager.query(
        `UPDATE commerce.checkout_sessions
         SET inventory_reservation_status = 'RELEASED', updated_at = NOW()
         WHERE id = $1`,
        [session.id],
      );
    }
    await manager.query(
      `UPDATE commerce.promotion_redemptions
       SET status = 'RELEASED', released_at = NOW()
       WHERE checkout_session_id = $1 AND status = 'RESERVED'`,
      [session.id],
    );
  }
}
