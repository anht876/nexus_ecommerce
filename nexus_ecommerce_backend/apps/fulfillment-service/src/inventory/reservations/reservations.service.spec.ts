import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DataSource, EntityManager } from 'typeorm';
import { ReservationsService } from './reservations.service.js';
import type { WarehouseAllocationService } from '../warehouse-allocation/warehouse-allocation.service.js';
import { CreateReservationDto } from './dto/create-reservation.dto.js';
import {
  InventoryBalanceEntity,
  InventoryMovementEntity,
  InventoryReservationEntity,
  StockAllocationEntity,
} from '../../database/entities/fulfillment.entities.js';

const WAREHOUSE_ID = '00000000-0000-4000-8000-000000000001';
const SKU_1 = '33333333-3333-4333-8333-333333333331';
const SKU_2 = '33333333-3333-4333-8333-333333333332';
const RES_1 = '11111111-1111-4111-8111-111111111111';
const CHECKOUT_1 = RES_1;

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

interface ReservationState {
  id: string;
  reservationGroupId: string;
  referenceType: string;
  referenceId: string;
  skuId: string;
  warehouseId: string;
  quantity: string;
  status: 'RESERVED' | 'RELEASED' | 'COMMITTED' | 'EXPIRED';
  expiresAt: Date;
  idempotencyKey: string;
  releasedAt: Date | null;
  committedAt: Date | null;
}

interface MovementState {
  skuId: string;
  warehouseId: string;
  movementType: string;
  quantity: string;
  beforeQty: Record<string, number>;
  afterQty: Record<string, number>;
  referenceType: string;
  referenceId: string;
  reservationGroupId: string;
  reason: string;
}

function makeAllocationStub(): WarehouseAllocationService {
  return {
    plan: vi.fn(
      async ({
        items,
      }: {
        items: Array<{
          skuId: string;
          quantity: number;
          orderItemRef?: string;
        }>;
      }) => ({
        lines: items.map((item) => ({
          skuId: item.skuId,
          quantity: item.quantity,
          orderItemRef: item.orderItemRef,
          splits: [
            {
              warehouseId: WAREHOUSE_ID,
              warehouseCode: 'WH_001',
              quantity: item.quantity,
            },
          ],
        })),
        warehouses: [WAREHOUSE_ID],
        warehouseCodes: ['WH_001'],
        totalWarehouses: 1,
        multiWarehouse: false,
      }),
    ),
    commit: vi.fn(async () => []),
  } as unknown as WarehouseAllocationService;
}

function makeDb() {
  const state = {
    balances: new Map<string, BalanceState>(),
    reservations: new Map<string, ReservationState>(),
    movements: [] as MovementState[],
    reservationSeq: 0,
  };

  const balanceQb = {
    insert: vi.fn().mockReturnThis(),
    into: vi.fn().mockReturnThis(),
    values: vi.fn().mockImplementation((val) => {
      const key = `${val.skuId}:${val.warehouseId}`;
      if (!state.balances.has(key)) {
        state.balances.set(key, {
          id: `bal-${state.balances.size + 1}`,
          skuId: val.skuId,
          warehouseId: val.warehouseId,
          totalQty: '0',
          availableQty: '0',
          reservedQty: '0',
          unavailableQty: '0',
          version: '0',
        });
      }
      return balanceQb;
    }),
    orUpdate: vi.fn().mockReturnThis(),
    setLock: vi.fn().mockReturnThis(),
    where: vi.fn().mockImplementation((_whereStr, params) => {
      if (params?.skuId && params?.warehouseId) {
        (balanceQb as any)._targetBalance = state.balances.get(
          `${params.skuId}:${params.warehouseId}`,
        );
      } else if (params?.id) {
        (balanceQb as any)._targetBalance = [...state.balances.values()].find(
          (b) => b.id === params.id,
        );
      }
      return balanceQb;
    }),
    getOne: vi.fn().mockImplementation(() => {
      const b = (balanceQb as any)._targetBalance;
      return Promise.resolve(b ? { ...b } : null);
    }),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockImplementation((setClause) => {
      (balanceQb as any)._pendingSet = setClause;
      return balanceQb;
    }),
    execute: vi.fn().mockImplementation(async () => {
      const setClause = (balanceQb as any)._pendingSet;
      const b = (balanceQb as any)._targetBalance;
      if (b && setClause) {
        if (setClause.totalQty !== undefined)
          b.totalQty = String(setClause.totalQty);
        if (setClause.availableQty !== undefined)
          b.availableQty = String(setClause.availableQty);
        if (setClause.reservedQty !== undefined)
          b.reservedQty = String(setClause.reservedQty);
        if (setClause.unavailableQty !== undefined)
          b.unavailableQty = String(setClause.unavailableQty);
        b.version = String(Number(b.version) + 1);
        return { affected: 1 };
      }
      return { affected: 1 };
    }),
  };

  const balanceRepo = {
    createQueryBuilder: vi.fn().mockReturnValue(balanceQb),
  };

  const resQb = {
    where: vi.fn().mockImplementation((_w, params) => {
      (resQb as any)._groupId = params?.reservationId;
      return resQb;
    }),
    setLock: vi.fn().mockReturnThis(),
    getMany: vi.fn().mockImplementation(() => {
      const gid = (resQb as any)._groupId;
      const rows = [...state.reservations.values()].filter(
        (r) => r.reservationGroupId === gid,
      );
      return Promise.resolve(rows.map((r) => ({ ...r })));
    }),
  };

  const resRepo = {
    createQueryBuilder: vi.fn().mockReturnValue(resQb),
    create: vi.fn((data: any) => ({
      ...data,
      id: `res-${++state.reservationSeq}`,
    })),
    save: vi.fn(async (entity: any) => {
      state.reservations.set(entity.id, { ...entity });
      return entity;
    }),
    update: vi.fn().mockImplementation(async (criteria: any, patch: any) => {
      const row = state.reservations.get(criteria.id);
      if (row) {
        Object.assign(row, patch);
      }
      return { affected: 1 };
    }),
    find: vi.fn().mockImplementation((opts: any) => {
      const gid = opts?.where?.reservationGroupId;
      return Promise.resolve(
        [...state.reservations.values()].filter(
          (r) => r.reservationGroupId === gid,
        ),
      );
    }),
  };

  const mvRepo = {
    create: vi.fn((data: any) => data),
    save: vi.fn(async (entity: any) => {
      state.movements.push(entity);
      return entity;
    }),
  };

  const allocRepo = {
    find: vi.fn().mockResolvedValue([]),
  };

  const getRepo = (entity: any) => {
    if (entity === InventoryBalanceEntity) return balanceRepo;
    if (entity === InventoryReservationEntity) return resRepo;
    if (entity === InventoryMovementEntity) return mvRepo;
    if (entity === StockAllocationEntity) return allocRepo;
    return {};
  };

  const manager = {
    getRepository: vi.fn(getRepo),
    query: vi.fn().mockResolvedValue([{ lock: 1 }]),
  } as unknown as EntityManager;

  const db = {
    manager,
    getRepository: vi.fn(getRepo),
    transaction: vi.fn(async (cb: (m: EntityManager) => Promise<any>) =>
      cb(manager),
    ),
  } as unknown as DataSource;

  return { db, state };
}

describe('ReservationsService (NEX-FUL-03)', () => {
  let service: ReservationsService;
  let db: ReturnType<typeof makeDb>['db'];
  let state: ReturnType<typeof makeDb>['state'];

  function seedBalance(
    skuId: string,
    total: number,
    available: number,
    reserved = 0,
  ) {
    state.balances.set(`${skuId}:${WAREHOUSE_ID}`, {
      id: `bal-seed-${skuId}`,
      skuId,
      warehouseId: WAREHOUSE_ID,
      totalQty: String(total),
      availableQty: String(available),
      reservedQty: String(reserved),
      unavailableQty: '0',
      version: '0',
    });
  }

  beforeEach(() => {
    const built = makeDb();
    db = built.db;
    state = built.state;
    service = new ReservationsService(db, makeAllocationStub());
  });

  describe('reserve()', () => {
    it('returns persisted allocations when orderId is provided', async () => {
      seedBalance(SKU_1, 10, 10);
      const allocation = {
        id: 'alloc-1',
        order_id: 'order-1',
        order_item_ref: 'line-1',
        sku_id: SKU_1,
        warehouse_id: WAREHOUSE_ID,
        quantity: '3',
        reservation_group_id: RES_1,
        status: 'ALLOCATED',
        created_at: new Date(),
        updated_at: new Date(),
      };
      const allocationService = makeAllocationStub();
      vi.mocked(allocationService.commit).mockResolvedValue([allocation]);
      service = new ReservationsService(db, allocationService);

      const result = await service.reserve(
        {
          reservationId: RES_1,
          checkoutSessionId: CHECKOUT_1,
          buyerUserId: 'user-1',
          orderId: 'order-1',
          ttlMinutes: 30,
          items: [{ skuId: SKU_1, quantity: 3, orderItemRef: 'line-1' }],
        },
        'commerce',
      );

      expect(result.allocations).toEqual([
        expect.objectContaining({
          orderId: 'order-1',
          orderItemRef: 'line-1',
          skuId: SKU_1,
          warehouseId: WAREHOUSE_ID,
        }),
      ]);
      expect(allocationService.commit).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ orderId: 'order-1' }),
      );
    });

    it('moves available→reserved and inserts RESERVE movement', async () => {
      seedBalance(SKU_1, 10, 10);

      const dto: CreateReservationDto = {
        reservationId: RES_1,
        checkoutSessionId: CHECKOUT_1,
        ttlMinutes: 30,
        items: [{ skuId: SKU_1, quantity: 3 }],
      };

      const result = await service.reserve(dto, 'commerce');
      expect(result.status).toBe('RESERVED');
      expect(result.reservationId).toBe(RES_1);
      expect(new Date(result.expiresAt).getTime()).toBeGreaterThan(Date.now());

      const bal = state.balances.get(`${SKU_1}:${WAREHOUSE_ID}`)!;
      expect(bal.availableQty).toBe('7');
      expect(bal.reservedQty).toBe('3');
      expect(bal.totalQty).toBe('10');

      expect(state.movements).toHaveLength(1);
      expect(state.movements[0].movementType).toBe('RESERVE');
      expect(state.movements[0].beforeQty).toEqual({
        total_qty: 10,
        available_qty: 10,
        reserved_qty: 0,
        unavailable_qty: 0,
      });
      expect(state.movements[0].afterQty).toEqual({
        total_qty: 10,
        available_qty: 7,
        reserved_qty: 3,
        unavailable_qty: 0,
      });
      expect(state.movements[0].referenceType).toBe('CHECKOUT');
      expect(state.movements[0].referenceId).toBe(CHECKOUT_1);
    });

    it('rejects insufficient stock with 409 INVENTORY_INSUFFICIENT', async () => {
      seedBalance(SKU_1, 2, 2);

      const dto: CreateReservationDto = {
        reservationId: RES_1,
        ttlMinutes: 30,
        items: [{ skuId: SKU_1, quantity: 5 }],
      };

      await expect(service.reserve(dto, 'commerce')).rejects.toMatchObject({
        response: { code: 'INVENTORY_INSUFFICIENT' },
      });
      expect(state.balances.get(`${SKU_1}:${WAREHOUSE_ID}`)!.availableQty).toBe(
        '2',
      );
      expect(state.movements).toHaveLength(0);
    });

    it('is idempotent for the same reservationId + same items (no double decrement)', async () => {
      seedBalance(SKU_1, 10, 10);

      const dto: CreateReservationDto = {
        reservationId: RES_1,
        ttlMinutes: 30,
        items: [{ skuId: SKU_1, quantity: 3 }],
      };

      const first = await service.reserve(dto, 'commerce');
      const second = await service.reserve(dto, 'commerce');

      expect(second).toEqual(first);
      const bal = state.balances.get(`${SKU_1}:${WAREHOUSE_ID}`)!;
      expect(bal.availableQty).toBe('7');
      expect(bal.reservedQty).toBe('3');
      expect(state.movements).toHaveLength(1);
      expect(state.reservations.size).toBe(1);
    });

    it('rejects same reservationId with a different SKU set (409 IDEMPOTENCY_KEY_REUSED)', async () => {
      seedBalance(SKU_1, 10, 10);
      seedBalance(SKU_2, 10, 10);

      await service.reserve(
        {
          reservationId: RES_1,
          ttlMinutes: 30,
          items: [{ skuId: SKU_1, quantity: 2 }],
        },
        'commerce',
      );

      await expect(
        service.reserve(
          {
            reservationId: RES_1,
            ttlMinutes: 30,
            items: [{ skuId: SKU_2, quantity: 2 }],
          },
          'commerce',
        ),
      ).rejects.toMatchObject({ response: { code: 'IDEMPOTENCY_KEY_REUSED' } });
    });

    it('rejects same reservationId with different quantities (409 IDEMPOTENCY_KEY_REUSED)', async () => {
      seedBalance(SKU_1, 10, 10);

      await service.reserve(
        {
          reservationId: RES_1,
          ttlMinutes: 30,
          items: [{ skuId: SKU_1, quantity: 2 }],
        },
        'commerce',
      );

      await expect(
        service.reserve(
          {
            reservationId: RES_1,
            ttlMinutes: 30,
            items: [{ skuId: SKU_1, quantity: 3 }],
          },
          'commerce',
        ),
      ).rejects.toMatchObject({ response: { code: 'IDEMPOTENCY_KEY_REUSED' } });
    });

    it('rejects duplicate skuId in one request (400 DUPLICATE_SKU_IN_RESERVATION)', async () => {
      seedBalance(SKU_1, 10, 10);

      await expect(
        service.reserve(
          {
            reservationId: RES_1,
            ttlMinutes: 30,
            items: [
              { skuId: SKU_1, quantity: 1 },
              { skuId: SKU_1, quantity: 2 },
            ],
          },
          'commerce',
        ),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('rejects quantity = 0 (400 INVENTORY_QUANTITY_INVALID)', async () => {
      await expect(
        service.reserve(
          {
            reservationId: RES_1,
            ttlMinutes: 30,
            items: [{ skuId: SKU_1, quantity: 0 }],
          },
          'commerce',
        ),
      ).rejects.toMatchObject({
        response: { code: 'INVENTORY_QUANTITY_INVALID' },
      });
    });

    it('reserves multiple SKUs atomically in one transaction', async () => {
      seedBalance(SKU_1, 10, 10);
      seedBalance(SKU_2, 5, 5);

      const result = await service.reserve(
        {
          reservationId: RES_1,
          ttlMinutes: 30,
          items: [
            { skuId: SKU_1, quantity: 4 },
            { skuId: SKU_2, quantity: 2 },
          ],
        },
        'commerce',
      );

      expect(result.status).toBe('RESERVED');
      expect(state.balances.get(`${SKU_1}:${WAREHOUSE_ID}`)!.availableQty).toBe(
        '6',
      );
      expect(state.balances.get(`${SKU_2}:${WAREHOUSE_ID}`)!.availableQty).toBe(
        '3',
      );
      expect(state.reservations.size).toBe(2);
      expect(state.movements).toHaveLength(2);
    });

    it('uses AUCTION reference type when caller is auction and no checkoutSessionId', async () => {
      seedBalance(SKU_1, 10, 10);

      await service.reserve(
        {
          reservationId: RES_1,
          ttlMinutes: 30,
          items: [{ skuId: SKU_1, quantity: 1 }],
        },
        'auction',
      );

      expect(state.movements[0].referenceType).toBe('AUCTION');
    });
  });

  describe('release()', () => {
    beforeEach(() => {
      seedBalance(SKU_1, 10, 10);
    });

    it('restores available_qty and moves reservation status to RELEASED', async () => {
      await service.reserve(
        {
          reservationId: RES_1,
          ttlMinutes: 30,
          items: [{ skuId: SKU_1, quantity: 4 }],
        },
        'commerce',
      );

      const result = await service.release(RES_1);
      expect(result).toEqual({ released: true });

      const bal = state.balances.get(`${SKU_1}:${WAREHOUSE_ID}`)!;
      expect(bal.availableQty).toBe('10');
      expect(bal.reservedQty).toBe('0');

      const reservation = [...state.reservations.values()][0];
      expect(reservation.status).toBe('RELEASED');
      expect(state.movements.at(-1)!.movementType).toBe('RELEASE');
    });

    it('is idempotent — second release returns { released: true } without extra movements', async () => {
      await service.reserve(
        {
          reservationId: RES_1,
          ttlMinutes: 30,
          items: [{ skuId: SKU_1, quantity: 4 }],
        },
        'commerce',
      );
      await service.release(RES_1);
      const movementCount = state.movements.length;

      await expect(service.release(RES_1)).resolves.toEqual({ released: true });
      expect(state.movements.length).toBe(movementCount);
    });

    it('throws 404 when the reservation group does not exist', async () => {
      await expect(service.release(RES_1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('rejects release of a COMMITTED reservation (409 RESERVATION_ALREADY_COMMITTED)', async () => {
      await service.reserve(
        {
          reservationId: RES_1,
          ttlMinutes: 30,
          items: [{ skuId: SKU_1, quantity: 2 }],
        },
        'commerce',
      );
      await service.commit(RES_1);

      await expect(service.release(RES_1)).rejects.toMatchObject({
        response: { code: 'RESERVATION_ALREADY_COMMITTED' },
      });
    });
  });

  describe('commit()', () => {
    beforeEach(() => {
      seedBalance(SKU_1, 10, 10);
    });

    it('moves reserved→out-of-system (total_qty and reserved_qty decrease)', async () => {
      await service.reserve(
        {
          reservationId: RES_1,
          ttlMinutes: 30,
          items: [{ skuId: SKU_1, quantity: 3 }],
        },
        'commerce',
      );

      const result = await service.commit(RES_1);
      expect(result.status).toBe('COMMITTED');
      expect(result.reservationId).toBe(RES_1);

      const bal = state.balances.get(`${SKU_1}:${WAREHOUSE_ID}`)!;
      expect(bal.totalQty).toBe('7');
      expect(bal.availableQty).toBe('7');
      expect(bal.reservedQty).toBe('0');

      const reservation = [...state.reservations.values()][0];
      expect(reservation.status).toBe('COMMITTED');
      expect(reservation.committedAt).not.toBeNull();
      expect(state.movements.at(-1)!.movementType).toBe('COMMIT');
    });

    it('is idempotent — second commit returns COMMITTED without extra movements', async () => {
      await service.reserve(
        {
          reservationId: RES_1,
          ttlMinutes: 30,
          items: [{ skuId: SKU_1, quantity: 2 }],
        },
        'commerce',
      );
      const first = await service.commit(RES_1);
      const movementCount = state.movements.length;

      const second = await service.commit(RES_1);
      expect(second.status).toBe('COMMITTED');
      expect(state.movements.length).toBe(movementCount);
      expect(state.balances.get(`${SKU_1}:${WAREHOUSE_ID}`)!.totalQty).toBe(
        '8',
      );
      expect(first.committedAt).toBeTruthy();
    });

    it('throws 404 when reservation does not exist', async () => {
      await expect(service.commit(RES_1)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('rejects commit of a RELEASED reservation (409 RESERVATION_ALREADY_RELEASED)', async () => {
      await service.reserve(
        {
          reservationId: RES_1,
          ttlMinutes: 30,
          items: [{ skuId: SKU_1, quantity: 2 }],
        },
        'commerce',
      );
      await service.release(RES_1);

      await expect(service.commit(RES_1)).rejects.toMatchObject({
        response: { code: 'RESERVATION_ALREADY_RELEASED' },
      });
    });
  });

  describe('concurrent requests', () => {
    it('second reserve against the same balance sees reduced availability', async () => {
      seedBalance(SKU_1, 5, 5);

      await service.reserve(
        {
          reservationId: RES_1,
          ttlMinutes: 30,
          items: [{ skuId: SKU_1, quantity: 3 }],
        },
        'commerce',
      );

      await expect(
        service.reserve(
          {
            reservationId: '99999999-9999-4999-8999-999999999999',
            ttlMinutes: 30,
            items: [{ skuId: SKU_1, quantity: 4 }],
          },
          'commerce',
        ),
      ).rejects.toMatchObject({ response: { code: 'INVENTORY_INSUFFICIENT' } });
    });
  });
});
