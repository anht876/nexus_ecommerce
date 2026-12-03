import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
  VersionColumn,
} from 'typeorm';
import type { BidEntity } from './bid.entity.js';

export type AuctionStatus =
  'DRAFT' | 'SCHEDULED' | 'ACTIVE' | 'ENDED' | 'CANCELLED' | 'SETTLED';

export type AuctionVisibility = 'PUBLIC' | 'RESTRICTED';

export type AuctionSettlementStatus =
  'FAILED' | 'AWAITING_ORDER' | 'AWAITING_PAYMENT' | 'PAID' | 'PAYMENT_TIMEOUT';

@Entity({ name: 'auctions' })
@Index('idx_auctions_scheduler_start', ['status', 'startAt'])
@Index('idx_auctions_scheduler_end', ['status', 'endAt'])
export class AuctionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 32, unique: true, name: 'auction_code' })
  auctionCode!: string;

  @Column({ type: 'uuid', name: 'product_id' })
  productId!: string;

  @Column({ type: 'uuid', nullable: true, name: 'sku_id' })
  skuId!: string | null;

  @Column({ type: 'uuid', name: 'seller_id' })
  sellerId!: string;

  @Column({
    type: 'decimal',
    precision: 14,
    scale: 2,
    name: 'starting_price',
  })
  startingPrice!: string;

  @Column({
    type: 'decimal',
    precision: 14,
    scale: 2,
    name: 'bid_increment',
  })
  bidIncrement!: string;

  @Column({ type: 'timestamptz', name: 'start_at' })
  startAt!: Date;

  @Column({ type: 'timestamptz', name: 'end_at' })
  endAt!: Date;

  @Column({
    type: 'varchar',
    length: 30,
    default: 'DRAFT',
  })
  status!: AuctionStatus;
  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: true,
    name: 'deposit_rate',
  })
  depositRate!: string | null;

  @Column({ type: 'bigint', nullable: true, name: 'deposit_amount' })
  depositAmount!: string | null;

  @Column({
    type: 'varchar',
    length: 30,
    default: 'PUBLIC',
  })
  visibility!: AuctionVisibility;

  @Column({
    type: 'decimal',
    precision: 14,
    scale: 2,
    nullable: true,
    name: 'current_highest_bid',
  })
  currentHighestBid!: string | null;

  @Column({ type: 'uuid', nullable: true, name: 'highest_bidder_id' })
  highestBidderId!: string | null;

  @VersionColumn({ default: 1 })
  version!: number;

  @Column({ type: 'int', default: 0, name: 'extension_count' })
  extensionCount!: number;

  @Column({ type: 'uuid', nullable: true, name: 'winner_id' })
  winnerId!: string | null;

  @Column({
    type: 'decimal',
    precision: 14,
    scale: 2,
    nullable: true,
    name: 'final_price',
  })
  finalPrice!: string | null;

  @Column({ type: 'timestamptz', nullable: true, name: 'settled_at' })
  settledAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz', name: 'updated_at' })
  updatedAt!: Date;

  @OneToMany('BidEntity', 'auction')
  bids?: BidEntity[];
}
