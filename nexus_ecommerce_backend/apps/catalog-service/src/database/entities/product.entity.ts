import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import type { Relation } from 'typeorm';
import { CategoryEntity } from './category.entity.js';
import { ProductSkuEntity } from './product-sku.entity.js';
import { ProductImageEntity } from './product-image.entity.js';
import { ProductStatusAuditEntity } from './product-status-audit.entity.js';
import { ProductActiveReferenceEntity } from './product-active-reference.entity.js';

export type ProductStatus = 'DRAFT' | 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';

@Entity({ schema: 'catalog', name: 'products' })
@Check(`status IN ('DRAFT','ACTIVE','INACTIVE','ARCHIVED')`)
@Index('idx_products_category', ['categoryId'], { where: 'is_deleted = FALSE' })
@Index('idx_products_status', ['status'], { where: 'is_deleted = FALSE' })
@Index('idx_products_brand', ['brand'], {
  where: 'is_deleted = FALSE AND brand IS NOT NULL',
})
@Index('idx_products_created_at', ['createdAt'], {
  where: 'is_deleted = FALSE',
})
@Index('idx_products_seller', ['sellerId'], {
  where: 'is_deleted = FALSE AND seller_id IS NOT NULL',
})
export class ProductEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar', length: 400 })
  name!: string;

  @Column({ type: 'varchar', length: 440 })
  @Index('idx_products_slug_active', {
    unique: true,
    where: 'is_deleted = FALSE',
  })
  slug!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ name: 'description_html', type: 'text', nullable: true })
  descriptionHtml!: string | null;

  @Column({ name: 'category_id', type: 'uuid', nullable: true })
  categoryId!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  brand!: string | null;

  @Column({ type: 'varchar', length: 20, default: 'DRAFT' })
  status!: ProductStatus;

  @Column({ name: 'seller_id', type: 'uuid', nullable: true })
  sellerId!: string | null;

  @Column({ name: 'is_deleted', type: 'boolean', default: false })
  isDeleted!: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;

  @ManyToOne(() => CategoryEntity, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'category_id' })
  category!: Relation<CategoryEntity> | null;

  @OneToMany(() => ProductSkuEntity, (sku) => sku.product)
  skus!: Relation<ProductSkuEntity>[];

  @OneToMany(() => ProductImageEntity, (img) => img.product)
  images!: Relation<ProductImageEntity>[];

  @OneToMany(() => ProductStatusAuditEntity, (audit) => audit.product)
  statusAudits!: Relation<ProductStatusAuditEntity>[];

  @OneToMany(() => ProductActiveReferenceEntity, (ref) => ref.product)
  activeReferences!: Relation<ProductActiveReferenceEntity>[];
}
