import { describe, it, expect, vi } from 'vitest';
import { ConflictException, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { InventoryService } from './inventory.service.js';
import type { AdjustInventoryDto } from './dto/adjust-inventory.dto.js';
import {
  InventoryBalanceEntity,
  InventoryMovementEntity,
} from '../database/entities/fulfillment.entities.js';

const ACTOR = {
  userId: '00000000-0000-4000-8000-000000000099',
  permissions: ['SHIPPING.MANUAL_OVERRIDE'],
};
const SKU_ID = '33333333-3333-4333-8333-333333333331';
const WH_ID = '00000000-0000-4000-8000-000000000001';

function makeBalance(
  overrides: Partial<{
    total: string;
    available: string;
    reserved: string;
    unavailable: string;
    version: string;
  }> = {},
) {
  return {
    id: 'balance-1',
    skuId: SKU_ID,
    warehouseId: WH_ID,
    totalQty: overrides.total ?? '10',
    availableQty: overrides.available ?? '8',
    reservedQty: overrides.reserved ?? '2',
    unavailableQty: overrides.unavailable ?? '0',
    version: overrides.version ?? '1',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function makeDb(initialBalance?: any, updateSuccess = true) {
  let balance = initialBalance ? { ...initialBalance } : makeBalance();
  const movements: any[] = [];

  const balanceQb = {
    insert: vi.fn().mockReturnThis(),
    into: vi.fn().mockReturnThis(),
    values: vi.fn().mockImplementation((val) => {
      if (!balance) {
        balance = {
          id: 'balance-1',
          skuId: val.skuId,
          warehouseId: val.warehouseId,
          totalQty: '0',
          availableQty: '0',
          reservedQty: '0',
          unavailableQty: '0',
          version: '0',
          createdAt: new Date(),
          updatedAt: new Date(),
        };
      }
      return balanceQb;
    }),
    orUpdate: vi.fn().mockReturnThis(),
    setLock: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    getOne: vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(balance ? { ...balance } : null),
      ),
    update: vi.fn().mockReturnThis(),
    set: vi.fn().mockImplementation((setVals) => {
      (balanceQb as any)._pendingSet = setVals;
      return balanceQb;
    }),
    returning: vi.fn().mockReturnThis(),
    execute: vi.fn().mockImplementation(async () => {
      if (!updateSuccess) return { affected: 0, raw: [] };
      const setVals = (balanceQb as any)._pendingSet;
      if (setVals && balance) {
        if (setVals.totalQty !== undefined)
          balance.totalQty = String(setVals.totalQty);
        if (setVals.availableQty !== undefined)
          balance.availableQty = String(setVals.availableQty);
        if (setVals.reservedQty !== undefined)
          balance.reservedQty = String(setVals.reservedQty);
        if (setVals.unavailableQty !== undefined)
          balance.unavailableQty = String(setVals.unavailableQty);
        balance.version = String(Number(balance.version) + 1);
        const rawRow = {
          id: balance.id,
          sku_id: balance.skuId,
          warehouse_id: balance.warehouseId,
          total_qty: balance.totalQty,
          available_qty: balance.availableQty,
          reserved_qty: balance.reservedQty,
          unavailable_qty: balance.unavailableQty,
          version: balance.version,
          created_at: balance.createdAt,
          updated_at: balance.updatedAt,
        };
        return { affected: 1, raw: [rawRow] };
      }
      return { affected: 1, raw: [] };
    }),
  };

  const balanceRepo = {
    findOne: vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(balance ? { ...balance } : null),
      ),
    createQueryBuilder: vi.fn().mockReturnValue(balanceQb),
  };

  const movementRepo = {
    create: vi.fn((data) => ({
      ...data,
      id: `mv-${movements.length + 1}`,
      createdAt: new Date(),
    })),
    save: vi.fn(async (m) => {
      movements.push(m);
      return m;
    }),
  };

  const getRepo = (entity: any) => {
    if (entity === InventoryBalanceEntity) return balanceRepo;
    if (entity === InventoryMovementEntity) return movementRepo;
    return {};
  };

  const manager = { getRepository: vi.fn(getRepo) } as unknown as EntityManager;
  const db = {
    getRepository: vi.fn(getRepo),
    transaction: vi.fn(async (cb: (m: EntityManager) => Promise<any>) =>
      cb(manager),
    ),
  } as unknown as DataSource;

  return {
    db,
    manager,
    balanceRepo,
    balanceQb,
    movementRepo,
    movements,
    getBalance: () => balance,
  };
}

describe('InventoryService — NEX-FUL-02', () => {
  describe('adjust() — INTAKE', () => {
    it('increments total and available, records before/after ledger snapshot', async () => {
      const { db, movements } = makeDb(
        makeBalance({
          total: '10',
          available: '8',
          reserved: '2',
          unavailable: '0',
        }),
      );
      const service = new InventoryService(db);

      const dto: AdjustInventoryDto = {
        skuId: SKU_ID,
        warehouseId: WH_ID,
        operation: 'INTAKE',
        quantity: 5,
        reason: 'Supplier PO-001 delivery',
        referenceType: 'MANUAL',
        referenceId: 'PO-001',
      };
      const result = await service.adjust(dto, ACTOR);

      expect(result.balance.total_qty).toBe('15');
      expect(result.balance.available_qty).toBe('13');
      expect(result.balance.reserved_qty).toBe('2');
      expect(result.balance.unavailable_qty).toBe('0');

      expect(movements).toHaveLength(1);
      expect(movements[0].movementType).toBe('INTAKE');
      expect(movements[0].quantity).toBe('5');
      expect(movements[0].beforeQty).toEqual({
        total_qty: 10,
        available_qty: 8,
        reserved_qty: 2,
        unavailable_qty: 0,
      });
      expect(movements[0].afterQty).toEqual({
        total_qty: 15,
        available_qty: 13,
        reserved_qty: 2,
        unavailable_qty: 0,
      });
      expect(movements[0].reason).toBe('Supplier PO-001 delivery');
      expect(movements[0].createdBy).toBe(ACTOR.userId);
    });
  });

  describe('adjust() — DAMAGE', () => {
    it('moves quantity from available to unavailable without changing total', async () => {
      const { db, movements } = makeDb(
        makeBalance({
          total: '10',
          available: '8',
          reserved: '2',
          unavailable: '0',
        }),
      );
      const service = new InventoryService(db);

      const result = await service.adjust(
        {
          skuId: SKU_ID,
          warehouseId: WH_ID,
          operation: 'DAMAGE',
          quantity: 3,
          reason: 'Water damage from leak',
        },
        ACTOR,
      );

      expect(result.balance.total_qty).toBe('10');
      expect(result.balance.available_qty).toBe('5');
      expect(result.balance.reserved_qty).toBe('2');
      expect(result.balance.unavailable_qty).toBe('3');

      expect(movements[0].movementType).toBe('DAMAGE');
      expect(movements[0].quantity).toBe('3');
    });
  });

  describe('adjust() — WRITE_OFF', () => {
    it('decrements total and available together, preserving invariant', async () => {
      const { db } = makeDb(
        makeBalance({
          total: '10',
          available: '8',
          reserved: '2',
          unavailable: '0',
        }),
      );
      const service = new InventoryService(db);

      const result = await service.adjust(
        {
          skuId: SKU_ID,
          warehouseId: WH_ID,
          operation: 'WRITE_OFF',
          quantity: 3,
          reason: 'Expired stock disposal',
        },
        ACTOR,
      );

      expect(result.balance.total_qty).toBe('7');
      expect(result.balance.available_qty).toBe('5');
      expect(result.balance.reserved_qty).toBe('2');
      expect(result.balance.unavailable_qty).toBe('0');
    });
  });

  describe('adjust() — REPAIR', () => {
    it('moves quantity from unavailable back to available', async () => {
      const { db } = makeDb(
        makeBalance({
          total: '10',
          available: '5',
          reserved: '2',
          unavailable: '3',
        }),
      );
      const service = new InventoryService(db);

      const result = await service.adjust(
        {
          skuId: SKU_ID,
          warehouseId: WH_ID,
          operation: 'REPAIR',
          quantity: 2,
          reason: 'Repaired units back to sellable stock',
        },
        ACTOR,
      );

      expect(result.balance.total_qty).toBe('10');
      expect(result.balance.available_qty).toBe('7');
      expect(result.balance.unavailable_qty).toBe('1');
    });
  });

  describe('adjust() — invariant protection', () => {
    it('rejects DAMAGE when available would go negative', async () => {
      const { db } = makeDb(
        makeBalance({
          total: '5',
          available: '2',
          reserved: '3',
          unavailable: '0',
        }),
      );
      const service = new InventoryService(db);

      await expect(
        service.adjust(
          {
            skuId: SKU_ID,
            warehouseId: WH_ID,
            operation: 'DAMAGE',
            quantity: 5,
            reason: 'Damage exceeding available stock',
          },
          ACTOR,
        ),
      ).rejects.toMatchObject({
        response: { code: 'INVENTORY_INSUFFICIENT_QUANTITY' },
      });
    });

    it('rejects WRITE_OFF when total would go negative', async () => {
      const { db } = makeDb(
        makeBalance({
          total: '3',
          available: '3',
          reserved: '0',
          unavailable: '0',
        }),
      );
      const service = new InventoryService(db);

      await expect(
        service.adjust(
          {
            skuId: SKU_ID,
            warehouseId: WH_ID,
            operation: 'WRITE_OFF',
            quantity: 10,
            reason: 'Write off more than on hand',
          },
          ACTOR,
        ),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('rejects REPAIR when unavailable would go negative', async () => {
      const { db } = makeDb(
        makeBalance({
          total: '10',
          available: '8',
          reserved: '2',
          unavailable: '0',
        }),
      );
      const service = new InventoryService(db);

      await expect(
        service.adjust(
          {
            skuId: SKU_ID,
            warehouseId: WH_ID,
            operation: 'REPAIR',
            quantity: 1,
            reason: 'No damaged units to repair',
          },
          ACTOR,
        ),
      ).rejects.toMatchObject({
        response: { code: 'INVENTORY_INSUFFICIENT_QUANTITY' },
      });
    });

    it('rejects quantity=0 before touching the DB', async () => {
      const { db, balanceRepo } = makeDb();
      const service = new InventoryService(db);

      await expect(
        service.adjust(
          {
            skuId: SKU_ID,
            warehouseId: WH_ID,
            operation: 'INTAKE',
            quantity: 0,
            reason: 'Zero quantity',
          },
          ACTOR,
        ),
      ).rejects.toMatchObject({
        response: { code: 'INVENTORY_QUANTITY_INVALID' },
      });
      expect(balanceRepo.createQueryBuilder).not.toHaveBeenCalled();
    });

    it('rejects quantity=-1 before touching the DB', async () => {
      const { db, balanceRepo } = makeDb();
      const service = new InventoryService(db);

      await expect(
        service.adjust(
          {
            skuId: SKU_ID,
            warehouseId: WH_ID,
            operation: 'INTAKE',
            quantity: -1,
            reason: 'Negative quantity',
          },
          ACTOR,
        ),
      ).rejects.toMatchObject({
        response: { code: 'INVENTORY_QUANTITY_INVALID' },
      });
      expect(balanceRepo.createQueryBuilder).not.toHaveBeenCalled();
    });
  });

  describe('adjust() — concurrency safety', () => {
    it('fails with INVENTORY_CONCURRENT_UPDATE when version guard rejects the UPDATE', async () => {
      const { db } = makeDb(makeBalance({ version: '2' }), false);
      const service = new InventoryService(db);

      await expect(
        service.adjust(
          {
            skuId: SKU_ID,
            warehouseId: WH_ID,
            operation: 'INTAKE',
            quantity: 1,
            reason: 'Concurrent conflict simulation',
          },
          ACTOR,
        ),
      ).rejects.toMatchObject({
        response: { code: 'INVENTORY_CONCURRENT_UPDATE' },
      });
    });

    it('creates a fresh balance via upsert on the first adjustment', async () => {
      const { db } = makeDb(
        makeBalance({
          total: '0',
          available: '0',
          reserved: '0',
          unavailable: '0',
          version: '0',
        }),
      );
      const service = new InventoryService(db);

      const result = await service.adjust(
        {
          skuId: SKU_ID,
          warehouseId: WH_ID,
          operation: 'INTAKE',
          quantity: 10,
          reason: 'First intake',
        },
        ACTOR,
      );

      expect(result.balance.total_qty).toBe('10');
      expect(result.balance.available_qty).toBe('10');
    });
  });

  describe('getBalance()', () => {
    it('throws NotFoundException when the balance row does not exist', async () => {
      const { db, balanceRepo } = makeDb();
      balanceRepo.findOne.mockResolvedValueOnce(null);
      const service = new InventoryService(db);

      await expect(service.getBalance(SKU_ID, WH_ID)).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('returns the balance row when it exists', async () => {
      const { db } = makeDb();
      const service = new InventoryService(db);

      const balance = await service.getBalance(SKU_ID, WH_ID);
      expect(balance.sku_id).toBe(SKU_ID);
      expect(balance.warehouse_id).toBe(WH_ID);
    });
  });
});
