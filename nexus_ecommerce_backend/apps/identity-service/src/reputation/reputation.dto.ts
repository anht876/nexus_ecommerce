import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsIn,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class CreateRatingDto {
  @ApiProperty({ example: 5, minimum: 1, maximum: 5 })
  @IsNumber()
  @Min(1)
  @Max(5)
  score!: number;

  @ApiPropertyOptional({ example: 'Great communication and fast payment.' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  comment?: string;
}

export class ApplyPenaltyDto {
  @ApiProperty({ example: 'AUCTION_PAYMENT_TIMEOUT' })
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  penaltyType!: string;

  @ApiProperty({ example: 'Winner did not pay within the required deadline.' })
  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  reason!: string;

  @ApiProperty({
    example: -10,
    description: 'Score delta; negative numbers reduce reputation',
  })
  @IsNumber()
  @Min(-100)
  @Max(100)
  scoreDelta!: number;

  @ApiProperty({ type: [String], example: ['AUCTION.BID'] })
  @IsArray()
  @IsString({ each: true })
  restrictedActions!: string[];

  @ApiPropertyOptional({ example: '2026-10-20T00:00:00.000Z' })
  @IsOptional()
  @IsString()
  restrictionUntil?: string;
}

export class AdjustReputationDto {
  @ApiProperty({ example: 5 })
  @IsNumber()
  @Min(-100)
  @Max(100)
  delta!: number;

  @ApiProperty({ example: 'Adjustment after dispute review' })
  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  reason!: string;
}

export class AssociateDisputeDto {
  @ApiProperty({ example: 'SUPPORT-CASE-12345' })
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  externalDisputeId!: string;
}

export class ResolveRatingDisputeDto {
  @ApiProperty({ enum: ['UPHELD', 'REMOVED', 'ADJUSTED'] })
  @IsIn(['UPHELD', 'REMOVED', 'ADJUSTED'])
  outcome!: string;

  @ApiProperty({ example: 'Evidence reviewed by support staff.' })
  @IsString()
  @MinLength(5)
  @MaxLength(2000)
  resolutionNote!: string;

  @ApiPropertyOptional({ example: 3, minimum: 1, maximum: 5 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(5)
  adjustedScore?: number;
}
