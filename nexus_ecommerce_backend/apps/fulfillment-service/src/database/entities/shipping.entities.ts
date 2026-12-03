import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ schema: 'fulfillment', name: 'shipments' })
@Index('idx_shipments_order', ['orderId'])
export class ShipmentEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'order_id', type: 'varchar', length: 120 })
  orderId!: string;

  @Column({ name: 'warehouse_id', type: 'uuid' })
  warehouseId!: string;

  @Column({ type: 'varchar', length: 32 })
  carrier!: string;

  @Column({ name: 'service_type', type: 'varchar', length: 64, nullable: true })
  serviceType!: string | null;

  @Column({ name: 'shipping_fee', type: 'bigint', default: 0 })
  shippingFee!: string;

  @Column({ name: 'currency_code', type: 'char', length: 3, default: 'VND' })
  currencyCode!: string;

  @Column({
    name: 'tracking_number',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  trackingNumber!: string | null;

  @Column({
    name: 'provider_reference',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  providerReference!: string | null;

  @Column({
    name: 'idempotency_key',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  idempotencyKey!: string | null;

  @Column({ type: 'varchar', length: 24, default: 'PENDING' })
  status!: string;

  @Column({
    name: 'address_snapshot',
    type: 'jsonb',
    default: () => "'{}'::jsonb",
  })
  addressSnapshot!: Record<string, unknown>;

  @Column({ name: 'requested_at', type: 'timestamptz' })
  requestedAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}

@Entity({ schema: 'fulfillment', name: 'shipment_events' })
@Index('idx_shipment_events_shipment', ['shipmentId', 'occurredAt'])
export class ShipmentEventEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'shipment_id', type: 'uuid' })
  shipmentId!: string;

  @Column({
    name: 'carrier_event_id',
    type: 'varchar',
    length: 255,
    nullable: true,
  })
  carrierEventId!: string | null;

  @Column({
    name: 'external_status',
    type: 'varchar',
    length: 120,
    nullable: true,
  })
  externalStatus!: string | null;

  @Column({ name: 'internal_status', type: 'varchar', length: 24 })
  internalStatus!: string;

  @Column({ name: 'occurred_at', type: 'timestamptz', nullable: true })
  occurredAt!: Date | null;

  @CreateDateColumn({ name: 'received_at', type: 'timestamptz' })
  receivedAt!: Date;
}

@Entity({ schema: 'fulfillment', name: 'shipping_quotes' })
@Index('idx_shipping_quotes_request_hash', ['requestHash', 'expiresAt'])
export class ShippingQuoteEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'request_hash', type: 'char', length: 64 })
  requestHash!: string;

  @Column({ name: 'options_json', type: 'jsonb', default: () => "'[]'::jsonb" })
  options!: Record<string, unknown>[];

  @Column({ name: 'expires_at', type: 'timestamptz' })
  expiresAt!: Date;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
