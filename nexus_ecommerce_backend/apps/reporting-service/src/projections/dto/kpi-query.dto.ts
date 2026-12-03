import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString } from 'class-validator';

export class KpiQueryDto {
  @ApiPropertyOptional({
    description: 'Specific date for DAILY window query (format: YYYY-MM-DD)',
    example: '2026-10-22',
  })
  @IsOptional()
  @IsString()
  date?: string;

  @ApiPropertyOptional({
    description: 'Aggregation window',
    enum: ['DAILY', 'ALL_TIME'],
    default: 'ALL_TIME',
  })
  @IsOptional()
  @IsIn(['DAILY', 'ALL_TIME'])
  window?: 'DAILY' | 'ALL_TIME' = 'ALL_TIME';

  @ApiPropertyOptional({
    description: 'Timezone for date window calculations',
    default: 'Asia/Ho_Chi_Minh',
  })
  @IsOptional()
  @IsString()
  timezone?: string = 'Asia/Ho_Chi_Minh';

  @ApiPropertyOptional({
    description: 'ISO currency code for monetary values',
    default: 'VND',
  })
  @IsOptional()
  @IsString()
  currency?: string = 'VND';

  @ApiPropertyOptional({
    description: 'Dimension classification (OVERALL, SHOP, etc.)',
    default: 'OVERALL',
  })
  @IsOptional()
  @IsString()
  dimensionType?: string = 'OVERALL';

  @ApiPropertyOptional({
    description: 'Dimension identifier value',
    default: 'ALL',
  })
  @IsOptional()
  @IsString()
  dimensionValue?: string = 'ALL';
}
