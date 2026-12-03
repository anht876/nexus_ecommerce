import { isSensitiveFieldName } from '@nexus/event-bus';
import { EVENT_LOG_MASK } from './event-log.constants.js';

/**
 * Event-log masking (NEB-72).
 *
 * Base: the shared FORBIDDEN_SENSITIVE_FIELD_PATTERNS from @nexus/event-bus
 * (passwords, tokens, card numbers, keys...). Extended with the personal-data
 * fields required by the project masking policy for anything that is stored
 * in logs: email, phone, id numbers, address, date of birth, Authorization.
 * Patterns are case-insensitive and match both camelCase and snake_case
 * spellings (the `.?` separators absorb `_` and case-folding handles the rest).
 */
const EVENT_LOG_EXTRA_SENSITIVE_PATTERNS: readonly RegExp[] = [
  /email/i,
  /phone/i,
  /mobile/i,
  /address/i,
  /date.?of.?birth/i,
  /birth.?date/i,
  /^dob$/i,
  /id.?number/i,
  /identity.?number/i,
  /national.?id/i,
  /authorization/i,
];

export function isEventLogSensitiveField(fieldName: string): boolean {
  return (
    isSensitiveFieldName(fieldName) ||
    EVENT_LOG_EXTRA_SENSITIVE_PATTERNS.some((pattern) =>
      pattern.test(fieldName),
    )
  );
}

/**
 * Returns a deep copy of the target with every sensitive field value replaced
 * by the redaction mask. Used before writing event content to event_logs.
 * Never mutates the input object.
 */
export function maskEventLogMessage<T>(target: T, mask = EVENT_LOG_MASK): T {
  if (target === null || typeof target !== 'object') {
    return target;
  }

  if (Array.isArray(target)) {
    return target.map((item) =>
      maskEventLogMessage(item, mask),
    ) as unknown as T;
  }

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(
    target as Record<string, unknown>,
  )) {
    if (isEventLogSensitiveField(key)) {
      result[key] = mask;
    } else if (value && typeof value === 'object') {
      result[key] = maskEventLogMessage(value, mask);
    } else {
      result[key] = value;
    }
  }
  return result as T;
}
