import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  ValidateNested,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class DirectBuyDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  skuId!: string;

  @ApiProperty({ minimum: 1, maximum: 999 })
  @IsInt()
  @Min(1)
  @Max(999)
  quantity!: number;
}

export class CreatePriceQuoteDto {
  @ApiPropertyOptional({ example: 'NEXUS10', maxLength: 64 })
  @IsOptional()
  @IsString()
  @Matches(/\S/)
  @MaxLength(64)
  promotionCode?: string;

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    description: 'Cart line IDs selected for this checkout.',
    maxItems: 200,
  })
  @IsOptional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(200)
  @IsString({ each: true })
  @IsUUID('4', { each: true })
  selectedCartItemIds?: string[];

  @ApiPropertyOptional({ type: DirectBuyDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => DirectBuyDto)
  directBuy?: DirectBuyDto;
}
