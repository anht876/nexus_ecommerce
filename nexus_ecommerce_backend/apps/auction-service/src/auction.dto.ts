import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsDateString,
  IsIn,
  IsOptional,
  IsUUID,
  Matches,
} from 'class-validator';

export class CreateAuctionDto {
  @ApiProperty({ example: '20000000-0000-4000-8000-000000000001' })
  @IsUUID()
  productId!: string;
  @ApiProperty({ example: '30000000-0000-4000-8000-000000000001' })
  @IsUUID()
  skuId!: string;
  @ApiProperty({ example: '100000.00' })
  @Matches(/^\d+(\.\d{1,2})?$/)
  startingPrice!: string;
  @ApiProperty({ example: '1000.00' })
  @Matches(/^\d+(\.\d{1,2})?$/)
  bidIncrement!: string;
  @ApiProperty({ example: '2026-12-01T10:00:00.000Z' })
  @IsDateString()
  startAt!: string;
  @ApiProperty({ example: '2026-12-01T12:00:00.000Z' })
  @IsDateString()
  endAt!: string;
  @ApiPropertyOptional({ enum: ['PUBLIC', 'RESTRICTED'], example: 'PUBLIC' })
  @IsOptional()
  @IsIn(['PUBLIC', 'RESTRICTED'])
  visibility?: 'PUBLIC' | 'RESTRICTED';
  @ApiPropertyOptional({
    type: [String],
    example: ['10000000-0000-4000-8000-000000000001'],
  })
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  invitedUserIds?: string[];
}
export class UpdateAuctionDto {
  @ApiPropertyOptional({ example: '100000.00' })
  @IsOptional()
  @Matches(/^\d+(\.\d{1,2})?$/)
  startingPrice?: string;
  @ApiPropertyOptional({ example: '1000.00' })
  @IsOptional()
  @Matches(/^\d+(\.\d{1,2})?$/)
  bidIncrement?: string;
  @ApiPropertyOptional({ example: '2026-12-01T10:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  startAt?: string;
  @ApiPropertyOptional({ example: '2026-12-01T12:00:00.000Z' })
  @IsOptional()
  @IsDateString()
  endAt?: string;
  @ApiPropertyOptional({ enum: ['PUBLIC', 'RESTRICTED'] })
  @IsOptional()
  @IsIn(['PUBLIC', 'RESTRICTED'])
  visibility?: 'PUBLIC' | 'RESTRICTED';
  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsUUID('all', { each: true })
  invitedUserIds?: string[];
}
export class AuctionInvitesDto {
  @ApiProperty({
    type: [String],
    example: ['10000000-0000-4000-8000-000000000001'],
  })
  @IsArray()
  @IsUUID('all', { each: true })
  userIds!: string[];
}

export class PlaceBidDto {
  @ApiProperty({ example: '115000.00', description: 'Bid amount in VND.' })
  @Matches(/^\d+(\.\d{1,2})?$/)
  amount!: string;
}
