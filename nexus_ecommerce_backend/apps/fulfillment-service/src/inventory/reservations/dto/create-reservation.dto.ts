import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class ReserveItemDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  @Matches(/\S/, {
    message: 'skuId must contain at least one non-whitespace character.',
  })
  skuId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  /** NEX-FUL-04 — optional external order line reference for stock_allocations. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  @Matches(/\S/, {
    message: 'orderItemRef must contain at least one non-whitespace character.',
  })
  orderItemRef?: string;
}

export class CreateReservationDto {
  @IsUUID('4')
  reservationId!: string;

  @IsOptional()
  @IsUUID('4')
  checkoutSessionId?: string;

  @IsOptional()
  @IsUUID('4')
  buyerUserId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  referenceId?: string;

  /** NEX-FUL-04 — optional external order ID; required if orderItemRef is set on items. */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  @Matches(/\S/, {
    message: 'orderId must contain at least one non-whitespace character.',
  })
  orderId?: string;

  @IsInt()
  @Min(1)
  @Max(1440)
  ttlMinutes!: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => ReserveItemDto)
  items!: ReserveItemDto[];
}
