import {
  createPublicKey,
  verify as cryptoVerify,
  type KeyObject,
} from 'node:crypto';

/**
 * SendGrid Event Webhook signature verification (NEB-75).
 *
 * SendGrid signs every webhook POST with ECDSA (P-256, SHA-256) over
 * `timestamp + rawBody` and sends the signature (base64, IEEE P1363 r||s
 * form) plus the timestamp in headers. Verification MUST run over the raw
 * request bytes (req.rawBody), never over a re-serialized parse result, so
 * key order or whitespace cannot break or forge a signature.
 *
 * The public key comes from SENDGRID_WEBHOOK_PUBLIC_KEY (base64 DER SPKI,
 * from the SendGrid "Event Webhook" settings). No new dependency: node:crypto
 * verifies ECDSA directly with dsaEncoding 'ieee-p1363'.
 */

export const SENDGRID_WEBHOOK_PUBLIC_KEY_ENV = 'SENDGRID_WEBHOOK_PUBLIC_KEY';
export const SIGNATURE_HEADER = 'x-twilio-email-event-webhook-signature';
export const TIMESTAMP_HEADER = 'x-twilio-email-event-webhook-timestamp';

/**
 * Parses the base64 DER (SPKI) public key. Throws on malformed input;
 * callers map that to a configuration error, never to a 200.
 */
export function loadSendgridPublicKey(base64Der: string): KeyObject {
  return createPublicKey({
    key: Buffer.from(base64Der, 'base64'),
    format: 'der',
    type: 'spki',
  });
}

/** True only when the signature is a valid ECDSA-P256/SHA-256 signing of
 * `timestamp + rawBody` under the given public key. Never throws. */
export function verifySendgridSignature(input: {
  publicKey: KeyObject;
  timestamp: string;
  signatureBase64: string;
  rawBody: Buffer;
}): boolean {
  try {
    const payload = Buffer.concat([
      Buffer.from(input.timestamp, 'utf8'),
      input.rawBody,
    ]);
    return cryptoVerify(
      'sha256',
      payload,
      { key: input.publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(input.signatureBase64, 'base64'),
    );
  } catch {
    return false;
  }
}
