/**
 * Email PII helpers (NEB-75). Raw addresses must never reach logs, error
 * details or the email_deliveries/email_delivery_events tables; only the
 * masked form and the sha256 correlation key are persisted.
 */
import { createHash } from 'node:crypto';

/**
 * Masks an email address keeping at most the first character of the local
 * part and the full domain: `nguyen@example.com` -> `n*****@example.com`.
 * Invalid/short inputs are fully redacted.
 */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1) return '[REDACTED]';
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const visible = local.slice(0, 1);
  return `${visible}${'*'.repeat(Math.min(Math.max(local.length - 1, 1), 5))}@${domain}`;
}

/** sha256 hex of the raw address: stable correlation key, not reversible. */
export function sha256Email(email: string): string {
  return createHash('sha256')
    .update(email.trim().toLowerCase(), 'utf8')
    .digest('hex');
}
