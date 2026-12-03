import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity({ name: 'auction_audit' })
export class AuctionAuditEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({
    type: 'uuid',
    nullable: true,
    name: 'auction_id',
  })
  auctionId!: string | null;

  @Column({
    type: 'uuid',
    nullable: true,
    name: 'actor_id',
  })
  actorId!: string | null;

  @Column({
    type: 'varchar',
    length: 100,
  })
  action!: string;

  @Column({
    type: 'jsonb',
    default: () => "'{}'::jsonb",
  })
  details!: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamptz', name: 'created_at' })
  createdAt!: Date;
}
