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
import type { Relation } from 'typeorm';
import { ProductEntity } from './product.entity.js';

@Entity({ schema: 'catalog', name: 'product_active_references' })
@Unique('product_active_references_unique', [
  'productId',
  'referenceType',
  'referenceId',
])
@Check(`reference_type IN ('ORDER','AUCTION')`)
@Index('idx_product_active_references_active', ['productId'], {
  where: 'is_active = TRUE',
})
export class ProductActiveReferenceEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'product_id', type: 'uuid' })
  productId!: string;

  @ManyToOne(() => ProductEntity, (p) => p.activeReferences, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'product_id' })
  product!: Relation<ProductEntity>;

  @Column({ name: 'reference_type', type: 'varchar', length: 20 })
  referenceType!: 'ORDER' | 'AUCTION';

  @Column({ name: 'reference_id', type: 'varchar', length: 120 })
  referenceId!: string;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ type: 'varchar', length: 200, nullable: true })
  reason!: string | null;

  @Column({
    name: 'source_event_id',
    type: 'varchar',
    length: 160,
    nullable: true,
  })
  sourceEventId!: string | null;

  @Column({ name: 'released_at', type: 'timestamptz', nullable: true })
  releasedAt!: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
