import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength } from 'class-validator';

export class CreateWalletTopUpIntentDto {
  @ApiProperty({
    example: '100000',
    description: 'Top-up amount in whole VND.',
  })
  @IsString()
  @Matches(/^[1-9]\d*$/)
  @MaxLength(19)
  amount!: string;
}
