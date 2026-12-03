import { describe, expect, it } from 'vitest';
import type { DeviceDeliveryResult } from './channel-adapter.interface.js';
import {
  attemptDetailSummary,
  attemptStatusFor,
  classificationFor,
  countDeviceResults,
  firstErrorCode,
  notificationStatusFor,
  type AttemptCounts,
} from './dispatch-policy.js';

function sent(key: string): DeviceDeliveryResult {
  return {
    targetId: key,
    correlationKey: key,
    status: 'SENT',
    errorCode: null,
  };
}

function failed(key: string, errorCode: string): DeviceDeliveryResult {
  return { targetId: key, correlationKey: key, status: 'FAILED', errorCode };
}

function counts(
  partial: Partial<AttemptCounts> & { targetCount: number },
): AttemptCounts {
  return {
    sentCount: 0,
    transientCount: 0,
    permanentCount: 0,
    ...partial,
  };
}

describe('countDeviceResults', () => {
  it('splits results by classification', () => {
    const result = countDeviceResults([
      sent('a'),
      failed('b', 'UNAVAILABLE'), // transient
      failed('c', 'UNREGISTERED'), // permanent
      failed('d', 'BRAND_NEW_CODE'), // unknown -> transient
    ]);
    expect(result).toEqual({
      targetCount: 4,
      sentCount: 1,
      transientCount: 2,
      permanentCount: 1,
    });
  });
});

describe('attemptStatusFor', () => {
  it.each([
    ['all sent', counts({ targetCount: 2, sentCount: 2 }), 'SENT'],
    [
      'mixed',
      counts({ targetCount: 3, sentCount: 1, transientCount: 2 }),
      'PARTIAL',
    ],
    [
      'sent + permanent only',
      counts({ targetCount: 2, sentCount: 1, permanentCount: 1 }),
      'PARTIAL',
    ],
    ['nothing sent', counts({ targetCount: 2, transientCount: 2 }), 'FAILED'],
    ['no targets', counts({ targetCount: 0 }), 'FAILED'],
  ] as Array<[string, AttemptCounts, string]>)(
    '%s -> %s',
    (_label, input, expected) => {
      expect(attemptStatusFor(input)).toBe(expected);
    },
  );
});

describe('notificationStatusFor', () => {
  it('stays PENDING while any transient failure remains (NEB-77 retries)', () => {
    expect(
      notificationStatusFor(
        counts({ targetCount: 3, sentCount: 2, transientCount: 1 }),
      ),
    ).toBe('PENDING');
    expect(
      notificationStatusFor(counts({ targetCount: 2, transientCount: 2 })),
    ).toBe('PENDING');
  });

  it('is SENT when at least one device got it and only permanent failures remain', () => {
    expect(
      notificationStatusFor(
        counts({ targetCount: 2, sentCount: 1, permanentCount: 1 }),
      ),
    ).toBe('SENT');
    expect(
      notificationStatusFor(counts({ targetCount: 2, sentCount: 2 })),
    ).toBe('SENT');
  });

  it('is FAILED when everything failed permanently', () => {
    expect(
      notificationStatusFor(counts({ targetCount: 2, permanentCount: 2 })),
    ).toBe('FAILED');
  });
});

describe('classificationFor', () => {
  it('transient wins whenever a retry could help', () => {
    expect(
      classificationFor(
        counts({ targetCount: 2, sentCount: 1, transientCount: 1 }),
      ),
    ).toBe('transient');
  });

  it('is permanent only when nothing was delivered and failures exist', () => {
    expect(
      classificationFor(counts({ targetCount: 2, permanentCount: 2 })),
    ).toBe('permanent');
  });

  it('is null on unqualified success', () => {
    expect(
      classificationFor(counts({ targetCount: 2, sentCount: 2 })),
    ).toBeNull();
  });
});

describe('attemptDetailSummary', () => {
  it('stores counts and distinct normalized codes only', () => {
    const detail = attemptDetailSummary(
      counts({
        targetCount: 3,
        sentCount: 1,
        transientCount: 1,
        permanentCount: 1,
      }),
      ['UNAVAILABLE', null, 'UNAVAILABLE', 'UNREGISTERED'],
    );
    expect(JSON.parse(detail)).toEqual({
      targets: 3,
      sent: 1,
      failedTransient: 1,
      failedPermanent: 1,
      errorCodes: ['UNAVAILABLE', 'UNREGISTERED'],
    });
  });

  it('never includes raw tokens or per-device identifiers', () => {
    const detail = attemptDetailSummary(counts({ targetCount: 0 }), [null]);
    expect(detail).not.toMatch(/targetId|correlationKey|raw-token/);
  });
});

describe('firstErrorCode', () => {
  it('returns the first failed code in result order', () => {
    expect(
      firstErrorCode([
        sent('a'),
        failed('b', 'UNAVAILABLE'),
        failed('c', 'INTERNAL'),
      ]),
    ).toBe('UNAVAILABLE');
  });

  it('is null when nothing failed', () => {
    expect(firstErrorCode([sent('a')])).toBeNull();
  });
});
