import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';

/**
 * NEX-CAT-05 — query contract for GET /discovery/products.
 *
 * Discovery is intentionally simple: no free-text filter, no price range. It
 * uses the `product_catalog_projection` read model only (popularity_score,
 * auction_ends_at, projected_at) and never touches Auction or Commerce DBs.
 */
export class DiscoveryProductsQueryDto {
  @ApiPropertyOptional({
    enum: ['POPULAR', 'TRENDING', 'AUCTION_ENDING_SOON'],
    default: 'POPULAR',
    description:
      'POPULAR: order by popularity_score DESC. TRENDING: currently equivalent to POPULAR. ' +
      'AUCTION_ENDING_SOON: only items with a future auction_ends_at, ordered by soonest end.',
  })
  @IsOptional()
  @IsIn(['POPULAR', 'TRENDING', 'AUCTION_ENDING_SOON'])
  mode?: 'POPULAR' | 'TRENDING' | 'AUCTION_ENDING_SOON';

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  category?: string;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Type(() => Number)
  page?: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  @Type(() => Number)
  limit?: number = 20;
}
