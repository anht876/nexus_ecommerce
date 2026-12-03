import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';

export enum OnlinePaymentMethod {
  PAYOS = 'PAYOS',
}

export class CreatePaymentIntentDto {
  @ApiProperty({
    enum: OnlinePaymentMethod,
    example: OnlinePaymentMethod.PAYOS,
    description: 'Online payment gateway for this order.',
  })
  @IsEnum(OnlinePaymentMethod)
  paymentMethod!: OnlinePaymentMethod;
}
