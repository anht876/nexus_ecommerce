import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { CreateReservationDto } from './dto/create-reservation.dto.js';
import {
  AllocationPlan,
  StockAllocationRow,
  WarehouseAllocationService,
} from '../warehouse-allocation/warehouse-allocation.service.js';
import {
  InventoryBalanceEntity,
  InventoryMovementEntity,
  InventoryReservationEntity,
  StockAllocationEntity,
} from '../../database/entities/fulfillment.entities.js';

type ReferenceType = 'CHECKOUT' | 'AUCTION' | 'ORDER' | 'MANUAL';
type ReservationStatus = 'RESERVED' | 'RELEASED' | 'COMMITTED' | 'EXPIRED';

interface ReservationRow {
  id: string;
  reservation_group_id: string;
  reference_type: ReferenceType;
  reference_id: string;
  sku_id: string;
  warehouse_id: string;
  quantity: string;
  status: ReservationStatus;
  expires_at: Date | string;
  idempotency_key: string;
  released_at: Date | string | null;
  committed_at: Date | string | null;
}

interface BalanceRow {
  id: string;
  sku_id: string;
  warehouse_id: string;
  total_qty: string;
  available_qty: string;
  reserved_qty: string;
  unavailable_qty: string;
  version: string;
}

export interface ReserveAllocationSummary {
  id: string;
  orderId: string;
  orderItemRef: string;
  skuId: string;
  warehouseId: string;
  quantity: string;
  status: string;
}

export interface ReserveResult {
  reservationId: string;
  expiresAt: string;
  status: 'RESERVED';
  allocations?: ReserveAllocationSummary[];
}

export interface ReleaseResult {
  released: true;
}

export interface CommitResult {
  reservationId: string;
  status: 'COMMITTED';
  committedAt: string;
}

@Injectable()
export class ReservationsService {
  private readonly logger = new Logger(ReservationsService.name);

  constructor(
    private readonly db: DataSource,
    private readonly allocation: WarehouseAllocationService,
  ) {}

  // ── Reserve ─────────────────────────────────────────────────────────────
  async reserve(
    input: CreateReservationDto,
    callingService: string,
  ): Promise<ReserveResult> {
    this.validateInput(input);

    if (input.orderId !== undefined) {
      const missing = input.items.filter(
        (item) => !item.orderItemRef || !item.orderItemRef.trim(),
      );
      if (missing.length > 0) {
        throw new BadRequestException({
          code: 'ALLOCATION_ORDER_ITEM_REF_REQUIRED',
          message:
            'When orderId is provided, every item must include orderItemRef for stock allocation.',
          details: { missingSkuIds: missing.map((item) => item.skuId) },
        });
      }
    }

    const referenceType = this.deriveReferenceType(input, callingService);
    const referenceId =
      input.checkoutSessionId ??
      input.orderId ??
      input.referenceId ??
      input.reservationId;

    return this.db.transaction(async (manager) => {
      await this.acquireAdvisoryLock(
        manager,
        `fulfillment:reservation:${input.reservationId}`,
      );

      const existing = await this.findByGroup(manager, input.reservationId);
      if (existing.length > 0) {
        return this.handleIdempotentReserve(manager, existing, input);
      }

      const plan = await this.allocation.plan(
        {
          items: input.items.map((item) => ({
            skuId: item.skuId,
            quantity: item.quantity,
            orderItemRef: item.orderItemRef,
          })),
        },
        manager,
      );

      let groupExpiresAt: Date | null = null;
      const resRepo = manager.getRepository(InventoryReservationEntity);
      const mvRepo = manager.getRepository(InventoryMovementEntity);

      for (const line of plan.lines) {
        for (const split of line.splits) {
          const balance = await this.lockBalance(
            manager,
            line.skuId,
            split.warehouseId,
          );
          const oldTotal = Number(balance.total_qty);
          const oldAvailable = Number(balance.available_qty);
          const oldReserved = Number(balance.reserved_qty);
          const oldUnavailable = Number(balance.unavailable_qty);

          if (oldAvailable < split.quantity) {
            throw new ConflictException({
              code: 'INVENTORY_INSUFFICIENT',
              message: `Not enough available stock for SKU ${line.skuId} at warehouse ${split.warehouseCode}.`,
              details: {
                skuId: line.skuId,
                warehouseId: split.warehouseId,
                warehouseCode: split.warehouseCode,
                requested: split.quantity,
                available: oldAvailable,
              },
            });
          }

          const newAvailable = oldAvailable - split.quantity;
          const newReserved = oldReserved + split.quantity;

          if (oldTotal !== newAvailable + newReserved + oldUnavailable) {
            this.logger.error(
              `Invariant violation while reserving ${line.skuId}@${split.warehouseId}: ` +
                `total=${oldTotal} available=${newAvailable} reserved=${newReserved} unavailable=${oldUnavailable}`,
            );
            throw new ConflictException({
              code: 'INVENTORY_INVARIANT_VIOLATION',
              message: 'Reservation would violate the inventory invariant.',
            });
          }

          await this.updateBalance(manager, balance.id, balance.version, {
            available: newAvailable,
            reserved: newReserved,
          });

          const expiresAt = new Date(Date.now() + input.ttlMinutes * 60_000);
          if (!groupExpiresAt) groupExpiresAt = expiresAt;

          await resRepo.save(
            resRepo.create({
              reservationGroupId: input.reservationId,
              referenceType,
              referenceId,
              skuId: line.skuId,
              warehouseId: split.warehouseId,
              quantity: String(split.quantity),
              status: 'RESERVED',
              expiresAt,
              idempotencyKey: input.reservationId,
            }),
          );

          await mvRepo.save(
            mvRepo.create({
              skuId: line.skuId,
              warehouseId: split.warehouseId,
              movementType: 'RESERVE',
              quantity: String(split.quantity),
              beforeQty: {
                total_qty: oldTotal,
                available_qty: oldAvailable,
                reserved_qty: oldReserved,
                unavailable_qty: oldUnavailable,
              },
              afterQty: {
                total_qty: oldTotal,
                available_qty: newAvailable,
                reserved_qty: newReserved,
                unavailable_qty: oldUnavailable,
              },
              referenceType,
              referenceId,
              reservationGroupId: input.reservationId,
              reason: `Reserved by ${callingService} for ${referenceType} ${referenceId} at warehouse ${split.warehouseCode}`,
            }),
          );
        }
      }

      let allocations: StockAllocationRow[] | undefined;
      if (input.orderId) {
        allocations = await this.allocation.commit(manager, {
          orderId: input.orderId,
          reservationGroupId: input.reservationId,
          plan,
        });
      }

      return {
        reservationId: input.reservationId,
        expiresAt: (groupExpiresAt ?? new Date()).toISOString(),
        status: 'RESERVED' as const,
        ...(allocations && allocations.length > 0
          ? {
              allocations: allocations.map((row) =>
                this.toAllocationSummary(row),
              ),
            }
          : {}),
      };
    });
  }

  // ── Release ─────────────────────────────────────────────────────────────
  async release(
    reservationId: string,
    _idempotencyKey?: string,
  ): Promise<ReleaseResult> {
    return this.db.transaction(async (manager) => {
      await this.acquireAdvisoryLock(
        manager,
        `fulfillment:reservation:${reservationId}`,
      );

      const rows = await this.findByGroup(manager, reservationId, true);
      if (rows.length === 0) {
        throw new NotFoundException({
          code: 'RESERVATION_NOT_FOUND',
          message: 'Reservation was not found for the supplied reservationId.',
        });
      }

      const committed = rows.filter((r) => r.status === 'COMMITTED');
      if (committed.length > 0) {
        throw new ConflictException({
          code: 'RESERVATION_ALREADY_COMMITTED',
          message:
            'Reservation has already been committed and cannot be released.',
        });
      }

      const active = rows.filter((r) => r.status === 'RESERVED');
      if (active.length === 0) {
        return { released: true };
      }

      const resRepo = manager.getRepository(InventoryReservationEntity);
      const mvRepo = manager.getRepository(InventoryMovementEntity);

      for (const row of active) {
        const balance = await this.lockBalance(
          manager,
          row.sku_id,
          row.warehouse_id,
        );
        const oldAvailable = Number(balance.available_qty);
        const oldReserved = Number(balance.reserved_qty);
        const oldTotal = Number(balance.total_qty);
        const oldUnavailable = Number(balance.unavailable_qty);
        const qty = Number(row.quantity);

        if (oldReserved < qty) {
          this.logger.error(
            `Reservation ${row.id} cannot be released: reserved=${oldReserved} < quantity=${qty}`,
          );
          throw new ConflictException({
            code: 'INVENTORY_STATE_INCONSISTENT',
            message:
              'Reserved quantity is inconsistent; reconciliation required.',
          });
        }

        const newAvailable = oldAvailable + qty;
        const newReserved = oldReserved - qty;

        await this.updateBalance(manager, balance.id, balance.version, {
          available: newAvailable,
          reserved: newReserved,
        });

        await resRepo.update(
          { id: row.id, status: 'RESERVED' },
          { status: 'RELEASED', releasedAt: new Date(), updatedAt: new Date() },
        );

        await mvRepo.save(
          mvRepo.create({
            skuId: row.sku_id,
            warehouseId: row.warehouse_id,
            movementType: 'RELEASE',
            quantity: String(qty),
            beforeQty: {
              total_qty: oldTotal,
              available_qty: oldAvailable,
              reserved_qty: oldReserved,
              unavailable_qty: oldUnavailable,
            },
            afterQty: {
              total_qty: oldTotal,
              available_qty: newAvailable,
              reserved_qty: newReserved,
              unavailable_qty: oldUnavailable,
            },
            referenceType: row.reference_type,
            referenceId: row.reference_id,
            reservationGroupId: row.reservation_group_id,
            reason: `Released reservation ${reservationId}`,
          }),
        );
      }

      return { released: true };
    });
  }

  async commit(reservationId: string): Promise<CommitResult> {
    return this.db.transaction(async (manager) => {
      await this.acquireAdvisoryLock(
        manager,
        `fulfillment:reservation:${reservationId}`,
      );

      const rows = await this.findByGroup(manager, reservationId, true);
      if (rows.length === 0) {
        throw new NotFoundException({
          code: 'RESERVATION_NOT_FOUND',
          message: 'Reservation was not found for the supplied reservationId.',
        });
      }

      const released = rows.filter(
        (r) => r.status === 'RELEASED' || r.status === 'EXPIRED',
      );
      if (released.length > 0) {
        throw new ConflictException({
          code: 'RESERVATION_ALREADY_RELEASED',
          message:
            'Reservation has been released or expired and cannot be committed.',
        });
      }

      const active = rows.filter((r) => r.status === 'RESERVED');
      if (active.length === 0) {
        const committedAt = rows[0].committed_at
          ? new Date(rows[0].committed_at).toISOString()
          : new Date().toISOString();
        return { reservationId, status: 'COMMITTED', committedAt };
      }

      let latestCommit: Date | null = null;
      const resRepo = manager.getRepository(InventoryReservationEntity);
      const mvRepo = manager.getRepository(InventoryMovementEntity);

      for (const row of active) {
        const balance = await this.lockBalance(
          manager,
          row.sku_id,
          row.warehouse_id,
        );
        const oldTotal = Number(balance.total_qty);
        const oldAvailable = Number(balance.available_qty);
        const oldReserved = Number(balance.reserved_qty);
        const oldUnavailable = Number(balance.unavailable_qty);
        const qty = Number(row.quantity);

        if (oldReserved < qty || oldTotal < qty) {
          this.logger.error(
            `Reservation ${row.id} cannot be committed: total=${oldTotal} reserved=${oldReserved} < quantity=${qty}`,
          );
          throw new ConflictException({
            code: 'INVENTORY_STATE_INCONSISTENT',
            message:
              'Reserved/total quantity is inconsistent; reconciliation required.',
          });
        }

        const newTotal = oldTotal - qty;
        const newReserved = oldReserved - qty;

        await this.updateBalance(manager, balance.id, balance.version, {
          total: newTotal,
          reserved: newReserved,
        });

        const committedAt = new Date();
        latestCommit = committedAt;

        await resRepo.update(
          { id: row.id, status: 'RESERVED' },
          { status: 'COMMITTED', committedAt, updatedAt: new Date() },
        );

        await mvRepo.save(
          mvRepo.create({
            skuId: row.sku_id,
            warehouseId: row.warehouse_id,
            movementType: 'COMMIT',
            quantity: String(qty),
            beforeQty: {
              total_qty: oldTotal,
              available_qty: oldAvailable,
              reserved_qty: oldReserved,
              unavailable_qty: oldUnavailable,
            },
            afterQty: {
              total_qty: newTotal,
              available_qty: oldAvailable,
              reserved_qty: newReserved,
              unavailable_qty: oldUnavailable,
            },
            referenceType: row.reference_type,
            referenceId: row.reference_id,
            reservationGroupId: row.reservation_group_id,
            reason: `Committed reservation ${reservationId}`,
          }),
        );
      }

      return {
        reservationId,
        status: 'COMMITTED',
        committedAt: (latestCommit ?? new Date()).toISOString(),
      };
    });
  }

  private async acquireAdvisoryLock(
    manager: EntityManager,
    key: string,
  ): Promise<void> {
    await manager.query(
      'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
      [key],
    );
  }

  private validateInput(input: CreateReservationDto): void {
    if (!input.reservationId) {
      throw new BadRequestException({
        code: 'RESERVATION_ID_REQUIRED',
        message: 'reservationId is required.',
      });
    }
    if (!Array.isArray(input.items) || input.items.length === 0) {
      throw new BadRequestException({
        code: 'RESERVATION_ITEMS_REQUIRED',
        message: 'At least one item is required.',
      });
    }
    const seen = new Set<string>();
    for (const item of input.items) {
      if (seen.has(item.skuId)) {
        throw new BadRequestException({
          code: 'DUPLICATE_SKU_IN_RESERVATION',
          message: `Duplicate skuId ${item.skuId} in the reservation request.`,
          details: { skuId: item.skuId },
        });
      }
      seen.add(item.skuId);
      if (!Number.isInteger(item.quantity) || item.quantity < 1) {
        throw new BadRequestException({
          code: 'INVENTORY_QUANTITY_INVALID',
          message: 'quantity must be a positive integer.',
          details: { skuId: item.skuId, quantity: item.quantity },
        });
      }
    }
  }

  private deriveReferenceType(
    input: CreateReservationDto,
    callingService: string,
  ): ReferenceType {
    if (input.checkoutSessionId) return 'CHECKOUT';
    if (input.orderId) return 'ORDER';
    if (callingService === 'auction') return 'AUCTION';
    return 'ORDER';
  }

  private async findByGroup(
    manager: EntityManager,
    reservationId: string,
    lock = false,
  ): Promise<ReservationRow[]> {
    const qb = manager
      .getRepository(InventoryReservationEntity)
      .createQueryBuilder('r')
      .where('r.reservationGroupId = :reservationId', { reservationId });
    if (lock) {
      qb.setLock('pessimistic_write');
    }
    const rows = await qb.getMany();
    return rows.map((r) => ({
      id: r.id,
      reservation_group_id: r.reservationGroupId,
      reference_type: r.referenceType as ReferenceType,
      reference_id: r.referenceId,
      sku_id: r.skuId,
      warehouse_id: r.warehouseId,
      quantity: r.quantity,
      status: r.status as ReservationStatus,
      expires_at: r.expiresAt,
      idempotency_key: r.idempotencyKey,
      released_at: r.releasedAt,
      committed_at: r.committedAt,
    }));
  }

  private async handleIdempotentReserve(
    manager: EntityManager,
    existing: ReservationRow[],
    input: CreateReservationDto,
  ): Promise<ReserveResult> {
    const notActive = existing.filter((row) => row.status !== 'RESERVED');
    if (notActive.length > 0) {
      throw new ConflictException({
        code: 'RESERVATION_NOT_ACTIVE',
        message: `Reservation is ${notActive[0].status.toLowerCase()} and cannot be re-reserved under the same idempotency key.`,
        details: { status: notActive[0].status },
      });
    }

    const existingSkus = new Set(existing.map((row) => row.sku_id));
    const requestedSkus = new Set(input.items.map((item) => item.skuId));
    const sameSkuSet =
      existingSkus.size === requestedSkus.size &&
      [...existingSkus].every((skuId) => requestedSkus.has(skuId));
    if (!sameSkuSet) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message:
          'The same reservationId was already used with a different SKU set.',
      });
    }

    const existingQtyBySku = new Map<string, number>();
    for (const row of existing) {
      existingQtyBySku.set(
        row.sku_id,
        (existingQtyBySku.get(row.sku_id) ?? 0) + Number(row.quantity),
      );
    }
    const mismatch = input.items.some(
      (item) => existingQtyBySku.get(item.skuId) !== item.quantity,
    );
    if (mismatch) {
      throw new ConflictException({
        code: 'IDEMPOTENCY_KEY_REUSED',
        message:
          'The same reservationId was already used with different quantities.',
      });
    }

    let allocations: StockAllocationRow[] | undefined;
    if (input.orderId) {
      const rows = await manager.getRepository(StockAllocationEntity).find({
        where: {
          reservationGroupId: input.reservationId,
          orderId: input.orderId,
        },
        order: { orderItemRef: 'ASC', warehouseId: 'ASC' },
      });
      if (rows.length > 0) {
        allocations = rows.map((r) => ({
          id: r.id,
          order_id: r.orderId,
          order_item_ref: r.orderItemRef,
          sku_id: r.skuId,
          warehouse_id: r.warehouseId,
          quantity: r.quantity,
          reservation_group_id: r.reservationGroupId,
          status: r.status,
          created_at: r.createdAt,
          updated_at: r.updatedAt,
        }));
      } else {
        allocations = await this.backfillAllocations(manager, existing, input);
      }
    }

    return {
      reservationId: input.reservationId,
      expiresAt: new Date(existing[0].expires_at).toISOString(),
      status: 'RESERVED' as const,
      ...(allocations && allocations.length > 0
        ? {
            allocations: allocations.map((row) =>
              this.toAllocationSummary(row),
            ),
          }
        : {}),
    };
  }

  private async backfillAllocations(
    manager: EntityManager,
    existing: ReservationRow[],
    input: CreateReservationDto,
  ): Promise<StockAllocationRow[]> {
    const plan: AllocationPlan = {
      lines: [],
      warehouses: [],
      warehouseCodes: [],
      totalWarehouses: 0,
      multiWarehouse: false,
    };
    const warehouseIds = new Set<string>();
    for (const item of input.items) {
      if (!item.orderItemRef) {
        throw new BadRequestException({
          code: 'ALLOCATION_ORDER_ITEM_REF_REQUIRED',
          message: `orderItemRef is required for SKU ${item.skuId}.`,
        });
      }
      const reserves = existing.filter((row) => row.sku_id === item.skuId);
      if (reserves.length === 0) {
        throw new ConflictException({
          code: 'ALLOCATION_RESERVATION_MISMATCH',
          message: `No existing reservation for SKU ${item.skuId}.`,
        });
      }
      const total = reserves.reduce(
        (sum, row) => sum + Number(row.quantity),
        0,
      );
      if (total !== item.quantity) {
        throw new ConflictException({
          code: 'ALLOCATION_RESERVATION_MISMATCH',
          message: `Reserved quantity for SKU ${item.skuId} (${total}) does not match requested (${item.quantity}).`,
        });
      }
      plan.lines.push({
        skuId: item.skuId,
        quantity: item.quantity,
        orderItemRef: item.orderItemRef,
        splits: reserves.map((row) => {
          warehouseIds.add(row.warehouse_id);
          return {
            warehouseId: row.warehouse_id,
            warehouseCode: row.warehouse_id,
            quantity: Number(row.quantity),
          };
        }),
      });
    }
    plan.warehouses = [...warehouseIds];
    plan.warehouseCodes = plan.warehouses;
    plan.totalWarehouses = plan.warehouses.length;

    return this.allocation.commit(manager, {
      orderId: input.orderId!,
      reservationGroupId: input.reservationId,
      plan,
    });
  }

  private toAllocationSummary(
    row: StockAllocationRow,
  ): ReserveAllocationSummary {
    return {
      id: row.id,
      orderId: row.order_id,
      orderItemRef: row.order_item_ref,
      skuId: row.sku_id,
      warehouseId: row.warehouse_id,
      quantity: row.quantity,
      status: row.status,
    };
  }

  /**
   * Khởi tạo hoặc khóa bi quan row tồn kho thuần TypeORM
   */
  private async lockBalance(
    manager: EntityManager,
    skuId: string,
    warehouseId: string,
  ): Promise<BalanceRow> {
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
        message: 'Could not lock or create the inventory balance row.',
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
    };
  }

  private async updateBalance(
    manager: EntityManager,
    id: string,
    expectedVersion: string,
    patch: {
      total?: number;
      available?: number;
      reserved?: number;
      unavailable?: number;
    },
  ): Promise<void> {
    const setClause: any = {
      version: () => 'version + 1',
      updatedAt: new Date(),
    };
    if (patch.total !== undefined) setClause.totalQty = String(patch.total);
    if (patch.available !== undefined)
      setClause.availableQty = String(patch.available);
    if (patch.reserved !== undefined)
      setClause.reservedQty = String(patch.reserved);
    if (patch.unavailable !== undefined)
      setClause.unavailableQty = String(patch.unavailable);

    const result = await manager
      .getRepository(InventoryBalanceEntity)
      .createQueryBuilder()
      .update(InventoryBalanceEntity)
      .set(setClause)
      .where('id = :id AND version = :version', {
        id,
        version: expectedVersion,
      })
      .execute();

    if (!result.affected) {
      throw new ConflictException({
        code: 'INVENTORY_CONCURRENT_UPDATE',
        message:
          'Inventory balance was updated concurrently. Retry the request.',
      });
    }
  }
}
