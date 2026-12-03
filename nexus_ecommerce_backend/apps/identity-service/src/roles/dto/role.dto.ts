import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateRoleDto {
  @ApiProperty({ example: 'Content Moderator' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 'CONTENT_MODERATOR' })
  @IsString()
  @Matches(/^[A-Z][A-Z0-9_]{1,63}$/)
  code!: string;

  @ApiProperty({ example: 'Moderates catalog content and product reviews' })
  @IsString()
  @MaxLength(2000)
  description!: string;

  @ApiPropertyOptional({
    type: [String],
    example: ['PRODUCT.VIEW', 'PRODUCT.LIST'],
    description:
      'Privilege codes; omitted means DEFAULT_ROLE_PRIVILEGES=READ_ONLY',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  privileges?: string[];
}

export class UpdateRoleDto {
  @ApiProperty({ example: 'Content Moderator' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @ApiProperty({ example: 'Moderates catalog content and product reviews' })
  @IsString()
  @MaxLength(2000)
  description!: string;

  @ApiProperty({ type: [String], example: ['PRODUCT.VIEW', 'PRODUCT.LIST'] })
  @IsArray()
  @ArrayUnique()
  @IsString({ each: true })
  privileges!: string[];
}
