import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

export class SetActiveModeDto {
  @ApiProperty({ enum: ['BUYER', 'SELLER'], example: 'SELLER' })
  @IsIn(['BUYER', 'SELLER'])
  mode!: 'BUYER' | 'SELLER';
}
