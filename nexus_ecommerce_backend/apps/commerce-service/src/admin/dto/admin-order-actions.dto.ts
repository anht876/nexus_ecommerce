import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';

export class AdminOrderStatusDto {
  @ApiProperty({ example: 'PROCESSING' })
  @IsString()
  @Matches(/^[A-Z_]{2,32}$/)
  status!: string;

  @ApiPropertyOptional({ example: 'Manual review completed.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class AdminOrderRefundDto {
  @ApiPropertyOptional({ example: '50000' })
  @IsOptional()
  @IsString()
  @Matches(/^[1-9]\d*$/)
  amount?: string;

  @ApiProperty({ example: 'ADMIN_EXCEPTION' })
  @IsString()
  @Matches(/^[A-Z0-9_]{1,64}$/)
  reasonCode!: string;

  @ApiPropertyOptional({ example: 'Refund approved after manual review.' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
