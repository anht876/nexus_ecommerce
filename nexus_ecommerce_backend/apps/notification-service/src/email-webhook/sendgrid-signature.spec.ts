import {
  generateKeyPairSync,
  createPrivateKey,
  sign as cryptoSign,
  type KeyObject,
} from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  loadSendgridPublicKey,
  verifySendgridSignature,
} from './sendgrid-signature.js';

/**
 * Signs exactly like the SendGrid Event Webhook: ECDSA P-256 / SHA-256 over
 * `timestamp + rawBody`, signature in base64 IEEE P1363 (r||s) form.
 */
function signLikeSendgrid(
  privateKey: KeyObject,
  timestamp: string,
  rawBody: Buffer,
): string {
  const signature = cryptoSign(
    'sha256',
    Buffer.concat([Buffer.from(timestamp, 'utf8'), rawBody]),
    { key: privateKey, dsaEncoding: 'ieee-p1363' },
  );
  return signature.toString('base64');
}

const { privateKey, publicKey } = generateKeyPairSync('ec', {
  namedCurve: 'P-256',
});
const PUBLIC_KEY_BASE64_DER = publicKey
  .export({ format: 'der', type: 'spki' })
  .toString('base64');

describe('sendgrid signature verification', () => {
  const timestamp = '1730000000';
  const rawBody = Buffer.from(
    JSON.stringify([{ event: 'delivered', sg_event_id: 'e1' }]),
    'utf8',
  );

  it('loads the base64 DER (SPKI) public key', () => {
    expect(loadSendgridPublicKey(PUBLIC_KEY_BASE64_DER)).toBeDefined();
  });

  it('accepts a correctly signed payload', () => {
    const signature = signLikeSendgrid(privateKey, timestamp, rawBody);
    expect(
      verifySendgridSignature({
        publicKey,
        timestamp,
        signatureBase64: signature,
        rawBody,
      }),
    ).toBe(true);
  });

  it('rejects a tampered body (signature over raw bytes)', () => {
    const signature = signLikeSendgrid(privateKey, timestamp, rawBody);
    const tampered = Buffer.from(
      rawBody.toString('utf8').replace('delivered', 'bounce___'),
      'utf8',
    );
    expect(
      verifySendgridSignature({
        publicKey,
        timestamp,
        signatureBase64: signature,
        rawBody: tampered,
      }),
    ).toBe(false);
  });

  it('rejects a tampered timestamp', () => {
    const signature = signLikeSendgrid(privateKey, timestamp, rawBody);
    expect(
      verifySendgridSignature({
        publicKey,
        timestamp: '1730000001',
        signatureBase64: signature,
        rawBody,
      }),
    ).toBe(false);
  });

  it('rejects a signature made with a different key', () => {
    const other = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    const signature = signLikeSendgrid(other.privateKey, timestamp, rawBody);
    expect(
      verifySendgridSignature({
        publicKey,
        timestamp,
        signatureBase64: signature,
        rawBody,
      }),
    ).toBe(false);
  });

  it('rejects garbage signature and timestamp values without throwing', () => {
    expect(
      verifySendgridSignature({
        publicKey,
        timestamp,
        signatureBase64: 'not-base64!!!',
        rawBody,
      }),
    ).toBe(false);
    expect(
      verifySendgridSignature({
        publicKey,
        timestamp,
        signatureBase64: Buffer.alloc(64, 7).toString('base64'),
        rawBody,
      }),
    ).toBe(false);
  });

  it('throws on a malformed public key so the controller answers 503', () => {
    expect(() => loadSendgridPublicKey('bm90LWEta2V5')).toThrow();
    // Re-creating from a private key export is not an SPKI public key.
    const privateDer = createPrivateKey(
      privateKey.export({ format: 'pem', type: 'pkcs8' }),
    );
    expect(privateDer.asymmetricKeyType).toBe('ec');
  });
});
