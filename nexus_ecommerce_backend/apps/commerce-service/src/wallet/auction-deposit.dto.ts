import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, Matches } from 'class-validator';

export class AuctionDepositHoldDto {
  @ApiProperty({
    format: 'uuid',
    example: '30000000-0000-4000-8000-000000000001',
  })
  @IsUUID('4')
  auctionId!: string;

  @ApiProperty({
    format: 'uuid',
    example: '10000000-0000-4000-8000-000000000001',
  })
  @IsUUID('4')
  userId!: string;

  @ApiProperty({ example: '50000', pattern: '^[1-9]\\d*$' })
  @Matches(/^[1-9]\d*$/)
  amount!: string;
}
