import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class CreateUserAddressDto {
  @ApiPropertyOptional({ example: 'Home', default: 'Home' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(80)
  label?: string;

  @ApiProperty({ example: 'Nguyen Van An' })
  @IsString()
  @Matches(/.*\S.*/)
  @MinLength(2)
  @MaxLength(200)
  recipientName!: string;

  @ApiProperty({ example: '0912345678' })
  @IsString()
  @Matches(/^\+?[0-9]{8,15}$/)
  phone!: string;

  @ApiProperty({ example: '123 Le Loi Street' })
  @IsString()
  @Matches(/.*\S.*/)
  @MinLength(2)
  @MaxLength(300)
  addressLine1!: string;

  @ApiPropertyOptional({ example: 'Apartment 5' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  addressLine2?: string;

  @ApiPropertyOptional({ example: 'Ben Nghe Ward' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  ward?: string;

  @ApiPropertyOptional({ example: 'District 1' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  district?: string;

  @ApiProperty({ example: 'Ho Chi Minh City' })
  @IsString()
  @Matches(/.*\S.*/)
  @MinLength(2)
  @MaxLength(120)
  province!: string;

  @ApiPropertyOptional({ example: '700000' })
  @IsOptional()
  @IsString()
  @MaxLength(24)
  postalCode?: string;

  @ApiPropertyOptional({
    example: 'VN',
    default: 'VN',
    description: 'Two-letter country code',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  countryCode?: string;

  @ApiPropertyOptional({ example: true, default: false })
  @IsOptional()
  @IsBoolean()
  isDefault?: boolean;
}

export class UpdateUserAddressDto extends PartialType(CreateUserAddressDto) {}
