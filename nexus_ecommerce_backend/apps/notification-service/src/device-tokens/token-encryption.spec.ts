import { describe, expect, it } from 'vitest';
import {
  DeviceTokenEncryptionError,
  decryptToken,
  encryptToken,
  resolveDeviceTokenEncryptionKey,
  sha256Token,
} from './token-encryption.js';

const TEST_KEY_HEX =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const OTHER_KEY_HEX = 'f'.repeat(64);
const RAW_TOKEN =
  'fGpH1Q2sTa3:APA91bFictional-Long_Fcm.Registration=Token/Value+For.UnitTests9x';

describe('token-encryption', () => {
  describe('sha256Token', () => {
    it('matches the known sha256 vector for "abc"', () => {
      expect(sha256Token('abc')).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
    });

    it('is deterministic and hex-64', () => {
      const hash = sha256Token(RAW_TOKEN);
      expect(hash).toMatch(/^[0-9a-f]{64}$/);
      expect(sha256Token(RAW_TOKEN)).toBe(hash);
    });
  });

  describe('resolveDeviceTokenEncryptionKey', () => {
    it('accepts exactly 64 hex characters and yields 32 bytes', () => {
      const key = resolveDeviceTokenEncryptionKey(TEST_KEY_HEX);
      expect(key).toHaveLength(32);
    });

    it('rejects a missing key with NOT_CONFIGURED', () => {
      try {
        resolveDeviceTokenEncryptionKey(undefined);
        expect.unreachable('should have thrown');
      } catch (error) {
        expect(error).toBeInstanceOf(DeviceTokenEncryptionError);
        expect((error as DeviceTokenEncryptionError).errorCode).toBe(
          'DEVICE_TOKEN_ENCRYPTION_NOT_CONFIGURED',
        );
      }
    });

    it.each([
      ['too short hex', '0123456789abcdef'],
      ['non-hex characters', 'z'.repeat(64)],
      ['63 hex characters', '0'.repeat(63)],
      ['65 hex characters', '0'.repeat(65)],
    ])('rejects %s with KEY_INVALID', (_label, value) => {
      try {
        resolveDeviceTokenEncryptionKey(value);
        expect.unreachable('should have thrown');
      } catch (error) {
        expect((error as DeviceTokenEncryptionError).errorCode).toBe(
          'DEVICE_TOKEN_ENCRYPTION_KEY_INVALID',
        );
      }
    });
  });

  describe('encryptToken / decryptToken', () => {
    const key = resolveDeviceTokenEncryptionKey(TEST_KEY_HEX);

    it('round-trips the raw token', () => {
      const payload = encryptToken(RAW_TOKEN, key);
      expect(decryptToken(payload, key)).toBe(RAW_TOKEN);
    });

    it('never stores the plaintext in the payload', () => {
      const payload = encryptToken(RAW_TOKEN, key);
      expect(payload).not.toContain(RAW_TOKEN);
      expect(Buffer.from(payload, 'base64').toString('utf8')).not.toContain(
        'APA91bFictional',
      );
    });

    it('produces a different ciphertext per call (random IV)', () => {
      expect(encryptToken(RAW_TOKEN, key)).not.toBe(
        encryptToken(RAW_TOKEN, key),
      );
    });

    it('fails decryption with a different key', () => {
      const payload = encryptToken(RAW_TOKEN, key);
      const otherKey = resolveDeviceTokenEncryptionKey(OTHER_KEY_HEX);
      try {
        decryptToken(payload, otherKey);
        expect.unreachable('should have thrown');
      } catch (error) {
        expect((error as DeviceTokenEncryptionError).errorCode).toBe(
          'DEVICE_TOKEN_DECRYPTION_FAILED',
        );
      }
    });

    it.each([
      ['empty payload', ''],
      ['truncated payload', 'AAAA'],
      ['tampered ciphertext', undefined],
    ])('fails on %s', (_label, fixed) => {
      const payload = fixed ?? corrupt(encryptToken(RAW_TOKEN, key));
      expect(() => decryptToken(payload, key)).toThrow(
        DeviceTokenEncryptionError,
      );
    });
  });
});

function corrupt(payload: string): string {
  const raw = Buffer.from(payload, 'base64');
  raw[raw.length - 1] = raw[raw.length - 1] ^ 0xff;
  return raw.toString('base64');
}
