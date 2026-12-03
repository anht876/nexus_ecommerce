import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';

export class ShippingQuoteDto {
  @ApiProperty()
  @IsString()
  orderId!: string;

  @ApiProperty({ type: Object })
  @IsObject()
  address!: Record<string, unknown>;

  @ApiProperty({ type: Object })
  @IsObject()
  parcel!: Record<string, unknown>;
}

export class ShipmentCreateDto {
  @ApiProperty()
  @IsString()
  @MaxLength(120)
  orderId!: string;

  @ApiProperty()
  @IsUUID('4')
  warehouseId!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(32)
  carrier!: string;

  @ApiPropertyOptional({ default: 'STANDARD' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  serviceType?: string;

  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  shippingFee!: number;

  @ApiProperty({ type: Object })
  @IsObject()
  address!: Record<string, unknown>;

  @ApiProperty({ type: Object })
  @IsObject()
  parcel!: Record<string, unknown>;
}

export class ShipmentEventDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  carrierEventId?: string;

  @ApiProperty()
  @IsString()
  @MaxLength(120)
  externalStatus!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  occurredAt?: string;

  @ApiPropertyOptional({ type: Object })
  @IsOptional()
  @IsObject()
  rawPayload?: Record<string, unknown>;
}
