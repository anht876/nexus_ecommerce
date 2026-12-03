import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { EventRegistry } from '../src/registry/event.registry.js';
import { SensitiveDataDetectedError } from '../src/errors/sensitive-data.error.js';
import {
  assertNoSensitiveData,
  maskSensitiveData,
} from '../src/utils/sanitizer.util.js';

describe('Backward Compatibility & Security Rules', () => {
  describe('Backward Compatibility (Schema Evolution)', () => {
    it('should allow consumers to parse incoming events when producer adds an optional field (non-breaking)', () => {
      const registry = new EventRegistry(false);

      // Consumer's known V1 contract
      const itemCreatedV1Schema = z.object({
        itemId: z.string().uuid(),
        name: z.string(),
        price: z.number().positive(),
      });

      registry.register({
        eventType: 'ItemCreated',
        eventVersion: 1,
        producer: 'catalog-service',
        schema: itemCreatedV1Schema,
      });

      // Newer producer sent an updated payload with an additional optional field (e.g. description)
      const incomingMessage = JSON.stringify({
        eventId: '70000000-0000-4000-8000-000000000001',
        eventType: 'ItemCreated',
        eventVersion: 1,
        producer: 'catalog-service',
        timestamp: '2026-10-18T08:00:00.000Z',
        traceId: 'trace-compatibility-test',
        payload: {
          itemId: '80000000-0000-4000-8000-000000000001',
          name: 'Vintage Camera',
          price: 2500000,
          // Newly added optional field by updated producer
          description: 'A beautiful mechanical camera',
        },
      });

      // The v1 consumer must safely parse without throwing
      const parsed = registry.parseEvent<{
        itemId: string;
        name: string;
        price: number;
      }>(incomingMessage);

      expect(parsed.payload.itemId).toBe(
        '80000000-0000-4000-8000-000000000001',
      );
      expect(parsed.payload.name).toBe('Vintage Camera');
      expect(parsed.payload.price).toBe(2500000);
    });

    it('should support multiple versions of the same event simultaneously during migration', () => {
      const registry = new EventRegistry(false);

      // V1: price is in single currency
      const paymentCompletedV1 = z.object({
        paymentId: z.string().uuid(),
        amount: z.number(),
      });

      // V2 (Breaking change): price requires multi-currency object with currency code and rate
      const paymentCompletedV2 = z.object({
        paymentId: z.string().uuid(),
        price: z.object({
          amount: z.number(),
          currency: z.string(),
          exchangeRate: z.number(),
        }),
      });

      registry.register({
        eventType: 'PaymentCompleted',
        eventVersion: 1,
        producer: 'commerce-service',
        schema: paymentCompletedV1,
      });

      registry.register({
        eventType: 'PaymentCompleted',
        eventVersion: 2,
        producer: 'commerce-service',
        schema: paymentCompletedV2,
      });

      expect(registry.getSupportedVersions('PaymentCompleted')).toEqual([1, 2]);

      // Message with version 1
      const v1Msg = JSON.stringify({
        eventId: '70000000-0000-4000-8000-000000000001',
        eventType: 'PaymentCompleted',
        eventVersion: 1,
        producer: 'commerce-service',
        timestamp: '2026-10-18T08:00:00.000Z',
        traceId: 'trace-v1',
        payload: {
          paymentId: '80000000-0000-4000-8000-000000000001',
          amount: 100000,
        },
      });

      // Message with version 2
      const v2Msg = JSON.stringify({
        eventId: '70000000-0000-4000-8000-000000000002',
        eventType: 'PaymentCompleted',
        eventVersion: 2,
        producer: 'commerce-service',
        timestamp: '2026-10-18T08:01:00.000Z',
        traceId: 'trace-v2',
        payload: {
          paymentId: '80000000-0000-4000-8000-000000000002',
          price: {
            amount: 100000,
            currency: 'VND',
            exchangeRate: 1.0,
          },
        },
      });

      const parsedV1 = registry.parseEvent<{ amount: number }>(v1Msg);
      const parsedV2 = registry.parseEvent<{ price: { currency: string } }>(
        v2Msg,
      );

      expect(parsedV1.eventVersion).toBe(1);
      expect(parsedV1.payload.amount).toBe(100000);

      expect(parsedV2.eventVersion).toBe(2);
      expect(parsedV2.payload.price.currency).toBe('VND');
    });
  });

  describe('Sensitive Data Prevention', () => {
    const registry = new EventRegistry(true);

    it('should detect top-level forbidden sensitive fields and throw SensitiveDataDetectedError', () => {
      const sensitivePayload = {
        userId: '10000000-0000-4000-8000-000000000001',
        email: 'user@nexus.local',
        fullName: 'Test User',
        registeredAt: new Date().toISOString(),
        password: 'PlainTextPassword123!',
      };

      expect(() =>
        assertNoSensitiveData(sensitivePayload, 'UserRegistered'),
      ).toThrowError(SensitiveDataDetectedError);

      try {
        assertNoSensitiveData(sensitivePayload, 'UserRegistered');
      } catch (err) {
        const error = err as SensitiveDataDetectedError;
        expect(error.errorCode).toBe('SENSITIVE_DATA_DETECTED');
        expect(error.sensitiveKeys).toContain('password');
      }
    });

    it('should detect deeply nested sensitive fields and arrays', () => {
      const nestedSensitivePayload = {
        buyer: {
          profile: {
            cardNumber: '4111222233334444',
            cvv: '123',
          },
        },
        tokens: [{ secret: 'api-token-123' }],
      };

      try {
        assertNoSensitiveData(nestedSensitivePayload, 'OrderPaid');
        expect.unreachable('Should have thrown SensitiveDataDetectedError');
      } catch (err) {
        expect(err).toBeInstanceOf(SensitiveDataDetectedError);
        const error = err as SensitiveDataDetectedError;
        expect(error.sensitiveKeys).toEqual(
          expect.arrayContaining([
            'buyer.profile.cardNumber',
            'buyer.profile.cvv',
            'tokens[0].secret',
          ]),
        );
      }
    });

    it('should block publishing events with sensitive fields in createEvent', () => {
      expect(() =>
        registry.createEvent({
          eventType: 'UserRegistered',
          eventVersion: 1,
          producer: 'identity-service',
          payload: {
            userId: '10000000-0000-4000-8000-000000000001',
            email: 'user@nexus.local',
            fullName: 'Test User',
            registeredAt: new Date().toISOString(),
            passwordHash: 'secret-hash-here',
          } as unknown as Record<string, unknown>,
        }),
      ).toThrowError(SensitiveDataDetectedError);
    });

    it('should pass cleanly when no sensitive fields are present', () => {
      const cleanPayload = {
        userId: '10000000-0000-4000-8000-000000000001',
        email: 'user@nexus.local',
        fullName: 'Nguyen Van An',
        registeredAt: new Date().toISOString(),
      };

      expect(() => assertNoSensitiveData(cleanPayload)).not.toThrow();
    });

    it('should detect resetTokenEncrypted as a sensitive field', () => {
      const payload = {
        userId: '10000000-0000-4000-8000-000000000001',
        email: 'user@nexus.local',
        resetTokenEncrypted: 'aes-gcm-encrypted-blob',
      };

      expect(() =>
        assertNoSensitiveData(payload, 'PasswordResetRequested'),
      ).toThrowError(SensitiveDataDetectedError);
    });

    it('should mask sensitive field values without mutating the original', () => {
      const payload = {
        userId: '10000000-0000-4000-8000-000000000001',
        email: 'user@nexus.local',
        resetTokenEncrypted: 'aes-gcm-encrypted-blob',
        nested: { cardNumber: '4111222233334444' },
      };

      const masked = maskSensitiveData(payload);

      expect(masked.resetTokenEncrypted).toBe('[REDACTED]');
      expect(masked.nested.cardNumber).toBe('[REDACTED]');
      expect(masked.userId).toBe('10000000-0000-4000-8000-000000000001');
      expect(masked.email).toBe('user@nexus.local');
      // The original object must remain untouched.
      expect(payload.resetTokenEncrypted).toBe('aes-gcm-encrypted-blob');
      expect(payload.nested.cardNumber).toBe('4111222233334444');
    });
  });
});
