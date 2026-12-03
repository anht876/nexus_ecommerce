import { describe, expect, it } from 'vitest';
import {
  FCM_ERROR_CODE_MAP,
  TOKEN_REMOVAL_ERROR_CODES,
  normalizeFcmErrorCode,
} from './fcm-error-codes.js';

describe('normalizeFcmErrorCode', () => {
  it.each(Object.entries(FCM_ERROR_CODE_MAP))(
    'maps %s to %s',
    (raw, normalized) => {
      expect(normalizeFcmErrorCode(raw)).toBe(normalized);
    },
  );

  it('maps unknown or missing codes to FCM_ERROR (transient by policy)', () => {
    expect(normalizeFcmErrorCode('messaging/something-new')).toBe('FCM_ERROR');
    expect(normalizeFcmErrorCode(undefined)).toBe('FCM_ERROR');
    expect(normalizeFcmErrorCode(null)).toBe('FCM_ERROR');
  });
});

describe('TOKEN_REMOVAL_ERROR_CODES', () => {
  it('contains exactly the token-specific death confirmations', () => {
    expect([...TOKEN_REMOVAL_ERROR_CODES].sort()).toEqual([
      'INVALID_REGISTRATION_TOKEN',
      'UNREGISTERED',
    ]);
  });

  it('never removes tokens for payload/credential-level errors', () => {
    // Generic INVALID_ARGUMENT may be OUR payload bug; SENDER_ID_MISMATCH and
    // THIRD_PARTY_AUTH_ERROR are server-side credential/project problems.
    expect(TOKEN_REMOVAL_ERROR_CODES.has('INVALID_ARGUMENT')).toBe(false);
    expect(TOKEN_REMOVAL_ERROR_CODES.has('SENDER_ID_MISMATCH')).toBe(false);
    expect(TOKEN_REMOVAL_ERROR_CODES.has('THIRD_PARTY_AUTH_ERROR')).toBe(false);
    expect(TOKEN_REMOVAL_ERROR_CODES.has('FCM_ERROR')).toBe(false);
  });

  it('only lists codes that classify as permanent', async () => {
    const { classifyDeliveryErrorCode } =
      await import('../delivery-error-classifier.js');
    for (const code of TOKEN_REMOVAL_ERROR_CODES) {
      expect(classifyDeliveryErrorCode(code)).toBe('permanent');
    }
  });
});
