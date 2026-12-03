import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsObject, IsOptional, IsString } from 'class-validator';

export class DomainEventDto {
  @ApiProperty({
    description:
      'Unique event identifier for idempotency and replay protection',
    example: 'evt-20261022-001',
  })
  @IsString()
  @IsNotEmpty()
  eventId!: string;

  @ApiProperty({
    description: 'Domain event name',
    example: 'commerce.order.created',
  })
  @IsString()
  @IsNotEmpty()
  eventType!: string;

  @ApiProperty({
    description: 'Aggregate identifier (order ID, user ID, etc.)',
    example: 'ord-20261022-001',
  })
  @IsString()
  @IsNotEmpty()
  aggregateId!: string;

  @ApiProperty({
    description: 'ISO-8601 timestamp when the event occurred in the domain',
    example: '2026-10-22T14:00:00.000Z',
  })
  @IsString()
  @IsNotEmpty()
  occurredAt!: string;

  @ApiProperty({
    description: 'Event domain payload',
    example: {
      orderId: 'ord-1',
      totalAmount: '150000',
      currencyCode: 'VND',
      buyerUserId: 'usr-1',
      shopId: 'shop-1',
    },
  })
  @IsObject()
  payload!: Record<string, any>;
}

export class BatchEventsDto {
  @ApiProperty({
    description: 'List of domain events to ingest in sequence',
    type: [DomainEventDto],
  })
  events!: DomainEventDto[];
}
