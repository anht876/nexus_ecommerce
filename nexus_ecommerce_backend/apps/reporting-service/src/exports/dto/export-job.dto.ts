import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class ExportParametersDto {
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
    description: 'Timezone for export data aggregation',
    default: 'Asia/Ho_Chi_Minh',
  })
  @IsOptional()
  @IsString()
  timezone?: string = 'Asia/Ho_Chi_Minh';

  @ApiPropertyOptional({
    description: 'Dimension classification (OVERALL, SHOP, CATEGORY)',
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

  @ApiPropertyOptional({
    description: 'Status filter (PENDING_PAYMENT, PAID, CANCELLED, REFUNDED)',
  })
  @IsOptional()
  @IsString()
  status?: string;

  @ApiPropertyOptional({
    description: 'Maximum row limit for export dataset (capped at 50,000)',
    default: 5000,
    maximum: 50000,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50000)
  rowLimit?: number = 5000;
}

export class CreateExportJobDto {
  @ApiProperty({
    description: 'Type of report export job',
    enum: ['DAILY_KPI', 'ORDERS_SUMMARY', 'REVENUE_AUDIT'],
    example: 'DAILY_KPI',
  })
  @IsString()
  @IsIn(['DAILY_KPI', 'ORDERS_SUMMARY', 'REVENUE_AUDIT'])
  jobType!: 'DAILY_KPI' | 'ORDERS_SUMMARY' | 'REVENUE_AUDIT';

  @ApiPropertyOptional({
    description: 'User or system requesting the report export',
    default: 'system',
    example: 'admin@nexus.local',
  })
  @IsOptional()
  @IsString()
  requestedBy?: string = 'system';

  @ApiPropertyOptional({
    description: 'Export file format',
    enum: ['CSV', 'JSON'],
    default: 'CSV',
    example: 'CSV',
  })
  @IsOptional()
  @IsIn(['CSV', 'JSON'])
  fileFormat?: 'CSV' | 'JSON' = 'CSV';

  @ApiPropertyOptional({
    description:
      'Filter parameters for export (fromDate, toDate, timezone, dimensionType, dimensionValue, rowLimit)',
    type: ExportParametersDto,
  })
  @IsOptional()
  @IsObject()
  parameters?: ExportParametersDto = {};
}

export class ExportJobsQueryDto {
  @ApiPropertyOptional({
    description: 'Filter by job status',
    enum: ['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'],
  })
  @IsOptional()
  @IsIn(['PENDING', 'PROCESSING', 'COMPLETED', 'FAILED'])
  status?: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

  @ApiPropertyOptional({
    description: 'Filter by job type',
    enum: ['DAILY_KPI', 'ORDERS_SUMMARY', 'REVENUE_AUDIT'],
  })
  @IsOptional()
  @IsIn(['DAILY_KPI', 'ORDERS_SUMMARY', 'REVENUE_AUDIT'])
  jobType?: string;
}
