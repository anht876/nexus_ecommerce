import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID } from 'class-validator';

export class PaymentResultDto {
  @ApiProperty({ enum: ['SUCCEEDED', 'FAILED'] })
  @IsIn(['SUCCEEDED', 'FAILED'])
  result!: 'SUCCEEDED' | 'FAILED';

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Required for SUCCEEDED; must identify the paid order linked to this checkout session.',
  })
  @IsOptional()
  @IsUUID()
  orderId?: string;
}
