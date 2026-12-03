import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import type { DynamicModule } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';
import type { EventEnvelope } from '@nexus/event-bus';
import { NotificationPermanentError } from '../consumer/error-classifier.js';
import { NotificationHandlerRegistry } from '../consumer/handler-registry.js';
import { NotificationConsumerModule } from '../consumer/consumer.module.js';
import type { PreferencesService } from './preferences.service.js';
import type { UserContactsService } from '../contacts/user-contacts.service.js';
import { NotificationRuleHandler } from '../rules/notification-rule-handler.js';
import { UserRegisteredHandler } from './user-registered.handler.js';

function envelope(payload: unknown): EventEnvelope {
  return {
    eventId: randomUUID(),
    eventType: 'UserRegistered',
    eventVersion: 1,
    producer: 'identity-service',
    timestamp: new Date().toISOString(),
    traceId: `trace-${randomUUID()}`,
    payload,
  } as EventEnvelope;
}

function validPayload(userId = randomUUID()) {
  return {
    userId,
    email: 'new.user@example.com',
    fullName: 'New User',
    registeredAt: new Date().toISOString(),
    initialTrustLevel: 'STANDARD',
  };
}

describe('UserRegisteredHandler', () => {
  function build() {
    const ensureDefaults = vi.fn(async () => ({ inserted: 14 }));
    const preferences = { ensureDefaults } as unknown as PreferencesService;
    const upsert = vi.fn(async () => undefined);
    const contacts = { upsert } as unknown as UserContactsService;
    return {
      handler: new UserRegisteredHandler(preferences, contacts),
      ensureDefaults,
      upsert,
    };
  }

  it('is registered for the UserRegistered event type', () => {
    const { handler } = build();
    expect(handler.eventType).toBe('UserRegistered');
  });

  it('seeds defaults and stores the contact email inside the claim transaction manager', async () => {
    const { handler, ensureDefaults, upsert } = build();
    const userId = randomUUID();
    const manager = {} as EntityManager;

    await handler.handle({
      envelope: envelope(validPayload(userId)),
      manager,
      postCommitHooks: [],
    });

    expect(ensureDefaults).toHaveBeenCalledWith(userId, manager);
    expect(upsert).toHaveBeenCalledWith(
      userId,
      'new.user@example.com',
      manager,
    );
  });

  it('dead-letters a payload that fails the contract (permanent error, no seeding)', async () => {
    const { handler, ensureDefaults, upsert } = build();
    const bad = validPayload();
    (bad as Record<string, unknown>).userId = 'not-a-uuid';

    await expect(
      handler.handle({
        envelope: envelope(bad),
        manager: {} as EntityManager,
        postCommitHooks: [],
      }),
    ).rejects.toThrow(NotificationPermanentError);
    expect(ensureDefaults).not.toHaveBeenCalled();
    expect(upsert).not.toHaveBeenCalled();
  });
});

/**
 * Wiring proof: the handler instance from PreferencesModule must reach the
 * NotificationHandlerRegistry built in NotificationConsumerModule through the
 * NOTIFICATION_EVENT_HANDLERS provider (a silent scope mistake here would
 * leave UserRegistered dead-lettered at runtime).
 *
 * The real NotificationConsumerModule is booted with only its infrastructure
 * dependencies (DataSource, ConfigService) supplied by a GLOBAL dynamic module.
 * RabbitMQConnection is lazy and NOTIFICATION_CONSUMER_ENABLED is unset, so
 * compile() touches no broker.
 *
 * The infra module is expressed as a DynamicModule OBJECT (global: true) rather
 * than a decorated class on purpose: this vitest+esbuild transform parses
 * decorator syntax inside spec files only intermittently, so the wiring test
 * avoids decorators entirely to stay deterministic. A plain class reference is
 * a valid DynamicModule `module` token because all metadata lives in the object.
 */
class MockInfraModule {}

function mockInfra(): DynamicModule {
  return {
    module: MockInfraModule,
    global: true,
    providers: [
      {
        provide: DataSource,
        useValue: {
          query: vi.fn(async () => []),
          manager: { query: vi.fn(async () => []) },
          transaction: vi.fn(),
        },
      },
      { provide: ConfigService, useValue: { get: () => undefined } },
      // PreferencesController is guarded by JwtAuthGuard, which injects
      // JwtService (provided by the global SecurityModule in the real app).
      // A stub suffices: compile() only instantiates the guard, it never runs
      // canActivate because this test makes no HTTP request.
      { provide: JwtService, useValue: { verifyAsync: vi.fn() } },
    ],
    exports: [DataSource, ConfigService, JwtService],
  };
}

describe('NotificationConsumerModule wiring (NEB-74)', () => {
  it('registers UserRegisteredHandler in the handler registry', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [mockInfra(), NotificationConsumerModule],
    }).compile();

    const registry = moduleRef.get(NotificationHandlerRegistry);
    expect(registry.has('UserRegistered')).toBe(true);
    expect(registry.get('UserRegistered')).toBeInstanceOf(
      UserRegisteredHandler,
    );

    // Single instance: the registry holds the PreferencesModule provider, not
    // a second construction (the handler class is injected, not re-created).
    const handler = moduleRef.get(UserRegisteredHandler);
    expect(registry.get('UserRegistered')).toBe(handler);
  });

  it('registers exactly the ACTIVE NEB-73 rule handlers (stub events stay handler-less)', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [mockInfra(), NotificationConsumerModule],
    }).compile();

    const registry = moduleRef.get(NotificationHandlerRegistry);
    // Real-schema events get a NotificationRuleHandler...
    for (const eventType of ['Outbid', 'AuctionWon', 'OrderPaid']) {
      expect(registry.has(eventType)).toBe(true);
      expect(registry.get(eventType)).toBeInstanceOf(NotificationRuleHandler);
    }
    // ...NEEDS CONFIRMATION stub events deliberately do NOT (their messages
    // dead-letter for replay instead of producing guessed notifications).
    for (const eventType of [
      'AuctionFailed',
      'AuctionCancelled',
      'AuctionPaymentTimeout',
      'OrderCreated',
      'OrderCancelled',
      'OrderPaymentFailed',
      'OrderRefundRequested',
      'OrderRefundCompleted',
      'ShipmentCreated',
      'ShipmentDelivered',
      'UserPasswordReset',
      'UserPasswordChanged',
      'TrustLevelChanged',
      'ReputationPenaltyApplied',
    ]) {
      expect(registry.has(eventType), `${eventType} must have no handler`).toBe(
        false,
      );
    }
    expect(registry.registeredEventTypes()).toHaveLength(4);
  });
});
