import { IsInt, IsString, Matches, MaxLength, Min } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class AddCartItemDto {
  @ApiProperty({ example: 'sku_01HXYZ0001', maxLength: 255 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(255)
  skuId!: string;

  @ApiProperty({ example: 2, minimum: 1, type: Number })
  @IsInt()
  @Min(1)
  quantity!: number;
}

export class UpdateCartItemDto {
  @ApiProperty({ example: 3, minimum: 1, type: Number })
  @IsInt()
  @Min(1)
  quantity!: number;
}
