import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { randomUUID } from 'node:crypto';
import { DataSource, EntityManager } from 'typeorm';
import {
  InventoryBalanceEntity,
  InventoryMovementEntity,
  InventoryReservationEntity,
  OutboxEventEntity,
  StockAllocationEntity,
} from '../../database/entities/fulfillment.entities.js';

const FAILURE_LOG_INTERVAL_MS = 10 * 60_000;

/**
 * NEX-FUL-05 — Reservation expiry worker.
 *
 * Every minute this worker:
 *   1. Atomically claims a batch of RESERVED reservations whose `expires_at <= NOW()`
 *      with `SELECT ... FOR UPDATE SKIP LOCKED` (multiple replicas are safe).
 *   2. Marks each row as EXPIRED (released_at = NOW()).
 *   3. Releases the reserved quantity back to available on the balance row,
 *      guarded by optimistic version check + pessimistic_write lock.
 *   4. Appends an immutable RELEASE movement to the ledger.
 *   5. Cancels any ALLOCATED stock_allocations tied to the reservation group.
 *   6. Emits `InventoryReservationExpired` via the transactional outbox.
 *
 * If anything fails inside the batch, the whole transaction rolls back and
 * the row stays RESERVED for the next cron tick — satisfying "exactly once"
 * with at-least-once retry semantics.
 */
@Injectable()
export class ReservationExpiryService {
  private readonly logger = new Logger(ReservationExpiryService.name);
  /** Max reservations processed per cron tick. Matches cart/checkout cleanup pattern. */
  private readonly BATCH_SIZE = 100;
  private lastFailureFingerprint = '';
  private lastFailureLogAt = 0;
  private suppressedFailureCount = 0;

  constructor(private readonly db: DataSource) {}

  /**
   * Cron entry point. Catches all errors so a transient DB blip does not
   * crash the scheduler; next tick retries the same rows.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async expireDueReservationsScheduled(): Promise<void> {
    try {
      const result = await this.expireDueReservations();
      if (this.lastFailureFingerprint) {
        this.logger.log(
          `Reservation expiry recovered; suppressed ${this.suppressedFailureCount} repeated failure log(s).`,
        );
        this.lastFailureFingerprint = '';
        this.lastFailureLogAt = 0;
        this.suppressedFailureCount = 0;
      }
      if (result.expired > 0) {
        this.logger.log(
          `Expired ${result.expired} reservation(s); released ${result.released} stock line(s).`,
        );
      }
    } catch (error) {
      await this.logScheduledFailure(error as Error);
    }
  }

  /**
   * Testable public method. Runs a single atomic batch. Throws on integrity
   * violations so the caller can observe rollback behaviour in tests.
   */
  async expireDueReservations(): Promise<{
    expired: number;
    released: number;
  }> {
    return this.db.transaction(async (manager) => {
      const due = await this.claimDueReservations(manager);
      if (due.length === 0) {
        return { expired: 0, released: 0 };
      }

      let released = 0;
      for (const row of due) {
        await this.releaseReservationRow(manager, row);
        released += 1;
      }
      return { expired: due.length, released };
    });
  }

  // ── Claim ────────────────────────────────────────────────────────────────

  private async claimDueReservations(
    manager: EntityManager,
  ): Promise<ExpiredReservationRow[]> {
    // Select rows with a plain SELECT so TypeORM returns the row objects rather
    // than its [rows, rowCount] wrapper for UPDATE ... RETURNING statements.
    // The enclosing transaction keeps these locks until status and stock are updated.
    const rows = (await manager.query(
      `SELECT r.id, r.reservation_group_id, r.sku_id, r.warehouse_id,
              r.quantity, r.reference_type, r.reference_id, r.expires_at
       FROM fulfillment.inventory_reservations AS r
       WHERE r.status = 'RESERVED' AND r.expires_at <= NOW()
       ORDER BY r.expires_at
       LIMIT $1
       FOR UPDATE OF r SKIP LOCKED`,
      [this.BATCH_SIZE],
    )) as Array<{
      id: string;
      reservation_group_id: string;
      sku_id: string;
      warehouse_id: string;
      quantity: string;
      reference_type: string;
      reference_id: string;
      expires_at: Date;
    }>;

    if (rows.length === 0) return [];

    await manager.query(
      `UPDATE fulfillment.inventory_reservations
       SET status = 'EXPIRED', released_at = NOW(), updated_at = NOW()
       WHERE id = ANY($1::uuid[])`,
      [rows.map((row) => row.id)],
    );

    return rows.map((r) => {
      const requiredFields: Array<keyof typeof r> = [
        'id',
        'reservation_group_id',
        'sku_id',
        'warehouse_id',
        'quantity',
        'reference_type',
        'reference_id',
        'expires_at',
      ];
      const missingFields = requiredFields.filter(
        (field) =>
          r[field] === undefined || r[field] === null || r[field] === '',
      );
      if (missingFields.length > 0) {
        throw new Error(
          `Reservation row ${String(r.id ?? '(missing id)')} returned incomplete data; missing=${missingFields.join(',')}; columns=${Object.keys(r).join(',')}.`,
        );
      }

      return {
        id: r.id,
        reservationGroupId: r.reservation_group_id,
        skuId: r.sku_id,
        warehouseId: r.warehouse_id,
        quantity: r.quantity,
        referenceType: r.reference_type,
        referenceId: r.reference_id,
        expiresAt: new Date(r.expires_at),
      };
    });
  }

  // ── Release stock + ledger + outbox ──────────────────────────────────────

  private async releaseReservationRow(
    manager: EntityManager,
    row: ExpiredReservationRow,
  ): Promise<void> {
    const balance = await this.lockBalanceForRelease(
      manager,
      row.skuId,
      row.warehouseId,
    );
    if (!balance) {
      throw new Error(
        `Inventory balance missing for SKU ${row.skuId}@${row.warehouseId} while expiring reservation ${row.id}; cannot release stock.`,
      );
    }

    const oldTotal = Number(balance.totalQty);
    const oldAvailable = Number(balance.availableQty);
    const oldReserved = Number(balance.reservedQty);
    const oldUnavailable = Number(balance.unavailableQty);
    const qty = Number(row.quantity);

    if (oldReserved < qty) {
      throw new Error(
        `Reserved quantity inconsistent for reservation ${row.id}; abort batch.`,
      );
    }

    const newAvailable = oldAvailable + qty;
    const newReserved = oldReserved - qty;

    if (oldTotal !== newAvailable + newReserved + oldUnavailable) {
      throw new Error(
        'Reservation expiry would violate inventory invariant; abort batch.',
      );
    }

    await this.updateBalance(manager, balance.id, balance.version, {
      available: newAvailable,
      reserved: newReserved,
    });

    await this.writeReleaseMovement(manager, row, {
      total: oldTotal,
      available: oldAvailable,
      reserved: oldReserved,
      unavailable: oldUnavailable,
      qty,
    });

    await this.cancelStockAllocations(manager, row.reservationGroupId);

    await this.writeExpiredOutbox(manager, row);
  }

  private async lockBalanceForRelease(
    manager: EntityManager,
    skuId: string,
    warehouseId: string,
  ): Promise<BalanceRow | null> {
    const row = await manager
      .getRepository(InventoryBalanceEntity)
      .createQueryBuilder('b')
      .setLock('pessimistic_write')
      .where('b.skuId = :skuId AND b.warehouseId = :warehouseId', {
        skuId,
        warehouseId,
      })
      .getOne();

    if (!row) return null;

    return {
      id: row.id,
      totalQty: String(row.totalQty),
      availableQty: String(row.availableQty),
      reservedQty: String(row.reservedQty),
      unavailableQty: String(row.unavailableQty),
      version: String(row.version),
    };
  }

  private async updateBalance(
    manager: EntityManager,
    id: string,
    expectedVersion: string,
    patch: { available: number; reserved: number },
  ): Promise<void> {
    const result = await manager
      .getRepository(InventoryBalanceEntity)
      .createQueryBuilder()
      .update(InventoryBalanceEntity)
      .set({
        availableQty: String(patch.available),
        reservedQty: String(patch.reserved),
        version: () => 'version + 1',
        updatedAt: new Date(),
      })
      .where('id = :id AND version = :version', {
        id,
        version: expectedVersion,
      })
      .execute();

    if (!result.affected) {
      throw new Error(
        `Inventory balance ${id} was updated concurrently while expiring a reservation; abort batch for retry.`,
      );
    }
  }

  private async writeReleaseMovement(
    manager: EntityManager,
    row: ExpiredReservationRow,
    before: {
      total: number;
      available: number;
      reserved: number;
      unavailable: number;
      qty: number;
    },
  ): Promise<void> {
    const mvRepo = manager.getRepository(InventoryMovementEntity);
    await mvRepo.save(
      mvRepo.create({
        skuId: row.skuId,
        warehouseId: row.warehouseId,
        movementType: 'RELEASE',
        quantity: String(before.qty),
        beforeQty: {
          total_qty: before.total,
          available_qty: before.available,
          reserved_qty: before.reserved,
          unavailable_qty: before.unavailable,
        },
        afterQty: {
          total_qty: before.total,
          available_qty: before.available + before.qty,
          reserved_qty: before.reserved - before.qty,
          unavailable_qty: before.unavailable,
        },
        referenceType: row.referenceType,
        referenceId: row.referenceId,
        reservationGroupId: row.reservationGroupId,
        reason: `Reservation expired at ${row.expiresAt.toISOString()}`,
      }),
    );
  }

  private async cancelStockAllocations(
    manager: EntityManager,
    reservationGroupId: string,
  ): Promise<void> {
    // FUL-04 writes stock_allocations only when the caller passes an orderId.
    // If the reservation is expiring, the downstream order was never created —
    // cancel any ALLOCATED rows to avoid orphaned allocations.
    await manager
      .getRepository(StockAllocationEntity)
      .createQueryBuilder()
      .update(StockAllocationEntity)
      .set({ status: 'CANCELLED', updatedAt: new Date() })
      .where('reservation_group_id = :groupId AND status = :status', {
        groupId: reservationGroupId,
        status: 'ALLOCATED',
      })
      .execute();
  }

  private async writeExpiredOutbox(
    manager: EntityManager,
    row: ExpiredReservationRow,
  ): Promise<void> {
    const outboxRepo = manager.getRepository(OutboxEventEntity);
    await outboxRepo.save(
      outboxRepo.create({
        eventId: randomUUID(),
        aggregateType: 'RESERVATION',
        aggregateId: row.reservationGroupId,
        eventType: 'InventoryReservationExpired',
        payload: {
          reservationId: row.reservationGroupId,
          reservationLineId: row.id,
          skuId: row.skuId,
          warehouseId: row.warehouseId,
          quantity: row.quantity,
          referenceType: row.referenceType,
          referenceId: row.referenceId,
          expiresAt: row.expiresAt.toISOString(),
          expiredAt: new Date().toISOString(),
        },
      }),
    );
  }

  private async logScheduledFailure(error: Error): Promise<void> {
    const fingerprint = error.message;
    const now = Date.now();
    if (
      fingerprint === this.lastFailureFingerprint &&
      now - this.lastFailureLogAt < FAILURE_LOG_INTERVAL_MS
    ) {
      this.suppressedFailureCount += 1;
      return;
    }

    const suppressed = this.suppressedFailureCount;
    this.suppressedFailureCount = 0;
    this.lastFailureFingerprint = fingerprint;
    this.lastFailureLogAt = now;

    let database = 'unknown database';
    try {
      const [identity] = (await this.db.query(
        'SELECT current_database() AS database, inet_server_addr()::text AS host, inet_server_port() AS port',
      )) as Array<{
        database: string;
        host: string | null;
        port: number | null;
      }>;
      if (identity) {
        database = `${identity.database}@${identity.host ?? 'local'}:${identity.port ?? 'default'}`;
      }
    } catch {
      // Preserve the original worker error when the diagnostic query also fails.
    }

    const repeatSummary = suppressed
      ? `; suppressed ${suppressed} identical repeat(s) since the previous error`
      : '';
    this.logger.error(
      `Failed to expire inventory reservations on ${database}: ${fingerprint}${repeatSummary}`,
      error.stack,
    );
  }
}

interface ExpiredReservationRow {
  id: string;
  reservationGroupId: string;
  skuId: string;
  warehouseId: string;
  quantity: string;
  referenceType: string;
  referenceId: string;
  expiresAt: Date;
}

interface BalanceRow {
  id: string;
  totalQty: string;
  availableQty: string;
  reservedQty: string;
  unavailableQty: string;
  version: string;
}
