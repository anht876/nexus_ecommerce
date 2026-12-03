import { describe, it, expect, vi } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { WarehouseAllocationService } from './warehouse-allocation.service.js';
import {
  StockAllocationEntity,
  WarehouseEntity,
} from '../../database/entities/fulfillment.entities.js';

const WH_DEFAULT = '00000000-0000-4000-8000-000000000001';
const WH_SECOND = '00000000-0000-4000-8000-000000000002';
const WH_THIRD = '00000000-0000-4000-8000-000000000003';
const SKU_A = '33333333-3333-4333-8333-333333333331';
const SKU_B = '33333333-3333-4333-8333-333333333332';

interface WarehouseRow {
  warehouse_id: string;
  warehouse_code: string;
  is_default: boolean;
  sku_id: string | null;
  available_qty: string | null;
}

function makeDb(rows: WarehouseRow[], commitRow?: any) {
  const persistedAllocation = commitRow ?? {
    id: 'alloc-1',
    orderId: 'order-1',
    orderItemRef: 'line-1',
    skuId: SKU_A,
    warehouseId: WH_DEFAULT,
    quantity: '5',
    reservationGroupId: 'res-1',
    status: 'ALLOCATED',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const warehouseQb = {
    leftJoin: vi.fn().mockReturnThis(),
    select: vi.fn().mockReturnThis(),
    addSelect: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    orderBy: vi.fn().mockReturnThis(),
    addOrderBy: vi.fn().mockReturnThis(),
    getRawMany: vi.fn().mockResolvedValue(rows),
  };

  const allocQb = {
    insert: vi.fn().mockReturnThis(),
    into: vi.fn().mockReturnThis(),
    values: vi.fn().mockReturnThis(),
    orUpdate: vi.fn().mockReturnThis(),
    execute: vi.fn().mockResolvedValue({ affected: 1 }),
  };

  const getRepository = vi.fn((entity: any) => {
    if (entity === WarehouseEntity) {
      return { createQueryBuilder: vi.fn().mockReturnValue(warehouseQb) };
    }
    if (entity === StockAllocationEntity) {
      return {
        createQueryBuilder: vi.fn().mockReturnValue(allocQb),
        findOne: vi.fn().mockResolvedValue(persistedAllocation),
      };
    }
    return {};
  });

  const manager = { getRepository };
  return { manager, getRepository } as unknown as DataSource & {
    manager: typeof manager;
  };
}

function makeConfig(values: Record<string, string | undefined>) {
  return { get: (key: string) => values[key] } as unknown as ConfigService;
}

function balanceRow(
  warehouseId: string,
  warehouseCode: string,
  isDefault: boolean,
  skuId: string | null,
  available: number,
): WarehouseRow {
  return {
    warehouse_id: warehouseId,
    warehouse_code: warehouseCode,
    is_default: isDefault,
    sku_id: skuId,
    available_qty: skuId === null ? null : String(available),
  };
}

async function buildService(
  rows: WarehouseRow[],
  configValues: Record<string, string | undefined>,
) {
  const db = makeDb(rows);
  const module: TestingModule = await Test.createTestingModule({
    providers: [
      WarehouseAllocationService,
      { provide: DataSource, useValue: db },
      { provide: ConfigService, useValue: makeConfig(configValues) },
    ],
  }).compile();
  return { service: module.get(WarehouseAllocationService), db };
}

describe('WarehouseAllocationService — NEX-FUL-04', () => {
  describe('plan() — FEATURE_MULTI_WAREHOUSE_ENABLED=false (default)', () => {
    it('returns single default warehouse when stock is sufficient', async () => {
      const { service } = await buildService(
        [balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 10)],
        { DEFAULT_WAREHOUSE_ID: 'WH_001' },
      );

      const plan = await service.plan({
        items: [{ skuId: SKU_A, quantity: 3 }],
      });

      expect(plan.totalWarehouses).toBe(1);
      expect(plan.warehouses).toEqual([WH_DEFAULT]);
      expect(plan.warehouseCodes).toEqual(['WH_001']);
      expect(plan.multiWarehouse).toBe(false);
      expect(plan.lines[0].splits).toEqual([
        { warehouseId: WH_DEFAULT, warehouseCode: 'WH_001', quantity: 3 },
      ]);
    });

    it('does NOT spill over to a second warehouse even if it has stock', async () => {
      const { service } = await buildService(
        [
          balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 2),
          balanceRow(WH_SECOND, 'WH_002', false, SKU_A, 10),
        ],
        {},
      );

      await expect(
        service.plan({ items: [{ skuId: SKU_A, quantity: 5 }] }),
      ).rejects.toMatchObject({
        response: { code: 'INVENTORY_INSUFFICIENT' },
      });
    });

    it('throws FULFILLMENT_DEFAULT_WAREHOUSE_MISSING when no warehouse is flagged is_default', async () => {
      const { service } = await buildService(
        [balanceRow(WH_SECOND, 'WH_002', false, SKU_A, 10)],
        {},
      );

      await expect(
        service.plan({ items: [{ skuId: SKU_A, quantity: 1 }] }),
      ).rejects.toMatchObject({
        response: { code: 'FULFILLMENT_DEFAULT_WAREHOUSE_MISSING' },
      });
    });
  });

  describe('plan() — FEATURE_MULTI_WAREHOUSE_ENABLED=true', () => {
    it('uses a single warehouse when it can fulfill the SKU entirely', async () => {
      const { service } = await buildService(
        [
          balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 10),
          balanceRow(WH_SECOND, 'WH_002', false, SKU_A, 5),
        ],
        {
          FEATURE_MULTI_WAREHOUSE_ENABLED: 'true',
          MAX_WAREHOUSES_PER_ORDER: '2',
        },
      );

      const plan = await service.plan({
        items: [{ skuId: SKU_A, quantity: 4 }],
      });
      expect(plan.totalWarehouses).toBe(1);
      expect(plan.warehouses).toEqual([WH_DEFAULT]);
      expect(plan.multiWarehouse).toBe(true);
    });

    it('splits a single SKU across 2 warehouses when no single warehouse has enough stock', async () => {
      const { service } = await buildService(
        [
          balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 3),
          balanceRow(WH_SECOND, 'WH_002', false, SKU_A, 5),
        ],
        {
          FEATURE_MULTI_WAREHOUSE_ENABLED: 'true',
          MAX_WAREHOUSES_PER_ORDER: '2',
        },
      );

      const plan = await service.plan({
        items: [{ skuId: SKU_A, quantity: 6 }],
      });
      expect(plan.totalWarehouses).toBe(2);
      const splits = plan.lines[0].splits;
      expect(splits).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ warehouseId: WH_DEFAULT, quantity: 3 }),
          expect.objectContaining({ warehouseId: WH_SECOND, quantity: 3 }),
        ]),
      );
      expect(splits.reduce((sum, s) => sum + s.quantity, 0)).toBe(6);
    });

    it('throws ALLOCATION_MAX_WAREHOUSES_EXCEEDED when plan needs more than max config', async () => {
      const { service } = await buildService(
        [
          balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 2),
          balanceRow(WH_SECOND, 'WH_002', false, SKU_A, 2),
          balanceRow(WH_THIRD, 'WH_003', false, SKU_A, 2),
        ],
        {
          FEATURE_MULTI_WAREHOUSE_ENABLED: 'true',
          MAX_WAREHOUSES_PER_ORDER: '2',
        },
      );

      await expect(
        service.plan({ items: [{ skuId: SKU_A, quantity: 6 }] }),
      ).rejects.toMatchObject({
        response: { code: 'ALLOCATION_MAX_WAREHOUSES_EXCEEDED' },
      });
    });

    it('throws INVENTORY_INSUFFICIENT when total stock across active warehouses is not enough', async () => {
      const { service } = await buildService(
        [
          balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 2),
          balanceRow(WH_SECOND, 'WH_002', false, SKU_A, 2),
        ],
        {
          FEATURE_MULTI_WAREHOUSE_ENABLED: 'true',
          MAX_WAREHOUSES_PER_ORDER: '2',
        },
      );

      await expect(
        service.plan({ items: [{ skuId: SKU_A, quantity: 5 }] }),
      ).rejects.toMatchObject({
        response: { code: 'INVENTORY_INSUFFICIENT', details: { shortage: 1 } },
      });
    });

    it('ignores inactive warehouses (they are filtered by the query)', async () => {
      const { service } = await buildService(
        [balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 10)],
        {
          FEATURE_MULTI_WAREHOUSE_ENABLED: 'true',
          MAX_WAREHOUSES_PER_ORDER: '2',
        },
      );

      const plan = await service.plan({
        items: [{ skuId: SKU_A, quantity: 8 }],
      });
      expect(plan.totalWarehouses).toBe(1);
      expect(plan.warehouses).toEqual([WH_DEFAULT]);
    });

    it('allocates two distinct SKUs and returns union of warehouses', async () => {
      const { service } = await buildService(
        [
          balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 10),
          balanceRow(WH_DEFAULT, 'WH_001', true, SKU_B, 2),
          balanceRow(WH_SECOND, 'WH_002', false, SKU_B, 10),
        ],
        {
          FEATURE_MULTI_WAREHOUSE_ENABLED: 'true',
          MAX_WAREHOUSES_PER_ORDER: '2',
        },
      );

      const plan = await service.plan({
        items: [
          { skuId: SKU_A, quantity: 5 },
          { skuId: SKU_B, quantity: 5 },
        ],
      });
      expect(plan.totalWarehouses).toBe(2);
      expect(new Set(plan.warehouses)).toEqual(
        new Set([WH_DEFAULT, WH_SECOND]),
      );
    });
  });

  describe('plan() — input validation', () => {
    it('rejects empty item list', async () => {
      const { service } = await buildService(
        [balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 1)],
        {},
      );

      await expect(service.plan({ items: [] })).rejects.toMatchObject({
        response: { code: 'ALLOCATION_ITEMS_REQUIRED' },
      });
    });

    it('rejects when no active warehouse exists', async () => {
      const { service } = await buildService([], {});

      await expect(
        service.plan({ items: [{ skuId: SKU_A, quantity: 1 }] }),
      ).rejects.toMatchObject({
        response: { code: 'FULFILLMENT_NO_ACTIVE_WAREHOUSE' },
      });
    });
  });

  describe('commit()', () => {
    it('inserts a stock_allocations row with ON CONFLICT DO UPDATE for each split', async () => {
      const { service, db } = await buildService(
        [balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 10)],
        {},
      );

      const plan = await service.plan({
        items: [{ skuId: SKU_A, quantity: 5, orderItemRef: 'line-1' }],
      });
      const result = await service.commit(db.manager as any, {
        orderId: 'order-1',
        reservationGroupId: 'res-1',
        plan,
      });

      expect(result[0]).toMatchObject({
        order_id: 'order-1',
        order_item_ref: 'line-1',
        sku_id: SKU_A,
        warehouse_id: WH_DEFAULT,
        quantity: '5',
        reservation_group_id: 'res-1',
        status: 'ALLOCATED',
      });
    });

    it('reads the persisted entity after insert/upsert', async () => {
      const db = makeDb([balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 10)], {
        id: 'alloc-1',
        orderId: 'order-1',
        orderItemRef: 'line-1',
        skuId: SKU_A,
        warehouseId: WH_DEFAULT,
        quantity: '5',
        reservationGroupId: 'res-1',
        status: 'ALLOCATED',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      const service = new WarehouseAllocationService(
        db as unknown as DataSource,
        makeConfig({}),
      );
      const plan = await service.plan({
        items: [{ skuId: SKU_A, quantity: 5, orderItemRef: 'line-1' }],
      });

      await expect(
        service.commit((db as any).manager, {
          orderId: 'order-1',
          reservationGroupId: 'res-1',
          plan,
        }),
      ).resolves.toMatchObject([
        {
          order_id: 'order-1',
          order_item_ref: 'line-1',
          sku_id: SKU_A,
          warehouse_id: WH_DEFAULT,
        },
      ]);
    });

    it('throws ALLOCATION_ORDER_ITEM_REF_REQUIRED when a line has no orderItemRef', async () => {
      const { service, db } = await buildService(
        [balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 10)],
        {},
      );
      const plan = await service.plan({
        items: [{ skuId: SKU_A, quantity: 5 }],
      });

      await expect(
        service.commit(db.manager as any, {
          orderId: 'order-1',
          reservationGroupId: 'res-1',
          plan,
        }),
      ).rejects.toMatchObject({
        response: { code: 'ALLOCATION_ORDER_ITEM_REF_REQUIRED' },
      });
    });

    it('throws ALLOCATION_ORDER_ID_REQUIRED when orderId is blank', async () => {
      const { service, db } = await buildService(
        [balanceRow(WH_DEFAULT, 'WH_001', true, SKU_A, 10)],
        {},
      );
      const plan = await service.plan({
        items: [{ skuId: SKU_A, quantity: 5, orderItemRef: 'line-1' }],
      });

      await expect(
        service.commit(db.manager as any, {
          orderId: '   ',
          reservationGroupId: 'res-1',
          plan,
        }),
      ).rejects.toMatchObject({
        response: { code: 'ALLOCATION_ORDER_ID_REQUIRED' },
      });
    });
  });
});
