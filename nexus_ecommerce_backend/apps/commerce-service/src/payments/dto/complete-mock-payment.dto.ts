import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';

export const MOCK_PAYMENT_OUTCOMES = ['SUCCEEDED', 'FAILED'] as const;

export class CompleteMockPaymentDto {
  @ApiProperty({
    enum: MOCK_PAYMENT_OUTCOMES,
    example: 'SUCCEEDED',
    description: 'Target mock payment outcome.',
  })
  @IsIn(MOCK_PAYMENT_OUTCOMES)
  status!: (typeof MOCK_PAYMENT_OUTCOMES)[number];

  @ApiPropertyOptional({
    example: 'MOCK_PAYMENT_DECLINED',
    description: 'Optional uppercase failure code when status is FAILED.',
    maxLength: 128,
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Z0-9_]{1,128}$/)
  failureCode?: string;
}
