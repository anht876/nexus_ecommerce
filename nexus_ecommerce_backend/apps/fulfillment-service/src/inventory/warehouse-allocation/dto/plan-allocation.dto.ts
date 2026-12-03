import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';

export class PlanAllocationItemDto {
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

  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(120)
  @Matches(/\S/, {
    message: 'orderItemRef must contain at least one non-whitespace character.',
  })
  orderItemRef?: string;
}

export class PlanAllocationDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PlanAllocationItemDto)
  items!: PlanAllocationItemDto[];
}
