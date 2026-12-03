import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

@Entity({ schema: 'catalog', name: 'product_catalog_projection' })
@Index('idx_projection_search', ['isActive', 'productStatus'])
@Index('idx_projection_category', ['categoryId', 'isActive', 'productStatus'])
export class ProductCatalogProjectionEntity {
  @PrimaryColumn({ name: 'product_id', type: 'uuid' })
  productId!: string;

  @Column({ name: 'product_name', type: 'varchar', length: 400 })
  productName!: string;

  @Column({ name: 'product_slug', type: 'varchar', length: 440 })
  productSlug!: string;

  @Column({ name: 'category_id', type: 'uuid', nullable: true })
  categoryId!: string | null;

  @Column({
    name: 'category_name',
    type: 'varchar',
    length: 200,
    nullable: true,
  })
  categoryName!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  brand!: string | null;

  @Column({ name: 'product_status', type: 'varchar', length: 20 })
  productStatus!: string;

  @Column({ name: 'seller_id', type: 'uuid', nullable: true })
  sellerId!: string | null;

  @Column({ type: 'numeric', precision: 15, scale: 2 })
  price!: string;

  @Column({
    name: 'primary_image_url',
    type: 'varchar',
    length: 1000,
    nullable: true,
  })
  primaryImageUrl!: string | null;

  @Column({ name: 'popularity_score', type: 'integer', default: 0 })
  popularityScore!: number;

  @Column({ name: 'auction_ends_at', type: 'timestamptz', nullable: true })
  auctionEndsAt!: Date | null;

  @Column({ name: 'is_active', type: 'boolean', default: true })
  isActive!: boolean;

  @Column({ name: 'projected_at', type: 'timestamptz' })
  projectedAt!: Date;
}
