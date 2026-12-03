import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';

export class AdminReportQueryDto {
  @ApiPropertyOptional({
    description: 'Start date for filtering (format: YYYY-MM-DD)',
    example: '2026-10-01',
  })
  @IsOptional()
  @IsString()
  fromDate?: string;

  @ApiPropertyOptional({
    description:
      'End date for filtering (format: YYYY-MM-DD, max 90 days from fromDate)',
    example: '2026-10-22',
  })
  @IsOptional()
  @IsString()
  toDate?: string;

  @ApiPropertyOptional({
    description:
      'Dimension classification (allow-list: OVERALL, SHOP, CATEGORY)',
    default: 'OVERALL',
    example: 'OVERALL',
  })
  @IsOptional()
  @IsString()
  dimensionType?: string = 'OVERALL';

  @ApiPropertyOptional({
    description: 'Dimension identifier value (e.g. shop-tech-store or ALL)',
    default: 'ALL',
    example: 'ALL',
  })
  @IsOptional()
  @IsString()
  dimensionValue?: string = 'ALL';

  @ApiPropertyOptional({
    description:
      'Order status filter (allow-list: PENDING_PAYMENT, PAID, CANCELLED, REFUNDED)',
    example: 'PAID',
  })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({
    description: 'ISO currency code (allow-list: VND)',
    default: 'VND',
    example: 'VND',
  })
  @IsOptional()
  @IsString()
  currency?: string = 'VND';

  @ApiPropertyOptional({
    description: 'Page number for pagination (starts at 1)',
    default: 1,
    minimum: 1,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({
    description: 'Page size limit (1 to 100)',
    default: 20,
    minimum: 1,
    maximum: 100,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
