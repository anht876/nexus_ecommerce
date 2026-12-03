import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Type } from 'class-transformer';
import {
  ADJUSTMENT_OPERATIONS,
  type AdjustmentOperation,
} from '../inventory.types.js';

export class AdjustInventoryDto {
  @ApiProperty({
    format: 'uuid',
    example: '33333333-3333-4333-8333-333333333331',
    description: 'Catalog SKU identifier (UUID v4).',
  })
  @IsUUID('4')
  skuId!: string;

  @ApiProperty({
    format: 'uuid',
    example: '00000000-0000-4000-8000-000000000001',
    description: 'Fulfillment warehouse identifier (UUID v4).',
  })
  @IsUUID('4')
  warehouseId!: string;

  @ApiProperty({
    enum: ADJUSTMENT_OPERATIONS,
    description:
      'INTAKE adds stock (total+available). RETURN re-adds a customer return. ' +
      'DAMAGE moves available→unavailable. REPAIR moves unavailable→available. ' +
      'WRITE_OFF reduces total and available together.',
    example: 'INTAKE',
  })
  @IsIn(ADJUSTMENT_OPERATIONS)
  operation!: AdjustmentOperation;

  @ApiProperty({
    example: 10,
    minimum: 1,
    description: 'Positive integer quantity for the chosen operation.',
  })
  @IsInt()
  @Min(1)
  @Type(() => Number)
  quantity!: number;

  @ApiProperty({
    example: 'Cycle-count correction: 10 units received from supplier PO-001',
    minLength: 5,
    maxLength: 500,
    description:
      'Human-readable justification recorded in the immutable ledger.',
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(5)
  @MaxLength(500)
  reason!: string;

  @ApiPropertyOptional({
    enum: ['MANUAL', 'ORDER'],
    description:
      'Reference category. Use ORDER when the adjustment is tied to a specific ' +
      'Commerce order; MANUAL for ad-hoc operations (cycle count, supplier error).',
    default: 'MANUAL',
  })
  @IsOptional()
  @IsIn(['MANUAL', 'ORDER'])
  referenceType?: 'MANUAL' | 'ORDER';

  @ApiPropertyOptional({
    example: 'PO-001',
    maxLength: 120,
    description: 'External reference ID (PO number, RMA ID, order ID).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceId?: string;
}
