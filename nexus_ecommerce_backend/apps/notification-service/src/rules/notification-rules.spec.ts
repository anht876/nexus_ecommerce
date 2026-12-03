import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { EVENT_TO_NOTIFICATION_TYPE } from '../preferences/preference.constants.js';
import { templatePlaceholders } from './content-template.js';
import {
  ACTIVE_NOTIFICATION_RULES,
  NOTIFICATION_RULES,
  NOTIFICATION_RULES_BY_EVENT,
  type NotificationRule,
} from './notification-rules.js';

/**
 * Contract tests for the NEB-73 rule table. The table is configuration data:
 * these specs are the guard rails that keep it honest — every mapped event
 * has exactly one rule with the agreed notification type, only events with a
 * REAL v1 schema are ACTIVE, and every active template resolves entirely from
 * its schema-guaranteed payload fields (no guessed fields, no dangling
 * placeholders).
 */

function samplePayloads(): Record<string, Record<string, unknown>> {
  const now = new Date().toISOString();
  return {
    Outbid: {
      auctionId: randomUUID(),
      previousBidderId: randomUUID(),
      previousBidAmount: '500000',
      newBidAmount: '510000',
      outbidAt: now,
      currency: 'VND',
    },
    AuctionWon: {
      auctionId: randomUUID(),
      winnerId: randomUUID(),
      sellerId: randomUUID(),
      finalPrice: '1500000',
      endedAt: now,
      paymentDeadline: now,
      currency: 'VND',
    },
    OrderPaid: {
      orderId: 'ORD-1',
      buyerId: randomUUID(),
      amount: '1500000',
      currency: 'VND',
      paymentMethod: 'STRIPE',
      transactionRef: 'tx-1',
      paidAt: now,
    },
  };
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function activeRule(eventType: string): NotificationRule {
  const rule = NOTIFICATION_RULES_BY_EVENT.get(eventType);
  expect(rule, `rule for ${eventType}`).toBeDefined();
  expect(rule!.status).toBe('ACTIVE');
  return rule!;
}

describe('NOTIFICATION_RULES table (NEB-73)', () => {
  it('has exactly one rule per mapped event and nothing beyond the mapping', () => {
    const mappedEvents = Object.keys(EVENT_TO_NOTIFICATION_TYPE).sort();
    const ruleEvents = NOTIFICATION_RULES.map((rule) => rule.eventType).sort();
    expect(ruleEvents).toEqual(mappedEvents);
    expect(NOTIFICATION_RULES_BY_EVENT.size).toBe(NOTIFICATION_RULES.length);
  });

  it('keeps every rule on the agreed NEB-74 notification type', () => {
    for (const rule of NOTIFICATION_RULES) {
      expect(rule.notificationType).toBe(
        EVENT_TO_NOTIFICATION_TYPE[rule.eventType],
      );
    }
  });

  it('activates exactly the events with a real (non-stub) v1 schema', () => {
    const activeEvents = ACTIVE_NOTIFICATION_RULES.map(
      (rule) => rule.eventType,
    ).sort();
    expect(activeEvents).toEqual(['AuctionWon', 'OrderPaid', 'Outbid']);
  });

  it('marks every stub-contract event NEEDS CONFIRMATION with no schema and no recipients', () => {
    const inactive = NOTIFICATION_RULES.filter(
      (rule) => rule.status === 'NEEDS_CONFIRMATION',
    );
    expect(inactive).toHaveLength(NOTIFICATION_RULES.length - 3);
    for (const rule of inactive) {
      expect(rule.note).toContain('NEEDS CONFIRMATION');
      expect(rule.payloadSchema).toBeUndefined();
      expect(rule.recipients).toBeUndefined();
    }
  });

  it.each([
    ['Outbid', [{ role: 'PREVIOUS_BIDDER', field: 'previousBidderId' }]],
    [
      'AuctionWon',
      [
        { role: 'WINNER', field: 'winnerId' },
        { role: 'SELLER', field: 'sellerId' },
      ],
    ],
    ['OrderPaid', [{ role: 'BUYER', field: 'buyerId' }]],
  ] as Array<[string, Array<{ role: string; field: string }>]>)(
    '%s: recipients come only from schema-guaranteed payload fields',
    (eventType, expectedRecipients) => {
      const rule = activeRule(eventType);
      const payload = samplePayloads()[eventType]!;
      // The real schema accepts the sample payload (fields are contractual).
      expect(rule.payloadSchema!.safeParse(payload).success).toBe(true);
      expect(
        rule.recipients!.map((recipient) => ({
          role: recipient.role,
          field: recipient.field,
        })),
      ).toEqual(expectedRecipients);
      for (const recipient of rule.recipients!) {
        expect(payload[recipient.field]).toMatch(UUID_PATTERN);
      }
    },
  );

  it.each(['Outbid', 'AuctionWon', 'OrderPaid'])(
    '%s: every template placeholder resolves from the schema payload',
    (eventType) => {
      const rule = activeRule(eventType);
      const payload = samplePayloads()[eventType]!;
      for (const recipient of rule.recipients!) {
        // Content must interpolate the payload; titles MAY be static text.
        const contentPlaceholders = templatePlaceholders(
          recipient.contentTemplate,
        );
        expect(contentPlaceholders.length).toBeGreaterThan(0);
        for (const template of [
          recipient.titleTemplate,
          recipient.contentTemplate,
        ]) {
          expect(template.length).toBeGreaterThan(0);
          for (const name of templatePlaceholders(template)) {
            expect(
              Object.prototype.hasOwnProperty.call(payload, name),
              `placeholder {${name}} must exist in the ${eventType} payload`,
            ).toBe(true);
          }
        }
      }
    },
  );
});
