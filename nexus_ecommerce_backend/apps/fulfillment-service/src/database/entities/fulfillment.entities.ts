import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ schema: 'fulfillment', name: 'warehouses' })
@Index('idx_warehouses_code', ['code'], { unique: true })
@Index('idx_warehouses_default', ['isDefault'], { where: 'is_default = TRUE' })
export class WarehouseEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 64, unique: true })
  code!: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  name!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'ACTIVE' })
  status!: string;

  @Column({ name: 'is_default', type: 'boolean', default: false })
  isDefault!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity({ schema: 'fulfillment', name: 'inventory_balances' })
@Unique('idx_inventory_balances_sku_warehouse', ['skuId', 'warehouseId'])
@Check('total_qty = available_qty + reserved_qty + unavailable_qty')
@Check(
  'total_qty >= 0 AND available_qty >= 0 AND reserved_qty >= 0 AND unavailable_qty >= 0',
)
export class InventoryBalanceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'sku_id', type: 'varchar', length: 120 })
  skuId!: string;

  @Column({ name: 'warehouse_id', type: 'uuid' })
  warehouseId!: string;

  @ManyToOne(() => WarehouseEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'warehouse_id' })
  warehouse!: WarehouseEntity;

  @Column({ name: 'total_qty', type: 'bigint', default: '0' })
  totalQty!: string;

  @Column({ name: 'available_qty', type: 'bigint', default: '0' })
  availableQty!: string;

  @Column({ name: 'reserved_qty', type: 'bigint', default: '0' })
  reservedQty!: string;

  @Column({ name: 'unavailable_qty', type: 'bigint', default: '0' })
  unavailableQty!: string;

  @Column({ type: 'bigint', default: '0' })
  version!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

export type MovementType =
  | 'INTAKE'
  | 'RESERVE'
  | 'RELEASE'
  | 'COMMIT'
  | 'PICK'
  | 'SHIP'
  | 'ADJUSTMENT'
  | 'RETURN'
  | 'DAMAGE'
  | 'REPAIR'
  | 'WRITE_OFF';

@Entity({ schema: 'fulfillment', name: 'inventory_movements' })
@Index('idx_inventory_movements_sku', ['skuId'])
@Index('idx_inventory_movements_warehouse', ['warehouseId'])
@Index('idx_inventory_movements_created_at', ['createdAt'])
export class InventoryMovementEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'sku_id', type: 'varchar', length: 120 })
  skuId!: string;

  @Column({ name: 'warehouse_id', type: 'uuid' })
  warehouseId!: string;

  @ManyToOne(() => WarehouseEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'warehouse_id' })
  warehouse!: WarehouseEntity;

  @Column({ name: 'movement_type', type: 'varchar', length: 32 })
  movementType!: MovementType;

  @Column({ type: 'bigint' })
  quantity!: string;

  @Column({ name: 'before_qty', type: 'jsonb' })
  beforeQty!: Record<string, unknown>;

  @Column({ name: 'after_qty', type: 'jsonb' })
  afterQty!: Record<string, unknown>;

  @Column({
    name: 'reference_type',
    type: 'varchar',
    length: 64,
    default: 'MANUAL',
  })
  referenceType!: string;

  @Column({
    name: 'reference_id',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  referenceId!: string | null;

  @Column({
    name: 'reservation_group_id',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  reservationGroupId!: string | null;

  @Column({ type: 'text', nullable: true })
  reason!: string | null;

  @Column({ name: 'created_by', type: 'varchar', length: 120, nullable: true })
  createdBy!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}

export type ReservationStatus =
  'RESERVED' | 'RELEASED' | 'COMMITTED' | 'EXPIRED';

@Entity({ schema: 'fulfillment', name: 'inventory_reservations' })
@Index('idx_inventory_reservations_group', ['reservationGroupId'])
@Index('idx_inventory_reservations_status', ['status'])
export class InventoryReservationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'reservation_group_id', type: 'uuid' })
  reservationGroupId!: string;

  @Column({ name: 'reference_type', type: 'varchar', length: 32 })
  referenceType!: string;

  @Column({ name: 'reference_id', type: 'varchar', length: 120 })
  referenceId!: string;

  @Column({ name: 'sku_id', type: 'varchar', length: 120 })
  skuId!: string;

  @Column({ name: 'warehouse_id', type: 'uuid' })
  warehouseId!: string;

  @ManyToOne(() => WarehouseEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'warehouse_id' })
  warehouse!: WarehouseEntity;

  @Column({ type: 'bigint' })
  quantity!: string;

  @Column({ type: 'varchar', length: 32, default: 'RESERVED' })
  status!: ReservationStatus;

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @Column({ name: 'idempotency_key', type: 'varchar', length: 120 })
  idempotencyKey!: string;

  @Column({ name: 'released_at', type: 'timestamptz', nullable: true })
  releasedAt!: Date | null;

  @Column({ name: 'committed_at', type: 'timestamptz', nullable: true })
  committedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity({ schema: 'fulfillment', name: 'stock_allocations' })
@Unique('idx_stock_allocations_order_line_warehouse', [
  'orderId',
  'orderItemRef',
  'warehouseId',
])
@Index('idx_stock_allocations_order', ['orderId'])
@Index('idx_stock_allocations_reservation', ['reservationGroupId'])
export class StockAllocationEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'varchar', length: 120 })
  orderId!: string;

  @Column({ name: 'order_item_ref', type: 'varchar', length: 120 })
  orderItemRef!: string;

  @Column({ name: 'sku_id', type: 'varchar', length: 120 })
  skuId!: string;

  @Column({ name: 'warehouse_id', type: 'uuid' })
  warehouseId!: string;

  @ManyToOne(() => WarehouseEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'warehouse_id' })
  warehouse!: WarehouseEntity;

  @Column({ type: 'bigint' })
  quantity!: string;

  @Column({
    name: 'reservation_group_id',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  reservationGroupId!: string | null;

  @Column({ type: 'varchar', length: 32, default: 'ALLOCATED' })
  status!: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity({ schema: 'fulfillment', name: 'processed_messages' })
@Unique('processed_messages_message_consumer_unique', [
  'messageId',
  'consumerName',
])
export class ProcessedMessageEntity {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ name: 'message_id', type: 'uuid' })
  messageId!: string;

  @Column({ name: 'consumer_name', type: 'varchar', length: 128 })
  consumerName!: string;

  @CreateDateColumn({ name: 'processed_at', type: 'timestamptz' })
  processedAt!: Date;
}

@Entity({ schema: 'fulfillment', name: 'outbox_events' })
@Index('outbox_events_unpublished_idx', ['occurredAt'], {
  where: 'published_at IS NULL',
})
export class OutboxEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'event_id', type: 'varchar', length: 100, unique: true })
  eventId!: string;

  @Column({ name: 'aggregate_type', type: 'varchar', length: 80 })
  aggregateType!: string;

  @Column({ name: 'aggregate_id', type: 'varchar', length: 120 })
  aggregateId!: string;

  @Column({ name: 'event_type', type: 'varchar', length: 120 })
  eventType!: string;

  @Column({ type: 'jsonb' })
  payload!: Record<string, unknown>;

  @CreateDateColumn({ name: 'occurred_at', type: 'timestamptz' })
  occurredAt!: Date;

  @Column({ name: 'published_at', type: 'timestamptz', nullable: true })
  publishedAt!: Date | null;

  @Column({ type: 'integer', default: 0 })
  attempts!: number;

  @Column({ name: 'last_error', type: 'text', nullable: true })
  lastError!: string | null;
}

export const FULFILLMENT_ENTITIES = [
  WarehouseEntity,
  InventoryBalanceEntity,
  InventoryMovementEntity,
  InventoryReservationEntity,
  StockAllocationEntity,
  ProcessedMessageEntity,
  OutboxEventEntity,
] as const;
