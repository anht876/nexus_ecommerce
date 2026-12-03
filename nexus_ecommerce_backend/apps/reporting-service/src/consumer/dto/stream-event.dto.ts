import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { DomainEventDto } from '../../projections/dto/domain-event.dto.js';

export class StreamEventDto {
  @ApiPropertyOptional({
    description: 'Consumer group name',
    default: 'reporting-projection-consumer',
    example: 'reporting-projection-consumer',
  })
  @IsOptional()
  @IsString()
  consumerGroup?: string = 'reporting-projection-consumer';

  @ApiPropertyOptional({
    description: 'Topic or stream identifier',
    default: 'domain-events-stream',
    example: 'domain-events-stream',
  })
  @IsOptional()
  @IsString()
  topicOrStream?: string = 'domain-events-stream';

  @ApiPropertyOptional({
    description: 'Partition identifier',
    default: 0,
    example: 0,
  })
  @IsOptional()
  @IsInt()
  partitionId?: number = 0;

  @ApiProperty({
    description: 'Monotonic stream offset sequence number',
    example: 101,
  })
  @IsInt()
  offset!: number;

  @ApiProperty({
    description: 'Domain event payload and metadata',
    type: DomainEventDto,
  })
  @ValidateNested()
  @Type(() => DomainEventDto)
  event!: DomainEventDto;
}

export class StreamBatchDto {
  @ApiProperty({
    description: 'Array of stream events to consume in atomic batches',
    type: [StreamEventDto],
  })
  @ValidateNested({ each: true })
  @Type(() => StreamEventDto)
  events!: StreamEventDto[];
}

export class RebuildOptionsDto {
  @ApiPropertyOptional({
    description: 'Reset offset to 0 during replay rebuild',
    default: true,
  })
  @IsOptional()
  resetOffsets?: boolean = true;

  @ApiPropertyOptional({
    description: 'Consumer group to rebuild',
    default: 'reporting-projection-consumer',
  })
  @IsOptional()
  @IsString()
  consumerGroup?: string = 'reporting-projection-consumer';
}
