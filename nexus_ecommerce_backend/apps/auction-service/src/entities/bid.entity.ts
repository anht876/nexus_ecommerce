import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { AuctionEntity } from './auction.entity.js';

@Entity({ name: 'bids' })
@Index('idx_bids_auction_amount', ['auctionId', 'amount', 'placedAt'])
@Index(
  'uq_bids_auction_bidder_idempotency',
  ['auctionId', 'bidderId', 'idempotencyKey'],
  {
    unique: true,
  },
)
export class BidEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', name: 'auction_id' })
  auctionId!: string;

  @Column({ type: 'uuid', name: 'bidder_id' })
  bidderId!: string;

  @Column({
    type: 'decimal',
    precision: 14,
    scale: 2,
    name: 'amount',
  })
  amount!: string;

  @CreateDateColumn({ type: 'timestamptz', name: 'placed_at' })
  placedAt!: Date;

  @Column({
    type: 'varchar',
    length: 120,
    name: 'idempotency_key',
  })
  idempotencyKey!: string;

  @ManyToOne('AuctionEntity', 'bids', { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'auction_id' })
  auction?: AuctionEntity;
}
