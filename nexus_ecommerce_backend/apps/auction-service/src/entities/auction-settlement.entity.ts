import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import type { AuctionSettlementStatus } from './auction.entity.js';

@Entity({ name: 'auction_settlements' })
@Unique('uq_auction_settlements_auction', ['auctionId'])
@Index('idx_auction_settlements_timeout', ['paymentDeadline', 'id'], {
  where: "status IN ('AWAITING_ORDER', 'AWAITING_PAYMENT')",
})
export class AuctionSettlementEntity {
  @PrimaryColumn('uuid')
  id!: string;

  @Column({ name: 'auction_id', type: 'uuid' })
  auctionId!: string;

  @Column({ name: 'winner_id', type: 'uuid', nullable: true })
  winnerId!: string | null;

  @Column({
    name: 'final_price',
    type: 'decimal',
    precision: 14,
    scale: 2,
    nullable: true,
  })
  finalPrice!: string | null;

  @Column({ name: 'payment_deadline', type: 'timestamptz', nullable: true })
  paymentDeadline!: Date | null;

  @Column({ type: 'varchar', length: 24 })
  status!: AuctionSettlementStatus;

  @Column({ name: 'order_id', type: 'varchar', length: 120, nullable: true })
  orderId!: string | null;

  @Column({ name: 'paid_at', type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @Column({ name: 'timeout_emitted_at', type: 'timestamptz', nullable: true })
  timeoutEmittedAt!: Date | null;

  @Column({ name: 'settled_at', type: 'timestamptz' })
  settledAt!: Date;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;
}
