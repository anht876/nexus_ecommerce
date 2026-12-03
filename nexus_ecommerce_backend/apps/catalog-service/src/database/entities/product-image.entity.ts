import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { ProductEntity } from './product.entity.js';

@Entity({ schema: 'catalog', name: 'product_images' })
@Check(`length(btrim(url)) > 0 OR length(btrim(COALESCE(storage_key,''))) > 0`)
@Check(`size_bytes IS NULL OR size_bytes >= 0`)
@Index('idx_product_images_product', ['productId', 'sortOrder'])
@Index('idx_product_images_storage_key', ['storageKey'], {
  where: 'storage_key IS NOT NULL',
})
export class ProductImageEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'product_id', type: 'uuid' })
  productId!: string;

  @ManyToOne(() => ProductEntity, (p) => p.images, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'product_id' })
  product!: Relation<ProductEntity>;

  @Column({ type: 'varchar', length: 1000 })
  url!: string;

  @Column({ name: 'alt_text', type: 'varchar', length: 400, nullable: true })
  altText!: string | null;

  @Column({ name: 'sort_order', type: 'integer', default: 0 })
  sortOrder!: number;

  @Column({ name: 'is_primary', type: 'boolean', default: false })
  @Index('idx_product_images_primary', {
    unique: true,
    where: 'is_primary = TRUE',
  })
  isPrimary!: boolean;

  /** Object-storage key (S3/GCS path). Binary stays in object storage — never here. */
  @Column({ name: 'storage_key', type: 'varchar', length: 500, nullable: true })
  storageKey!: string | null;

  @Column({ name: 'mime_type', type: 'varchar', length: 100, nullable: true })
  mimeType!: string | null;

  @Column({ name: 'size_bytes', type: 'bigint', nullable: true })
  sizeBytes!: string | null;

  @Column({ type: 'varchar', length: 64, nullable: true })
  checksum!: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;
}
