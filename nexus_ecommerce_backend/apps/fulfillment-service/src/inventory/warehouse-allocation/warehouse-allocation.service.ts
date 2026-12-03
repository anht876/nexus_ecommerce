import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import { randomUUID } from 'node:crypto';
import {
  InventoryBalanceEntity,
  StockAllocationEntity,
  WarehouseEntity,
} from '../../database/entities/fulfillment.entities.js';

export interface AllocationItem {
  skuId: string;
  quantity: number;
  orderItemRef?: string;
}

export interface AllocationSplit {
  warehouseId: string;
  warehouseCode: string;
  quantity: number;
}

export interface AllocationLine {
  skuId: string;
  quantity: number;
  orderItemRef?: string;
  splits: AllocationSplit[];
}

export interface AllocationPlan {
  lines: AllocationLine[];
  warehouses: string[];
  warehouseCodes: string[];
  totalWarehouses: number;
  multiWarehouse: boolean;
}

export interface StockAllocationRow {
  id: string;
  order_id: string;
  order_item_ref: string;
  sku_id: string;
  warehouse_id: string;
  quantity: string;
  reservation_group_id: string | null;
  status: string;
  created_at: Date | string;
  updated_at: Date | string;
}

interface WarehouseAvailabilityRow {
  warehouse_id: string;
  warehouse_code: string;
  is_default: boolean;
  sku_id: string | null;
  available_qty: string | null;
}

@Injectable()
export class WarehouseAllocationService {
  private readonly logger = new Logger(WarehouseAllocationService.name);

  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
  ) {}

  private isMultiWarehouseEnabled(): boolean {
    const raw = (
      this.config.get<string>('FEATURE_MULTI_WAREHOUSE_ENABLED') ?? 'false'
    )
      .trim()
      .toLowerCase();
    return raw === 'true' || raw === '1' || raw === 'yes';
  }

  private maxWarehousesPerOrder(): number {
    const raw = this.config.get<string>('MAX_WAREHOUSES_PER_ORDER');
    const parsed =
      raw === undefined || raw === null || raw === '' ? 2 : Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      throw new Error(
        'MAX_WAREHOUSES_PER_ORDER must be an integer between 1 and 100.',
      );
    }
    return parsed;
  }

  private defaultWarehouseCode(): string {
    return (this.config.get<string>('DEFAULT_WAREHOUSE_ID') ?? 'WH_001').trim();
  }

  async plan(
    input: { items: AllocationItem[] },
    manager?: EntityManager,
  ): Promise<AllocationPlan> {
    if (!input.items.length) {
      throw new BadRequestException({
        code: 'ALLOCATION_ITEMS_REQUIRED',
        message: 'At least one item is required to plan allocation.',
      });
    }

    const skuIds = [...new Set(input.items.map((item) => item.skuId))];
    const executor = manager ?? this.db.manager;

    const rows = await executor
      .getRepository(WarehouseEntity)
      .createQueryBuilder('w')
      .leftJoin(
        InventoryBalanceEntity,
        'b',
        'b.warehouseId = w.id AND b.skuId IN (:...skuIds)',
        { skuIds },
      )
      .select('w.id', 'warehouse_id')
      .addSelect('w.code', 'warehouse_code')
      .addSelect('w.isDefault', 'is_default')
      .addSelect('b.skuId', 'sku_id')
      .addSelect('b.available_qty::text', 'available_qty')
      .where("w.status = 'ACTIVE'")
      .orderBy('w.isDefault', 'DESC')
      .addOrderBy('w.code', 'ASC')
      .getRawMany<WarehouseAvailabilityRow>();

    const warehouseMeta = new Map<
      string,
      { code: string; isDefault: boolean }
    >();
    const stockBySku = new Map<
      string,
      Array<{
        warehouseId: string;
        code: string;
        isDefault: boolean;
        available: number;
      }>
    >();

    for (const row of rows) {
      if (!warehouseMeta.has(row.warehouse_id)) {
        warehouseMeta.set(row.warehouse_id, {
          code: row.warehouse_code,
          isDefault: Boolean(row.is_default),
        });
      }
      if (row.sku_id) {
        if (!stockBySku.has(row.sku_id)) stockBySku.set(row.sku_id, []);
        stockBySku.get(row.sku_id)!.push({
          warehouseId: row.warehouse_id,
          code: row.warehouse_code,
          isDefault: Boolean(row.is_default),
          available: Number(row.available_qty ?? 0),
        });
      }
    }

    if (warehouseMeta.size === 0) {
      throw new ConflictException({
        code: 'FULFILLMENT_NO_ACTIVE_WAREHOUSE',
        message: 'No active warehouse is configured to fulfill the request.',
      });
    }

    const defaultWarehouse = [...warehouseMeta.entries()].find(
      ([, meta]) => meta.isDefault,
    );
    if (!defaultWarehouse) {
      throw new ConflictException({
        code: 'FULFILLMENT_DEFAULT_WAREHOUSE_MISSING',
        message: `No active default warehouse exists. Ensure ${this.defaultWarehouseCode()} is seeded with is_default=TRUE and status='ACTIVE'.`,
      });
    }
    const [defaultWarehouseId, defaultMeta] = defaultWarehouse;

    const multi = this.isMultiWarehouseEnabled();

    if (!multi) {
      const lines: AllocationLine[] = [];
      for (const item of input.items) {
        const stock = stockBySku
          .get(item.skuId)
          ?.find((w) => w.warehouseId === defaultWarehouseId);
        const available = stock?.available ?? 0;
        if (available < item.quantity) {
          throw new ConflictException({
            code: 'INVENTORY_INSUFFICIENT',
            message: `Not enough available stock for SKU ${item.skuId} at the default warehouse.`,
            details: {
              skuId: item.skuId,
              warehouseId: defaultWarehouseId,
              warehouseCode: defaultMeta.code,
              requested: item.quantity,
              available,
            },
          });
        }
        lines.push({
          skuId: item.skuId,
          quantity: item.quantity,
          orderItemRef: item.orderItemRef,
          splits: [
            {
              warehouseId: defaultWarehouseId,
              warehouseCode: defaultMeta.code,
              quantity: item.quantity,
            },
          ],
        });
      }
      return {
        lines,
        warehouses: [defaultWarehouseId],
        warehouseCodes: [defaultMeta.code],
        totalWarehouses: 1,
        multiWarehouse: false,
      };
    }

    const maxWarehouses = this.maxWarehousesPerOrder();
    const usedWarehouses = new Set<string>();
    const lines: AllocationLine[] = [];

    for (const item of input.items) {
      const stock = (stockBySku.get(item.skuId) ?? []).filter(
        (w) => w.available > 0,
      );
      const sorted = [...stock].sort((a, b) => {
        if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
        return b.available - a.available;
      });

      const single = sorted.find((w) => w.available >= item.quantity);
      if (single) {
        usedWarehouses.add(single.warehouseId);
        lines.push({
          skuId: item.skuId,
          quantity: item.quantity,
          orderItemRef: item.orderItemRef,
          splits: [
            {
              warehouseId: single.warehouseId,
              warehouseCode: single.code,
              quantity: item.quantity,
            },
          ],
        });
        continue;
      }

      let remaining = item.quantity;
      const splits: AllocationSplit[] = [];
      for (const w of sorted) {
        if (remaining <= 0) break;
        const take = Math.min(w.available, remaining);
        if (take <= 0) continue;
        splits.push({
          warehouseId: w.warehouseId,
          warehouseCode: w.code,
          quantity: take,
        });
        usedWarehouses.add(w.warehouseId);
        remaining -= take;
      }
      if (remaining > 0) {
        throw new ConflictException({
          code: 'INVENTORY_INSUFFICIENT',
          message: `Not enough available stock across active warehouses for SKU ${item.skuId}.`,
          details: {
            skuId: item.skuId,
            requested: item.quantity,
            shortage: remaining,
            consideredWarehouses: sorted.map((w) => ({
              warehouseId: w.warehouseId,
              code: w.code,
              available: w.available,
            })),
          },
        });
      }
      lines.push({
        skuId: item.skuId,
        quantity: item.quantity,
        orderItemRef: item.orderItemRef,
        splits,
      });
    }

    if (usedWarehouses.size > maxWarehouses) {
      throw new ConflictException({
        code: 'ALLOCATION_MAX_WAREHOUSES_EXCEEDED',
        message: `Allocation requires ${usedWarehouses.size} warehouses; the configured maximum is ${maxWarehouses}.`,
        details: {
          required: usedWarehouses.size,
          max: maxWarehouses,
          warehouses: [...usedWarehouses],
        },
      });
    }

    const warehouseCodes = [...usedWarehouses].map(
      (id) => warehouseMeta.get(id)!.code,
    );
    return {
      lines,
      warehouses: [...usedWarehouses],
      warehouseCodes,
      totalWarehouses: usedWarehouses.size,
      multiWarehouse: true,
    };
  }

  async commit(
    manager: EntityManager,
    input: {
      orderId: string;
      reservationGroupId: string;
      plan: AllocationPlan;
    },
  ): Promise<StockAllocationRow[]> {
    if (!input.orderId || !input.orderId.trim()) {
      throw new BadRequestException({
        code: 'ALLOCATION_ORDER_ID_REQUIRED',
        message: 'orderId is required to commit stock allocations.',
      });
    }

    const rows: StockAllocationRow[] = [];
    const allocRepo = manager.getRepository(StockAllocationEntity);

    for (const line of input.plan.lines) {
      if (!line.orderItemRef || !line.orderItemRef.trim()) {
        throw new BadRequestException({
          code: 'ALLOCATION_ORDER_ITEM_REF_REQUIRED',
          message: `orderItemRef is required for SKU ${line.skuId} to commit stock allocations.`,
        });
      }
      for (const split of line.splits) {
        const insertResult = await allocRepo
          .createQueryBuilder()
          .insert()
          .into(StockAllocationEntity)
          .values({
            id: randomUUID(),
            orderId: input.orderId,
            orderItemRef: line.orderItemRef,
            skuId: line.skuId,
            warehouseId: split.warehouseId,
            quantity: String(split.quantity),
            reservationGroupId: input.reservationGroupId,
            status: 'ALLOCATED',
          })
          .orUpdate(
            ['quantity', 'reservation_group_id', 'updated_at'],
            ['order_id', 'order_item_ref', 'warehouse_id'],
          )
          .execute();

        const allocation = await allocRepo.findOne({
          where: {
            orderId: input.orderId,
            orderItemRef: line.orderItemRef,
            warehouseId: split.warehouseId,
          },
        });

        if (
          !allocation ||
          typeof allocation.id !== 'string' ||
          typeof allocation.orderId !== 'string' ||
          typeof allocation.orderItemRef !== 'string' ||
          typeof allocation.skuId !== 'string' ||
          typeof allocation.warehouseId !== 'string' ||
          allocation.quantity === undefined ||
          typeof allocation.status !== 'string'
        ) {
          throw new ConflictException({
            code: 'STOCK_ALLOCATION_PERSIST_FAILED',
            message: 'Failed to persist stock allocation row.',
          });
        }

        rows.push({
          id: allocation.id,
          order_id: allocation.orderId,
          order_item_ref: allocation.orderItemRef,
          sku_id: allocation.skuId,
          warehouse_id: allocation.warehouseId,
          quantity: String(allocation.quantity),
          reservation_group_id: allocation.reservationGroupId,
          status: allocation.status,
          created_at: allocation.createdAt,
          updated_at: allocation.updatedAt,
        });
      }
    }
    return rows;
  }
}
