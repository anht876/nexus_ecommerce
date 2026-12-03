import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class CreateRefundDto {
  @ApiPropertyOptional({
    example: '50000',
    description:
      'Optional positive integer VND amount. If omitted, refunds the full remaining refundable amount.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[1-9]\d*$/)
  @MaxLength(19)
  amount?: string;

  @ApiProperty({
    example: 'CUSTOMER_REQUEST',
    maxLength: 64,
  })
  @IsString()
  @Matches(/^[A-Z0-9_]{1,64}$/)
  reasonCode!: string;

  @ApiPropertyOptional({ example: 'Customer requested cancellation.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
