import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * NEX-CAT-05 — query contract for GET /search/products.
 *
 * All filters use allow-lists (`@IsIn` / UUID / bounded integers). The public
 * endpoint only returns ACTIVE products; any non-ACTIVE `status` value is
 * rejected by the service (see SEARCH_STATUS_NOT_PUBLIC) so clients are not
 * silently ignored.
 */
export class SearchProductsQueryDto {
  @ApiPropertyOptional({
    maxLength: 200,
    description: 'Case-insensitive match against product_name and brand.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  q?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Filter by category UUID.',
  })
  @IsOptional()
  @IsUUID('4')
  category?: string;

  @ApiPropertyOptional({
    minimum: 0,
    description: 'Inclusive lower price bound in whole VND.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  minPrice?: number;

  @ApiPropertyOptional({
    minimum: 0,
    description: 'Inclusive upper price bound in whole VND.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Type(() => Number)
  maxPrice?: number;

  @ApiPropertyOptional({
    enum: ['ACTIVE', 'INACTIVE', 'ARCHIVED', 'DRAFT'],
    description:
      'Public endpoint only honours ACTIVE. Passing any other value returns 400 SEARCH_STATUS_NOT_PUBLIC.',
  })
  @IsOptional()
  @IsIn(['ACTIVE', 'INACTIVE', 'ARCHIVED', 'DRAFT'])
  status?: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED' | 'DRAFT';

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Filter by seller UUID.',
  })
  @IsOptional()
  @IsUUID('4')
  sellerId?: string;

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  brand?: string;

  @ApiPropertyOptional({
    enum: ['relevance', 'popularity', 'price', 'name', 'createdAt'],
    description:
      'Sort field allow-list. Unknown values are rejected by DTO validation; the service also falls back to a hard-coded column for defence in depth.',
  })
  @IsOptional()
  @IsIn(['relevance', 'popularity', 'price', 'name', 'createdAt'])
  sortBy?: 'relevance' | 'popularity' | 'price' | 'name' | 'createdAt';

  @ApiPropertyOptional({ enum: ['ASC', 'DESC'] })
  @IsOptional()
  @IsIn(['ASC', 'DESC'])
  sortOrder?: 'ASC' | 'DESC';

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
