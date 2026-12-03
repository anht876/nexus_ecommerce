import { ConfigService } from '@nestjs/config';
import type { EventEnvelope } from '@nexus/event-bus';
import { RabbitMQConnection, RabbitMQConsumer } from '@nexus/rabbitmq';
import { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import { ReputationService } from './reputation.service.js';
import { AuctionPaymentTimeoutConsumer } from './auction-payment-timeout.consumer.js';

// The consumer's RabbitMQ dependencies are not exercised by this handler test.
// Mocking the barrel avoids loading the broker topology/decorator graph.
vi.mock('@nexus/rabbitmq', () => ({
  RabbitMQConnection: class RabbitMQConnection {},
  RabbitMQConsumer: class RabbitMQConsumer {},
  CONSUMER_TOPOLOGY: [],
  declareTopology: vi.fn(),
  loadRabbitMQConfig: vi.fn(() => ({ prefetch: 10 })),
}));

const envelope: EventEnvelope = {
  eventId: '50000000-0000-4000-8000-000000000001',
  eventType: 'AuctionPaymentTimeout',
  eventVersion: 1,
  producer: 'auction-service',
  timestamp: '2026-11-13T10:00:00.000Z',
  traceId: '50000000-0000-4000-8000-000000000001',
  payload: {
    auctionId: '30000000-0000-4000-8000-000000000001',
    settlementId: '40000000-0000-4000-8000-000000000001',
    orderId: null,
    winnerId: '10000000-0000-4000-8000-000000000001',
    paymentDeadline: '2026-11-14T10:00:00.000Z',
    timedOutAt: '2026-11-14T10:00:00.000Z',
    penaltyScore: 10,
  },
};

describe('AuctionPaymentTimeoutConsumer', () => {
  it('applies a single settlement penalty and records the message idempotently', async () => {
    const applyPenalty = vi.fn().mockResolvedValue({ penaltyId: 'penalty-1' });
    const query = vi.fn().mockResolvedValue([]);
    const consumer = new AuctionPaymentTimeoutConsumer(
      { query } as unknown as DataSource,
      { onDisconnect: vi.fn(() => vi.fn()) } as unknown as RabbitMQConnection,
      {} as RabbitMQConsumer,
      {
        applyAuctionPaymentTimeout: applyPenalty,
      } as unknown as ReputationService,
      { get: vi.fn() } as unknown as ConfigService,
    );

    await expect(consumer.handleEnvelope(envelope)).resolves.toBe('ack');

    expect(applyPenalty).toHaveBeenCalledWith(
      '10000000-0000-4000-8000-000000000001',
      '40000000-0000-4000-8000-000000000001',
      10,
    );
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO processed_messages'),
      [envelope.eventId, 'identity-service.events'],
    );
  });
});
