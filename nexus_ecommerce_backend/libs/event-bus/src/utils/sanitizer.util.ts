import { isSensitiveFieldName } from '../constants/sensitive-fields.constant.js';
import { SensitiveDataDetectedError } from '../errors/sensitive-data.error.js';

/**
 * Scans an object recursively and collects all field names that match forbidden sensitive patterns.
 */
export function findSensitiveFields(
  target: unknown,
  currentPath = '',
): string[] {
  if (!target || typeof target !== 'object') {
    return [];
  }

  const detected: string[] = [];

  if (Array.isArray(target)) {
    for (let index = 0; index < target.length; index++) {
      const childPath = currentPath ? `${currentPath}[${index}]` : `[${index}]`;
      detected.push(...findSensitiveFields(target[index], childPath));
    }
    return detected;
  }

  const record = target as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    const fullPath = currentPath ? `${currentPath}.${key}` : key;
    if (isSensitiveFieldName(key)) {
      detected.push(fullPath);
    }
    if (value && typeof value === 'object') {
      detected.push(...findSensitiveFields(value, fullPath));
    }
  }

  return detected;
}

/**
 * Asserts that the payload contains no sensitive data.
 * Throws SensitiveDataDetectedError if any forbidden fields are found.
 */
export function assertNoSensitiveData(
  payload: unknown,
  eventType?: string,
  eventId?: string,
): void {
  const sensitiveFields = findSensitiveFields(payload);
  if (sensitiveFields.length > 0) {
    throw new SensitiveDataDetectedError(sensitiveFields, eventType, eventId);
  }
}

const DEFAULT_MASK = '[REDACTED]';

/**
 * Returns a deep copy of the target with every sensitive field value replaced
 * by a redaction mask. Safe to use before writing events to logs or event logs.
 * Never mutates the input object.
 */
export function maskSensitiveData<T>(target: T, mask = DEFAULT_MASK): T {
  if (target === null || typeof target !== 'object') {
    return target;
  }

  if (Array.isArray(target)) {
    return target.map((item) => maskSensitiveData(item, mask)) as unknown as T;
  }

  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(
    target as Record<string, unknown>,
  )) {
    if (isSensitiveFieldName(key)) {
      result[key] = mask;
    } else if (value && typeof value === 'object') {
      result[key] = maskSensitiveData(value, mask);
    } else {
      result[key] = value;
    }
  }
  return result as T;
}
