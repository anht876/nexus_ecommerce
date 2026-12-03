import { describe, expect, it } from 'vitest';
import {
  PERMANENT_DELIVERY_ERROR_CODES,
  classifyDeliveryErrorCode,
} from './delivery-error-classifier.js';

describe('classifyDeliveryErrorCode', () => {
  it.each([...PERMANENT_DELIVERY_ERROR_CODES])(
    'classifies %s as permanent',
    (code) => {
      expect(classifyDeliveryErrorCode(code)).toBe('permanent');
    },
  );

  it.each(['UNAVAILABLE', 'INTERNAL', 'QUOTA_EXCEEDED', 'FCM_ERROR'])(
    'classifies known retryable code %s as transient',
    (code) => {
      expect(classifyDeliveryErrorCode(code)).toBe('transient');
    },
  );

  it('assumes unknown codes are transient (bounded-retry policy)', () => {
    expect(classifyDeliveryErrorCode('SOMETHING_NEW')).toBe('transient');
  });

  it('treats missing codes as transient', () => {
    expect(classifyDeliveryErrorCode(null)).toBe('transient');
    expect(classifyDeliveryErrorCode(undefined)).toBe('transient');
  });

  it('keeps token-death codes permanent without being token-removal codes', () => {
    // Classification and removal are separate policies: INVALID_ARGUMENT and
    // SENDER_ID_MISMATCH are permanent failures but must NOT delete tokens.
    expect(classifyDeliveryErrorCode('INVALID_ARGUMENT')).toBe('permanent');
    expect(classifyDeliveryErrorCode('SENDER_ID_MISMATCH')).toBe('permanent');
  });
});
