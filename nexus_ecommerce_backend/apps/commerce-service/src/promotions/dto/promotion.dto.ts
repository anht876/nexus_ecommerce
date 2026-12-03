import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const PROMOTION_TYPES = ['PERCENT', 'FIXED_VND'] as const;
export const PROMOTION_SCOPES = ['PLATFORM', 'SHOP'] as const;
export const PROMOTION_STATUSES = [
  'DRAFT',
  'ACTIVE',
  'PAUSED',
  'EXPIRED',
] as const;

export class CreatePromotionDto {
  @ApiProperty({ example: 'NEXUS10', maxLength: 64 })
  @IsString()
  @Matches(/^\s*[A-Za-z0-9_-]+\s*$/)
  @MaxLength(64)
  code!: string;

  @ApiPropertyOptional({ example: '10% off selected eligible items' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiProperty({ enum: PROMOTION_TYPES })
  @IsIn(PROMOTION_TYPES)
  discountType!: (typeof PROMOTION_TYPES)[number];

  @ApiProperty({
    example: 1000,
    description: 'PERCENT uses basis points; FIXED_VND uses whole VND.',
  })
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  discountValue!: number;

  @ApiPropertyOptional({ example: '100000', minimum: 1, type: String })
  @IsOptional()
  @IsString()
  @Matches(/^[1-9]\d*$/)
  maximumDiscountAmount?: string;

  @ApiPropertyOptional({
    example: '300000',
    minimum: 0,
    default: '0',
    type: String,
  })
  @IsOptional()
  @IsString()
  @Matches(/^(0|[1-9]\d*)$/)
  minimumOrderAmount?: string;

  @ApiPropertyOptional({ example: 100, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  usageLimit?: number;

  @ApiPropertyOptional({ example: 1, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  perUserLimit?: number;

  @ApiProperty({ enum: PROMOTION_SCOPES, default: 'PLATFORM' })
  @IsIn(PROMOTION_SCOPES)
  scope: (typeof PROMOTION_SCOPES)[number] = 'PLATFORM';

  @ApiPropertyOptional({
    example: 'shop-123',
    description: 'Required when scope is SHOP.',
  })
  @IsOptional()
  @IsString()
  @Matches(/\S/)
  @MaxLength(128)
  shopId?: string;

  @ApiProperty({ example: '2026-10-20T00:00:00.000Z' })
  @IsDateString()
  startsAt!: string;

  @ApiProperty({ example: '2026-11-20T00:00:00.000Z' })
  @IsDateString()
  endsAt!: string;

  @ApiPropertyOptional({ enum: PROMOTION_STATUSES, default: 'DRAFT' })
  @IsOptional()
  @IsIn(PROMOTION_STATUSES)
  status?: (typeof PROMOTION_STATUSES)[number];
}

export class UpdatePromotionDto {
  @ApiPropertyOptional({ example: 'NEXUS10', maxLength: 64 })
  @IsOptional()
  @IsString()
  @Matches(/^\s*[A-Za-z0-9_-]+\s*$/)
  @MaxLength(64)
  code?: string;

  @ApiPropertyOptional({ example: '10% off selected eligible items' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @ApiPropertyOptional({ enum: PROMOTION_TYPES })
  @IsOptional()
  @IsIn(PROMOTION_TYPES)
  discountType?: (typeof PROMOTION_TYPES)[number];

  @ApiPropertyOptional({
    example: 1000,
    description: 'PERCENT uses basis points; FIXED_VND uses whole VND.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  discountValue?: number;

  @ApiPropertyOptional({ example: '100000', minimum: 1, type: String })
  @IsOptional()
  @IsString()
  @Matches(/^[1-9]\d*$/)
  maximumDiscountAmount?: string | null;

  @ApiPropertyOptional({ example: '300000', minimum: 0, type: String })
  @IsOptional()
  @IsString()
  @Matches(/^(0|[1-9]\d*)$/)
  minimumOrderAmount?: string;

  @ApiPropertyOptional({ example: 100, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  usageLimit?: number | null;

  @ApiPropertyOptional({ example: 1, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  perUserLimit?: number | null;

  @ApiPropertyOptional({ enum: PROMOTION_SCOPES })
  @IsOptional()
  @IsIn(PROMOTION_SCOPES)
  scope?: (typeof PROMOTION_SCOPES)[number];

  @ApiPropertyOptional({
    example: 'shop-123',
    description: 'Required when scope is SHOP.',
  })
  @IsOptional()
  @IsString()
  @Matches(/\S/)
  @MaxLength(128)
  shopId?: string | null;

  @ApiPropertyOptional({ example: '2026-10-20T00:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  startsAt?: string;

  @ApiPropertyOptional({ example: '2026-11-20T00:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  endsAt?: string;

  @ApiPropertyOptional({ enum: PROMOTION_STATUSES })
  @IsOptional()
  @IsIn(PROMOTION_STATUSES)
  status?: (typeof PROMOTION_STATUSES)[number];
}
