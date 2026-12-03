import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsEnum,
  IsOptional,
  IsPhoneNumber,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class CheckoutAddressDto {
  @ApiProperty({ example: 'Nguyen Van A', maxLength: 120 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  recipientName!: string;

  @ApiProperty({ example: '+84901234567' })
  @IsPhoneNumber('VN')
  phone!: string;

  @ApiProperty({ example: '12 Nguyen Hue Street', maxLength: 255 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(255)
  addressLine1!: string;

  @ApiPropertyOptional({ example: 'Apartment 8A', maxLength: 255 })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  addressLine2?: string;

  @ApiProperty({ example: 'District 1', maxLength: 120 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  district!: string;

  @ApiProperty({ example: 'Ho Chi Minh City', maxLength: 120 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(120)
  city!: string;

  @ApiProperty({ example: '700000', maxLength: 24 })
  @IsString()
  @Matches(/\S/)
  @MaxLength(24)
  postalCode!: string;

  @ApiProperty({ example: 'VN', minLength: 2, maxLength: 2 })
  @IsString()
  @Matches(/^[A-Z]{2}$/)
  countryCode!: string;
}

export enum CheckoutPaymentMethod {
  PAYOS = 'PAYOS',
  CASH_ON_DELIVERY = 'CASH_ON_DELIVERY',
}

export class ConfirmCheckoutDto {
  @ApiProperty({ type: CheckoutAddressDto })
  @ValidateNested()
  @Type(() => CheckoutAddressDto)
  address!: CheckoutAddressDto;

  @ApiProperty({
    enum: CheckoutPaymentMethod,
    example: CheckoutPaymentMethod.PAYOS,
    description: 'Payment method selected for direct checkout.',
  })
  @IsEnum(CheckoutPaymentMethod)
  paymentMethod!: CheckoutPaymentMethod;
}
