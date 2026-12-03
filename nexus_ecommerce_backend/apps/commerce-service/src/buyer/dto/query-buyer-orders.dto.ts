import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export enum BuyerOrderStatusFilter {
  PENDING_PAYMENT = 'PENDING_PAYMENT',
  PAID = 'PAID',
  CANCELLATION_PENDING = 'CANCELLATION_PENDING',
  PROCESSING = 'PROCESSING',
  SHIPPED = 'SHIPPED',
  COMPLETED = 'COMPLETED',
  CANCELLED = 'CANCELLED',
  PARTIALLY_REFUNDED = 'PARTIALLY_REFUNDED',
  REFUNDED = 'REFUNDED',
}

export enum BuyerPaymentStatusFilter {
  UNPAID = 'UNPAID',
  PENDING = 'PENDING',
  PAID = 'PAID',
  FAILED = 'FAILED',
  PARTIALLY_REFUNDED = 'PARTIALLY_REFUNDED',
  REFUNDED = 'REFUNDED',
}

export class QueryBuyerOrdersDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @ApiPropertyOptional({
    enum: BuyerOrderStatusFilter,
    isArray: true,
    description: 'Repeat status to match multiple order statuses.',
  })
  @IsOptional()
  @Transform(({ value }) => (Array.isArray(value) ? value : [value]))
  @IsArray()
  @IsEnum(BuyerOrderStatusFilter, { each: true })
  status?: BuyerOrderStatusFilter[];

  @ApiPropertyOptional({ enum: BuyerPaymentStatusFilter })
  @IsOptional()
  @IsEnum(BuyerPaymentStatusFilter)
  paymentStatus?: BuyerPaymentStatusFilter;

  @ApiPropertyOptional({ description: 'Searches order number.' })
  @IsOptional()
  @IsString()
  orderNumber?: string;

  @ApiPropertyOptional({ description: 'Inclusive ISO 8601 start date.' })
  @IsOptional()
  @IsDateString()
  startDate?: string;

  @ApiPropertyOptional({ description: 'Inclusive ISO 8601 end date.' })
  @IsOptional()
  @IsDateString()
  endDate?: string;

  @ApiPropertyOptional({
    enum: ['NEWEST', 'OLDEST', 'AMOUNT_DESC', 'AMOUNT_ASC'],
    default: 'NEWEST',
  })
  @IsOptional()
  @IsEnum(['NEWEST', 'OLDEST', 'AMOUNT_DESC', 'AMOUNT_ASC'])
  sort?: 'NEWEST' | 'OLDEST' | 'AMOUNT_DESC' | 'AMOUNT_ASC';
}
