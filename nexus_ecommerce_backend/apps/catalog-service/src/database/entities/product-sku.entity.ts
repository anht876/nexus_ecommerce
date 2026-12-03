import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { ProductEntity } from './product.entity.js';

@Entity({ schema: 'catalog', name: 'product_skus' })
@Check(`price >= 0`)
@Check(`compare_at_price IS NULL OR compare_at_price >= 0`)
@Check(`weight_grams IS NULL OR weight_grams >= 0`)
@Check(`length_mm IS NULL OR length_mm >= 0`)
@Check(`width_mm IS NULL OR width_mm >= 0`)
@Check(`height_mm IS NULL OR height_mm >= 0`)
@Check(`sku_code = btrim(sku_code) AND length(sku_code) > 0`)
@Index('idx_product_skus_product', ['productId'], {
  where: 'is_deleted = FALSE',
})
export class ProductSkuEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'product_id', type: 'uuid' })
  productId!: string;

  @ManyToOne(() => ProductEntity, (p) => p.skus, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'product_id' })
  product!: Relation<ProductEntity>;

  @Column({ name: 'sku_code', type: 'varchar', length: 120 })
  @Index('idx_product_skus_code_active', {
    unique: true,
    where: 'is_deleted = FALSE',
  })
  skuCode!: string;

  @Column({ type: 'jsonb', default: '{}' })
  attributes!: Record<string, unknown>;

  /** Price in VND. NUMERIC(15,2) stored as string to avoid float precision loss. */
  @Column({ type: 'numeric', precision: 15, scale: 2 })
  price!: string;

  @Column({
    name: 'compare_at_price',
    type: 'numeric',
    precision: 15,
    scale: 2,
    nullable: true,
  })
  compareAtPrice!: string | null;

  @Column({ type: 'varchar', length: 50, nullable: true })
  barcode!: string | null;

  @Column({
    name: 'weight_grams',
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  weightGrams!: string | null;

  @Column({
    name: 'length_mm',
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  lengthMm!: string | null;

  @Column({
    name: 'width_mm',
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  widthMm!: string | null;

  @Column({
    name: 'height_mm',
    type: 'numeric',
    precision: 10,
    scale: 2,
    nullable: true,
  })
  heightMm!: string | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
