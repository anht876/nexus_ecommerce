import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

/**
 * Device token protection at rest (NEB-76).
 *
 * The raw FCM registration token is sensitive delivery material: it must be
 * stored ENCRYPTED (so a DB leak cannot be used to push to user devices) and
 * it must never appear in logs, API responses, delivery_attempts or
 * delivery_attempt_devices. The sha256 hash is the lookup/uniqueness key only
 * (registration, ownership transfer, retry correlation); it cannot be used to
 * send pushes.
 *
 * Cipher: AES-256-GCM with a random 12-byte IV per encryption. Stored format:
 * base64(iv || authTag || ciphertext). The key comes from
 * DEVICE_TOKEN_ENCRYPTION_KEY (64 hex characters = 32 bytes, e.g.
 * `openssl rand -hex 32`). A missing/invalid key is an operational
 * configuration error surfaced as DeviceTokenEncryptionError, never a
 * bootstrap crash.
 */

export const DEVICE_TOKEN_ENCRYPTION_KEY_ENV = 'DEVICE_TOKEN_ENCRYPTION_KEY';

export type DeviceTokenEncryptionErrorCode =
  | 'DEVICE_TOKEN_ENCRYPTION_NOT_CONFIGURED'
  | 'DEVICE_TOKEN_ENCRYPTION_KEY_INVALID'
  | 'DEVICE_TOKEN_DECRYPTION_FAILED';

export class DeviceTokenEncryptionError extends Error {
  constructor(
    public readonly errorCode: DeviceTokenEncryptionErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'DeviceTokenEncryptionError';
  }
}

const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_HEX_PATTERN = /^[0-9a-fA-F]{64}$/;

/** Lookup/correlation key. Deterministic; never store or log the raw token. */
export function sha256Token(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Validates the env-provided key and returns the 32-byte key buffer. */
export function resolveDeviceTokenEncryptionKey(
  value: string | undefined,
): Buffer {
  if (!value) {
    throw new DeviceTokenEncryptionError(
      'DEVICE_TOKEN_ENCRYPTION_NOT_CONFIGURED',
      `${DEVICE_TOKEN_ENCRYPTION_KEY_ENV} is not set: device tokens cannot be protected at rest. Generate one with \`openssl rand -hex 32\`.`,
    );
  }
  if (!KEY_HEX_PATTERN.test(value)) {
    throw new DeviceTokenEncryptionError(
      'DEVICE_TOKEN_ENCRYPTION_KEY_INVALID',
      `${DEVICE_TOKEN_ENCRYPTION_KEY_ENV} must be exactly 64 hex characters (32 bytes), e.g. \`openssl rand -hex 32\`.`,
    );
  }
  return Buffer.from(value, 'hex');
}

/** AES-256-GCM; output base64(iv || authTag || ciphertext). */
export function encryptToken(plaintext: string, key: Buffer): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, ciphertext]).toString('base64');
}

/**
 * Reverses encryptToken. Any failure (wrong key, tampered or truncated
 * payload) raises DEVICE_TOKEN_DECRYPTION_FAILED without echoing the payload.
 */
export function decryptToken(payload: string, key: Buffer): string {
  let raw: Buffer;
  try {
    raw = Buffer.from(payload, 'base64');
  } catch {
    throw decryptionFailed();
  }
  if (raw.length <= IV_LENGTH + AUTH_TAG_LENGTH) throw decryptionFailed();
  try {
    const iv = raw.subarray(0, IV_LENGTH);
    const authTag = raw.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
    const ciphertext = raw.subarray(IV_LENGTH + AUTH_TAG_LENGTH);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    return Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw decryptionFailed();
  }
}

function decryptionFailed(): DeviceTokenEncryptionError {
  return new DeviceTokenEncryptionError(
    'DEVICE_TOKEN_DECRYPTION_FAILED',
    'Device token decryption failed: the encryption key changed or the stored ciphertext is corrupted.',
  );
}
