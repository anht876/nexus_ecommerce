import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DataSource, EntityManager } from 'typeorm';
import { ReservationExpiryService } from './reservation-expiry.service.js';
import {
  InventoryBalanceEntity,
  InventoryMovementEntity,
  OutboxEventEntity,
  StockAllocationEntity,
} from '../../database/entities/fulfillment.entities.js';

// ─── Test state ──────────────────────────────────────────────────────────────

interface ReservationState {
  id: string;
  reservationGroupId: string;
  skuId: string;
  warehouseId: string;
  quantity: string;
  status: 'RESERVED' | 'RELEASED' | 'COMMITTED' | 'EXPIRED';
  referenceType: string;
  referenceId: string;
  expiresAt: Date;
  releasedAt: Date | null;
  updatedAt: Date;
}

interface BalanceState {
  id: string;
  skuId: string;
  warehouseId: string;
  totalQty: string;
  availableQty: string;
  reservedQty: string;
  unavailableQty: string;
  version: string;
}

interface AllocationState {
  id: string;
  reservationGroupId: string;
  status: 'ALLOCATED' | 'PICKED' | 'SHIPPED' | 'CANCELLED' | 'RETURNED';
}

// ─── Mock DB ─────────────────────────────────────────────────────────────────

function makeDb() {
  const state = {
    reservations: new Map<string, ReservationState>(),
    balances: new Map<string, BalanceState>(),
    allocations: new Map<string, AllocationState>(),
    movements: [] as Array<Record<string, unknown>>,
    outbox: [] as Array<Record<string, unknown>>,
  };
  // Test control knobs — let individual tests force a specific failure mode.
  const control = { forceUpdateAffectedZero: false };

  const managerQuery = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (
      sql.includes('FROM fulfillment.inventory_reservations AS r') &&
      sql.includes('FOR UPDATE OF r SKIP LOCKED')
    ) {
      const limit = Number(params[0]);
      const now = new Date();
      const due = [...state.reservations.values()]
        .filter((r) => r.status === 'RESERVED' && new Date(r.expiresAt) <= now)
        .sort(
          (a, b) =>
            new Date(a.expiresAt).getTime() - new Date(b.expiresAt).getTime(),
        )
        .slice(0, limit);

      return due.map((r) => ({
        id: r.id,
        reservation_group_id: r.reservationGroupId,
        sku_id: r.skuId,
        warehouse_id: r.warehouseId,
        quantity: r.quantity,
        reference_type: r.referenceType,
        reference_id: r.referenceId,
        expires_at: r.expiresAt,
      }));
    }
    if (sql.includes('UPDATE fulfillment.inventory_reservations')) {
      const ids = params[0] as string[];
      const now = new Date();
      for (const id of ids) {
        const reservation = state.reservations.get(id);
        if (reservation) {
          reservation.status = 'EXPIRED';
          reservation.releasedAt = now;
          reservation.updatedAt = now;
        }
      }
      return [];
    }
    throw new Error(`Unexpected raw query: ${sql}`);
  });

  // ── QueryBuilder: lock (SELECT ... FOR UPDATE) ──────────────────────────
  const lockQb: any = {
    setLock: vi.fn().mockImplementation(() => lockQb),
    where: vi.fn().mockImplementation((_w, params) => {
      lockQb._target = state.balances.get(
        `${params.skuId}:${params.warehouseId}`,
      );
      return lockQb;
    }),
    getOne: vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(lockQb._target ? { ...lockQb._target } : null),
      ),
  };

  // ── QueryBuilder: update (UPDATE ... WHERE id AND version) ──────────────
  const updateQb: any = {
    update: vi.fn().mockImplementation(() => updateQb),
    set: vi.fn().mockImplementation((patch) => {
      updateQb._patch = patch;
      return updateQb;
    }),
    where: vi.fn().mockImplementation((_w, params) => {
      updateQb._params = params;
      return updateQb;
    }),
    execute: vi.fn().mockImplementation(() => {
      if (control.forceUpdateAffectedZero) {
        return Promise.resolve({ affected: 0 });
      }
      const balance = [...state.balances.values()].find(
        (b) => b.id === updateQb._params.id,
      );
      if (!balance || balance.version !== String(updateQb._params.version)) {
        return Promise.resolve({ affected: 0 });
      }
      balance.availableQty = updateQb._patch.availableQty;
      balance.reservedQty = updateQb._patch.reservedQty;
      balance.version = String(Number(balance.version) + 1);
      return Promise.resolve({ affected: 1 });
    }),
  };

  const balanceRepo = {
    createQueryBuilder: vi.fn((alias?: string) =>
      alias === 'b' ? lockQb : updateQb,
    ),
  };

  // ── QueryBuilder: cancel stock_allocations ──────────────────────────────
  const allocUpdateQb: any = {
    update: vi.fn().mockImplementation(() => allocUpdateQb),
    set: vi.fn().mockImplementation((patch) => {
      allocUpdateQb._patch = patch;
      return allocUpdateQb;
    }),
    where: vi.fn().mockImplementation((_w, params) => {
      allocUpdateQb._params = params;
      return allocUpdateQb;
    }),
    execute: vi.fn().mockImplementation(() => {
      let affected = 0;
      for (const a of state.allocations.values()) {
        if (
          a.reservationGroupId === allocUpdateQb._params.groupId &&
          a.status === allocUpdateQb._params.status
        ) {
          a.status = 'CANCELLED';
          affected += 1;
        }
      }
      return Promise.resolve({ affected });
    }),
  };

  const allocRepo = {
    createQueryBuilder: vi.fn(() => allocUpdateQb),
  };

  // ── Movement repo ───────────────────────────────────────────────────────
  const mvRepo = {
    create: vi.fn((data) => ({
      ...data,
      id: `mv-${state.movements.length + 1}`,
    })),
    save: vi.fn(async (m) => {
      state.movements.push(m);
      return m;
    }),
  };

  // ── Outbox repo ─────────────────────────────────────────────────────────
  const outboxRepo = {
    create: vi.fn((data) => ({
      ...data,
      id: `outbox-${state.outbox.length + 1}`,
    })),
    save: vi.fn(async (o) => {
      state.outbox.push(o);
      return o;
    }),
  };

  const getRepo = (entity: any) => {
    if (entity === InventoryBalanceEntity) return balanceRepo;
    if (entity === InventoryMovementEntity) return mvRepo;
    if (entity === OutboxEventEntity) return outboxRepo;
    if (entity === StockAllocationEntity) return allocRepo;
    return {};
  };

  const manager = {
    query: managerQuery,
    getRepository: vi.fn(getRepo),
  } as unknown as EntityManager;

  const snapshot = () => ({
    reservations: new Map(
      [...state.reservations].map(([k, v]) => [k, { ...v }]),
    ),
    balances: new Map([...state.balances].map(([k, v]) => [k, { ...v }])),
    allocations: new Map([...state.allocations].map(([k, v]) => [k, { ...v }])),
    movements: [...state.movements],
    outbox: [...state.outbox],
  });
  const restore = (snap: ReturnType<typeof snapshot>) => {
    state.reservations.clear();
    for (const [k, v] of snap.reservations) state.reservations.set(k, v);
    state.balances.clear();
    for (const [k, v] of snap.balances) state.balances.set(k, v);
    state.allocations.clear();
    for (const [k, v] of snap.allocations) state.allocations.set(k, v);
    state.movements.length = 0;
    state.movements.push(...snap.movements);
    state.outbox.length = 0;
    state.outbox.push(...snap.outbox);
  };

  const db = {
    transaction: vi.fn(
      async <T>(cb: (manager: EntityManager) => Promise<T>): Promise<T> => {
        const snap = snapshot();
        try {
          return await cb(manager);
        } catch (err) {
          restore(snap);
          throw err;
        }
      },
    ),
  } as unknown as DataSource;

  return { db, state, control };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('ReservationExpiryService (NEX-FUL-05)', () => {
  let service: ReservationExpiryService;
  let db: ReturnType<typeof makeDb>;

  beforeEach(() => {
    db = makeDb();
    service = new ReservationExpiryService(db.db);
  });

  function seedReservation(
    overrides: Partial<ReservationState> = {},
  ): ReservationState {
    const r: ReservationState = {
      id: overrides.id ?? `res-${db.state.reservations.size + 1}`,
      reservationGroupId:
        overrides.reservationGroupId ??
        `group-${db.state.reservations.size + 1}`,
      skuId: overrides.skuId ?? 'sku-1',
      warehouseId: overrides.warehouseId ?? 'wh-1',
      quantity: overrides.quantity ?? '2',
      status: overrides.status ?? 'RESERVED',
      referenceType: overrides.referenceType ?? 'CHECKOUT',
      referenceId: overrides.referenceId ?? 'checkout-1',
      expiresAt: overrides.expiresAt ?? new Date(Date.now() - 1_000),
      releasedAt: overrides.releasedAt ?? null,
      updatedAt: overrides.updatedAt ?? new Date(),
    };
    db.state.reservations.set(r.id, r);
    return r;
  }

  function seedBalance(overrides: Partial<BalanceState> = {}): BalanceState {
    const b: BalanceState = {
      id: overrides.id ?? `bal-${db.state.balances.size + 1}`,
      skuId: overrides.skuId ?? 'sku-1',
      warehouseId: overrides.warehouseId ?? 'wh-1',
      totalQty: overrides.totalQty ?? '10',
      availableQty: overrides.availableQty ?? '8',
      reservedQty: overrides.reservedQty ?? '2',
      unavailableQty: overrides.unavailableQty ?? '0',
      version: overrides.version ?? '1',
    };
    db.state.balances.set(`${b.skuId}:${b.warehouseId}`, b);
    return b;
  }

  // ── Happy path ──────────────────────────────────────────────────────────

  it('expires a due reservation: releases stock, records movement and outbox', async () => {
    const reservation = seedReservation({
      quantity: '2',
      expiresAt: new Date(Date.now() - 5_000),
    });
    seedBalance({ availableQty: '8', reservedQty: '2', totalQty: '10' });

    const result = await service.expireDueReservations();

    expect(result).toEqual({ expired: 1, released: 1 });

    const persisted = db.state.reservations.get(reservation.id)!;
    expect(persisted.status).toBe('EXPIRED');
    expect(persisted.releasedAt).not.toBeNull();

    const balance = db.state.balances.get('sku-1:wh-1')!;
    expect(balance.availableQty).toBe('10');
    expect(balance.reservedQty).toBe('0');
    expect(balance.totalQty).toBe('10');
    expect(balance.version).toBe('2');

    expect(db.state.movements).toHaveLength(1);
    expect(db.state.movements[0]).toMatchObject({
      movementType: 'RELEASE',
      quantity: '2',
      beforeQty: {
        total_qty: 10,
        available_qty: 8,
        reserved_qty: 2,
        unavailable_qty: 0,
      },
      afterQty: {
        total_qty: 10,
        available_qty: 10,
        reserved_qty: 0,
        unavailable_qty: 0,
      },
    });

    expect(db.state.outbox).toHaveLength(1);
    expect(db.state.outbox[0]).toMatchObject({
      aggregateType: 'RESERVATION',
      aggregateId: reservation.reservationGroupId,
      eventType: 'InventoryReservationExpired',
      payload: expect.objectContaining({
        reservationId: reservation.reservationGroupId,
        skuId: 'sku-1',
        warehouseId: 'wh-1',
        quantity: '2',
        referenceType: 'CHECKOUT',
        referenceId: 'checkout-1',
      }),
    });
  });

  it('cancels ALLOCATED stock_allocations linked to the expired reservation group', async () => {
    const reservation = seedReservation({ reservationGroupId: 'group-x' });
    seedBalance();
    db.state.allocations.set('alloc-1', {
      id: 'alloc-1',
      reservationGroupId: 'group-x',
      status: 'ALLOCATED',
    });
    db.state.allocations.set('alloc-2', {
      id: 'alloc-2',
      reservationGroupId: 'group-x',
      status: 'PICKED',
    });

    await service.expireDueReservations();

    expect(db.state.allocations.get('alloc-1')!.status).toBe('CANCELLED');
    expect(db.state.allocations.get('alloc-2')!.status).toBe('PICKED');
    expect(reservation.status).toBe('EXPIRED');
  });

  // ── Filtering: only due + RESERVED ──────────────────────────────────────

  it('does not touch reservations that have not yet expired', async () => {
    const future = seedReservation({
      expiresAt: new Date(Date.now() + 60_000),
    });
    seedBalance();

    const result = await service.expireDueReservations();
    expect(result).toEqual({ expired: 0, released: 0 });
    expect(db.state.reservations.get(future.id)!.status).toBe('RESERVED');
    expect(db.state.movements).toHaveLength(0);
    expect(db.state.outbox).toHaveLength(0);
  });

  it('does not touch reservations already RELEASED or COMMITTED even if expires_at is in the past', async () => {
    seedReservation({
      status: 'COMMITTED',
      expiresAt: new Date(Date.now() - 60_000),
    });
    seedReservation({
      status: 'RELEASED',
      expiresAt: new Date(Date.now() - 60_000),
      releasedAt: new Date(Date.now() - 30_000),
    });
    seedBalance();

    const result = await service.expireDueReservations();
    expect(result).toEqual({ expired: 0, released: 0 });
  });

  // ── Empty / no-op ──────────────────────────────────────────────────────

  it('returns {0,0} when there is nothing to expire', async () => {
    const result = await service.expireDueReservations();
    expect(result).toEqual({ expired: 0, released: 0 });
    expect(db.state.movements).toHaveLength(0);
    expect(db.state.outbox).toHaveLength(0);
  });

  // ── Restart safety ─────────────────────────────────────────────────────

  it('second run after a successful expiry finds nothing (idempotent restart)', async () => {
    seedReservation();
    seedBalance();

    const first = await service.expireDueReservations();
    const second = await service.expireDueReservations();

    expect(first).toEqual({ expired: 1, released: 1 });
    expect(second).toEqual({ expired: 0, released: 0 });
    expect(db.state.movements).toHaveLength(1);
    expect(db.state.outbox).toHaveLength(1);
  });

  // ── Multi-line / multi-SKU group ───────────────────────────────────────

  it('expires multiple lines belonging to the same reservation group and releases each SKU', async () => {
    seedReservation({
      id: 'res-a',
      reservationGroupId: 'group-1',
      skuId: 'sku-1',
      quantity: '2',
    });
    seedReservation({
      id: 'res-b',
      reservationGroupId: 'group-1',
      skuId: 'sku-2',
      quantity: '3',
    });
    seedBalance({
      skuId: 'sku-1',
      availableQty: '8',
      reservedQty: '2',
      totalQty: '10',
    });
    seedBalance({
      skuId: 'sku-2',
      availableQty: '5',
      reservedQty: '3',
      totalQty: '8',
    });

    const result = await service.expireDueReservations();

    expect(result).toEqual({ expired: 2, released: 2 });

    expect(db.state.balances.get('sku-1:wh-1')!).toMatchObject({
      availableQty: '10',
      reservedQty: '0',
    });
    expect(db.state.balances.get('sku-2:wh-1')!).toMatchObject({
      availableQty: '8',
      reservedQty: '0',
    });
    expect(db.state.movements).toHaveLength(2);
    expect(db.state.outbox).toHaveLength(2);
  });

  // ── Clock boundary ─────────────────────────────────────────────────────

  it('expires reservation at the exact boundary: expires_at <= NOW()', async () => {
    // 1ms in the past — by the time the SQL executes, clearly due.
    seedReservation({ expiresAt: new Date(Date.now() - 1) });
    seedBalance();

    const result = await service.expireDueReservations();
    expect(result.expired).toBe(1);
  });

  it('does not expire reservation with expires_at strictly in the future', async () => {
    seedReservation({ expiresAt: new Date(Date.now() + 60_000) });
    seedBalance();

    const result = await service.expireDueReservations();
    expect(result.expired).toBe(0);
  });

  // ── Data integrity guards ──────────────────────────────────────────────

  it('rolls back the batch if the balance row is missing', async () => {
    const r = seedReservation({ expiresAt: new Date(Date.now() - 1_000) });
    // Intentionally NO balance seeded

    await expect(service.expireDueReservations()).rejects.toThrow(
      /balance missing/i,
    );
    expect(db.state.reservations.get(r.id)!.status).toBe('RESERVED');
    expect(db.state.movements).toHaveLength(0);
    expect(db.state.outbox).toHaveLength(0);
  });

  it('rolls back the batch if reserved_qty < reservation.quantity (data corruption)', async () => {
    const r = seedReservation({
      quantity: '5',
      expiresAt: new Date(Date.now() - 1_000),
    });
    seedBalance({ availableQty: '8', reservedQty: '2', totalQty: '10' });

    await expect(service.expireDueReservations()).rejects.toThrow(
      /reserved quantity inconsistent/i,
    );
    expect(db.state.reservations.get(r.id)!.status).toBe('RESERVED');
    expect(db.state.balances.get('sku-1:wh-1')!.reservedQty).toBe('2');
    expect(db.state.movements).toHaveLength(0);
    expect(db.state.outbox).toHaveLength(0);
  });

  it('rolls back the batch if balance version was changed concurrently after lock', async () => {
    seedReservation({ quantity: '2', expiresAt: new Date(Date.now() - 1_000) });
    seedBalance({ version: '5' });

    db.control.forceUpdateAffectedZero = true;

    await expect(service.expireDueReservations()).rejects.toThrow(
      /updated concurrently/i,
    );

    const [reservation] = db.state.reservations.values();
    expect(reservation.status).toBe('RESERVED');
    expect(reservation.releasedAt).toBeNull();

    const balance = db.state.balances.get('sku-1:wh-1')!;
    expect(balance.availableQty).toBe('8');
    expect(balance.reservedQty).toBe('2');
    expect(balance.version).toBe('5');

    expect(db.state.movements).toHaveLength(0);
    expect(db.state.outbox).toHaveLength(0);
  });

  // ── Cron-safe behaviour ────────────────────────────────────────────────

  it('scheduled wrapper swallows DB errors instead of crashing the scheduler', async () => {
    seedReservation({ expiresAt: new Date(Date.now() - 1_000) });
    // No balance → expireDueReservations() rejects; scheduled() must not.

    await expect(
      service.expireDueReservationsScheduled(),
    ).resolves.toBeUndefined();
  });
});
