/**
 * FCM error normalization and the token-removal policy (NEB-76).
 *
 * Removal policy — only errors that CONFIRM the token itself is dead may
 * delete it (evaluated per token from the multicast response, never in
 * bulk):
 * - UNREGISTERED (messaging/registration-token-not-registered): Firebase
 *   confirms the app instance unregistered the token.
 * - INVALID_REGISTRATION_TOKEN (messaging/invalid-registration-token): the
 *   token itself is malformed/expired.
 *
 * Deliberately NOT removed:
 * - INVALID_ARGUMENT: a generic bad-request error — it can indicate OUR
 *   payload is wrong, which says nothing about the token.
 * - SENDER_ID_MISMATCH / THIRD_PARTY_AUTH_ERROR: credential or Firebase
 *   project misconfiguration on our side; deleting every token during a
 *   server-side config bug would wipe valid devices.
 * These stay classified permanent for the attempt (a retry with unchanged
 * server config cannot succeed) but keep the token rows.
 */

/** firebase-admin error.code -> normalized code (delivery-error-classifier vocabulary). */
export const FCM_ERROR_CODE_MAP: Readonly<Record<string, string>> = {
  'messaging/registration-token-not-registered': 'UNREGISTERED',
  'messaging/invalid-registration-token': 'INVALID_REGISTRATION_TOKEN',
  'messaging/invalid-argument': 'INVALID_ARGUMENT',
  'messaging/sender-id-mismatch': 'SENDER_ID_MISMATCH',
  'messaging/third-party-auth-error': 'THIRD_PARTY_AUTH_ERROR',
  'messaging/quota-exceeded': 'QUOTA_EXCEEDED',
  'messaging/unavailable': 'UNAVAILABLE',
  'messaging/internal-error': 'INTERNAL',
};

/** The ONLY codes that trigger automatic token deletion (see policy above). */
export const TOKEN_REMOVAL_ERROR_CODES: ReadonlySet<string> = new Set([
  'UNREGISTERED',
  'INVALID_REGISTRATION_TOKEN',
]);

/**
 * Normalizes a raw firebase-admin error code. Unknown/missing codes map to
 * FCM_ERROR, which the classifier treats as transient (bounded retry).
 * Raw provider messages are never persisted — they can embed token material.
 */
export function normalizeFcmErrorCode(
  rawErrorCode: string | null | undefined,
): string {
  if (!rawErrorCode) return 'FCM_ERROR';
  return FCM_ERROR_CODE_MAP[rawErrorCode] ?? 'FCM_ERROR';
}
