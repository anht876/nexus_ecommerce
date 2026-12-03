import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AdjustInventoryDto } from './dto/adjust-inventory.dto.js';
import { ListBalancesQueryDto } from './dto/list-balances-query.dto.js';
import { ListMovementsQueryDto } from './dto/list-movements-query.dto.js';
import {
  ADJUSTMENT_OPERATIONS,
  type AdjustmentOperation,
  type ComputedDeltas,
  type InventoryBalanceRow,
  type MovementRow,
} from './inventory.types.js';
import {
  InventoryBalanceEntity,
  InventoryMovementEntity,
  WarehouseEntity,
} from '../database/entities/fulfillment.entities.js';

interface ActorContext {
  userId: string;
  permissions: string[];
}

@Injectable()
export class InventoryService {
  private readonly logger = new Logger(InventoryService.name);

  constructor(private readonly db: DataSource) {}

  async listWarehouses(search?: string) {
    const query = this.db
      .getRepository(WarehouseEntity)
      .createQueryBuilder('w')
      .where('w.status = :status', { status: 'ACTIVE' });

    if (search?.trim()) {
      query.andWhere('(w.code ILIKE :search OR w.name ILIKE :search)', {
        search: `%${search.trim()}%`,
      });
    }

    const rows = await query
      .select(['w.id', 'w.code', 'w.name', 'w.isDefault'])
      .orderBy('w.isDefault', 'DESC')
      .addOrderBy('w.name', 'ASC')
      .take(100)
      .getMany();

    return rows.map((warehouse) => ({
      warehouseId: warehouse.id,
      code: warehouse.code,
      name: warehouse.name,
      isDefault: warehouse.isDefault,
    }));
  }

  async listBalancesBySkuIds(skuIds: string[]) {
    if (skuIds.length === 0) return [];

    const rows = await this.db
      .getRepository(InventoryBalanceEntity)
      .createQueryBuilder('b')
      .innerJoinAndSelect('b.warehouse', 'w')
      .where('b.skuId IN (:...skuIds)', { skuIds })
      .select([
        'b.skuId',
        'b.warehouseId',
        'b.totalQty',
        'b.availableQty',
        'b.reservedQty',
        'b.unavailableQty',
        'w.id',
        'w.code',
        'w.name',
      ])
      .orderBy('b.skuId', 'ASC')
      .addOrderBy('w.code', 'ASC')
      .getMany();

    return rows.map((balance) => ({
      sku_id: balance.skuId,
      warehouse_id: balance.warehouseId,
      warehouse_code: balance.warehouse.code,
      warehouse_name: balance.warehouse.name,
      total_qty: balance.totalQty,
      available_qty: balance.availableQty,
      reserved_qty: balance.reservedQty,
      unavailable_qty: balance.unavailableQty,
    }));
  }

  async getBalance(
    skuId: string,
    warehouseId: string,
  ): Promise<InventoryBalanceRow> {
    const balance = await this.db
      .getRepository(InventoryBalanceEntity)
      .findOne({
        where: { skuId, warehouseId },
      });
    if (!balance) {
      throw new NotFoundException({
        code: 'INVENTORY_BALANCE_NOT_FOUND',
        message: `No inventory balance exists for SKU ${skuId} at warehouse ${warehouseId}.`,
      });
    }
    return {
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
  }

  async listBalances(query: ListBalancesQueryDto) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const offset = (page - 1) * limit;

    const qb = this.db
      .getRepository(InventoryBalanceEntity)
      .createQueryBuilder('b');

    if (query.skuId) {
      qb.andWhere('b.skuId = :skuId', { skuId: query.skuId });
    }
    if (query.warehouseId) {
      qb.andWhere('b.warehouseId = :warehouseId', {
        warehouseId: query.warehouseId,
      });
    }
    if (query.search?.trim()) {
      qb.andWhere('b.skuId ILIKE :search', {
        search: `%${query.search.trim()}%`,
      });
    }
    if (query.hasReserved === 'true') {
      qb.andWhere('b.reservedQty > 0');
    }

    const [rows, total] = await qb
      .orderBy('b.skuId', 'ASC')
      .addOrderBy('b.warehouseId', 'ASC')
      .skip(offset)
      .take(limit)
      .getManyAndCount();

    const items: InventoryBalanceRow[] = rows.map((b) => ({
      id: b.id,
      sku_id: b.skuId,
      warehouse_id: b.warehouseId,
      total_qty: b.totalQty,
      available_qty: b.availableQty,
      reserved_qty: b.reservedQty,
      unavailable_qty: b.unavailableQty,
      version: b.version,
      created_at: b.createdAt,
      updated_at: b.updatedAt,
    }));

    return {
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async listMovements(query: ListMovementsQueryDto) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(100, Math.max(1, query.limit ?? 20));
    const offset = (page - 1) * limit;

    const qb = this.db
      .getRepository(InventoryMovementEntity)
      .createQueryBuilder('m');

    if (query.skuId) {
      qb.andWhere('m.skuId = :skuId', { skuId: query.skuId });
    }
    if (query.warehouseId) {
      qb.andWhere('m.warehouseId = :warehouseId', {
        warehouseId: query.warehouseId,
      });
    }
    if (query.movementType) {
      qb.andWhere('m.movementType = :movementType', {
        movementType: query.movementType,
      });
    }

    const [rows, total] = await qb
      .orderBy('m.createdAt', 'DESC')
      .addOrderBy('m.id', 'DESC')
      .skip(offset)
      .take(limit)
      .getManyAndCount();

    const items: MovementRow[] = rows.map((m) => ({
      id: m.id,
      sku_id: m.skuId,
      warehouse_id: m.warehouseId,
      movement_type: m.movementType,
      quantity: m.quantity,
      before_qty: m.beforeQty as Record<string, string | number>,
      after_qty: m.afterQty as Record<string, string | number>,
      reference_type: m.referenceType,
      reference_id: m.referenceId,
      reservation_group_id: m.reservationGroupId,
      reason: m.reason,
      created_by: m.createdBy,
      created_at: m.createdAt,
    }));

    return {
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async adjust(dto: AdjustInventoryDto, actor: ActorContext) {
    this.validateAdjustmentInput(dto);

    return this.db.transaction(async (manager) => {
      const balance = await this.lockOrCreateBalance(
        manager,
        dto.skuId,
        dto.warehouseId,
      );

      const deltas = this.computeDeltas(dto.operation, dto.quantity);

      const oldTotal = Number(balance.total_qty);
      const oldAvailable = Number(balance.available_qty);
      const oldReserved = Number(balance.reserved_qty);
      const oldUnavailable = Number(balance.unavailable_qty);

      const newTotal = oldTotal + deltas.deltaTotal;
      const newAvailable = oldAvailable + deltas.deltaAvailable;
      const newReserved = oldReserved + deltas.deltaReserved;
      const newUnavailable = oldUnavailable + deltas.deltaUnavailable;

      if (
        newTotal < 0 ||
        newAvailable < 0 ||
        newReserved < 0 ||
        newUnavailable < 0
      ) {
        throw new ConflictException({
          code: 'INVENTORY_INSUFFICIENT_QUANTITY',
          message:
            `Adjustment would make at least one inventory bucket negative ` +
            `for SKU ${dto.skuId} at warehouse ${dto.warehouseId}.`,
          details: {
            operation: dto.operation,
            requestedQuantity: dto.quantity,
            current: {
              totalQty: oldTotal,
              availableQty: oldAvailable,
              reservedQty: oldReserved,
              unavailableQty: oldUnavailable,
            },
            attempted: {
              totalQty: newTotal,
              availableQty: newAvailable,
              reservedQty: newReserved,
              unavailableQty: newUnavailable,
            },
          },
        });
      }
      if (newTotal !== newAvailable + newReserved + newUnavailable) {
        this.logger.error(
          `Invariant violation for SKU=${dto.skuId} WH=${dto.warehouseId}: ` +
            `total=${newTotal} != available=${newAvailable} + reserved=${newReserved} + unavailable=${newUnavailable}`,
        );
        throw new BadRequestException({
          code: 'INVENTORY_INVARIANT_VIOLATION',
          message:
            'Adjustment would violate total = available + reserved + unavailable. Rejecting write.',
        });
      }

      const updateResult = await manager
        .getRepository(InventoryBalanceEntity)
        .createQueryBuilder()
        .update(InventoryBalanceEntity)
        .set({
          totalQty: String(newTotal),
          availableQty: String(newAvailable),
          reservedQty: String(newReserved),
          unavailableQty: String(newUnavailable),
          version: () => 'version + 1',
          updatedAt: new Date(),
        })
        .where('id = :id AND version = :version', {
          id: balance.id,
          version: balance.version,
        })
        .returning([
          'id',
          'sku_id',
          'warehouse_id',
          'total_qty',
          'available_qty',
          'reserved_qty',
          'unavailable_qty',
          'version',
          'created_at',
          'updated_at',
        ])
        .execute();

      if (!updateResult.affected) {
        throw new ConflictException({
          code: 'INVENTORY_CONCURRENT_UPDATE',
          message:
            'Inventory balance was updated concurrently. Retry the adjustment.',
        });
      }

      const updatedRow = updateResult.raw[0];
      const updatedBalance: InventoryBalanceRow = {
        id: updatedRow.id,
        sku_id: updatedRow.sku_id,
        warehouse_id: updatedRow.warehouse_id,
        total_qty: String(updatedRow.total_qty),
        available_qty: String(updatedRow.available_qty),
        reserved_qty: String(updatedRow.reserved_qty),
        unavailable_qty: String(updatedRow.unavailable_qty),
        version: String(updatedRow.version),
        created_at: updatedRow.created_at,
        updated_at: updatedRow.updated_at,
      };

      const mvRepo = manager.getRepository(InventoryMovementEntity);
      const movement = await mvRepo.save(
        mvRepo.create({
          skuId: dto.skuId,
          warehouseId: dto.warehouseId,
          movementType: deltas.movementType,
          quantity: String(dto.quantity),
          beforeQty: {
            total_qty: oldTotal,
            available_qty: oldAvailable,
            reserved_qty: oldReserved,
            unavailable_qty: oldUnavailable,
          },
          afterQty: {
            total_qty: newTotal,
            available_qty: newAvailable,
            reserved_qty: newReserved,
            unavailable_qty: newUnavailable,
          },
          referenceType: dto.referenceType ?? 'MANUAL',
          referenceId: dto.referenceId ?? null,
          reason: dto.reason.trim(),
          createdBy: actor.userId,
        }),
      );

      const mappedMovement: MovementRow = {
        id: movement.id,
        sku_id: movement.skuId,
        warehouse_id: movement.warehouseId,
        movement_type: movement.movementType,
        quantity: movement.quantity,
        before_qty: movement.beforeQty as Record<string, string | number>,
        after_qty: movement.afterQty as Record<string, string | number>,
        reference_type: movement.referenceType,
        reference_id: movement.referenceId,
        reservation_group_id: movement.reservationGroupId,
        reason: movement.reason,
        created_by: movement.createdBy,
        created_at: movement.createdAt,
      };

      return { balance: updatedBalance, movement: mappedMovement };
    });
  }

  private validateAdjustmentInput(dto: AdjustInventoryDto): void {
    if (!ADJUSTMENT_OPERATIONS.includes(dto.operation)) {
      throw new BadRequestException({
        code: 'INVENTORY_OPERATION_INVALID',
        message: `Unsupported operation: ${dto.operation}.`,
      });
    }
    if (!Number.isInteger(dto.quantity) || dto.quantity < 1) {
      throw new BadRequestException({
        code: 'INVENTORY_QUANTITY_INVALID',
        message: 'quantity must be a positive integer.',
      });
    }
  }

  private computeDeltas(
    operation: AdjustmentOperation,
    quantity: number,
  ): ComputedDeltas {
    switch (operation) {
      case 'INTAKE':
        return {
          movementType: 'INTAKE',
          deltaTotal: quantity,
          deltaAvailable: quantity,
          deltaReserved: 0,
          deltaUnavailable: 0,
        };
      case 'RETURN':
        return {
          movementType: 'RETURN',
          deltaTotal: quantity,
          deltaAvailable: quantity,
          deltaReserved: 0,
          deltaUnavailable: 0,
        };
      case 'DAMAGE':
        return {
          movementType: 'DAMAGE',
          deltaTotal: 0,
          deltaAvailable: -quantity,
          deltaReserved: 0,
          deltaUnavailable: quantity,
        };
      case 'REPAIR':
        return {
          movementType: 'REPAIR',
          deltaTotal: 0,
          deltaAvailable: quantity,
          deltaReserved: 0,
          deltaUnavailable: -quantity,
        };
      case 'WRITE_OFF':
        return {
          movementType: 'WRITE_OFF',
          deltaTotal: -quantity,
          deltaAvailable: -quantity,
          deltaReserved: 0,
          deltaUnavailable: 0,
        };
      default: {
        const exhaustive: never = operation;
        throw new BadRequestException({
          code: 'INVENTORY_OPERATION_INVALID',
          message: `Unsupported operation: ${String(exhaustive)}.`,
        });
      }
    }
  }

  /**
   * Khởi tạo hoặc khóa bi quan row tồn kho thuần TypeORM QueryBuilder
   */
  private async lockOrCreateBalance(
    manager: EntityManager,
    skuId: string,
    warehouseId: string,
  ): Promise<InventoryBalanceRow> {
    const repo = manager.getRepository(InventoryBalanceEntity);

    await repo
      .createQueryBuilder()
      .insert()
      .into(InventoryBalanceEntity)
      .values({
        skuId,
        warehouseId,
        totalQty: '0',
        availableQty: '0',
        reservedQty: '0',
        unavailableQty: '0',
        version: '0',
      })
      .orUpdate(['updated_at'], ['sku_id', 'warehouse_id'])
      .execute();

    const row = await repo
      .createQueryBuilder('b')
      .setLock('pessimistic_write')
      .where('b.skuId = :skuId AND b.warehouseId = :warehouseId', {
        skuId,
        warehouseId,
      })
      .getOne();

    if (!row) {
      throw new ConflictException({
        code: 'INVENTORY_BALANCE_LOCK_FAILED',
        message:
          'Could not lock or create the inventory balance row. Retry the request.',
      });
    }

    return {
      id: row.id,
      sku_id: row.skuId,
      warehouse_id: row.warehouseId,
      total_qty: String(row.totalQty),
      available_qty: String(row.availableQty),
      reserved_qty: String(row.reservedQty),
      unavailable_qty: String(row.unavailableQty),
      version: String(row.version),
      created_at: row.createdAt,
      updated_at: row.updatedAt,
    };
  }
}
