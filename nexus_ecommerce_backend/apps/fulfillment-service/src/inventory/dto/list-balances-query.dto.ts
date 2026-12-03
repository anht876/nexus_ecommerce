import { ApiPropertyOptional } from '@nestjs/swagger';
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
import { Type } from 'class-transformer';

export class ListBalancesQueryDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'Filter by SKU UUID.' })
  @IsOptional()
  @IsUUID('4')
  skuId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Filter by warehouse UUID.',
  })
  @IsOptional()
  @IsUUID('4')
  warehouseId?: string;

  @ApiPropertyOptional({
    description: 'Partial, case-insensitive match on sku_id.',
    maxLength: 120,
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional({
    enum: ['true', 'false'],
    description:
      'When "true", only balances with reserved_qty > 0 are returned.',
    default: 'false',
  })
  @IsOptional()
  @IsIn(['true', 'false'])
  hasReserved?: 'true' | 'false';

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
