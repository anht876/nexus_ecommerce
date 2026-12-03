import { describe, expect, it } from 'vitest';
import {
  NotificationPermanentError,
  classifyHandlerError,
} from './error-classifier.js';

/** Concrete registry error used to exercise the EventRegistryError branch. */
class TestRegistryError extends NotificationPermanentError {}

describe('classifyHandlerError', () => {
  it('classifies NotificationPermanentError as deadletter', () => {
    expect(
      classifyHandlerError(new NotificationPermanentError('bad data')),
    ).toBe('deadletter');
  });

  it('classifies EventRegistryError subclasses (isDlqEligible) as deadletter', () => {
    expect(
      classifyHandlerError(new TestRegistryError('unknown contract')),
    ).toBe('deadletter');
  });

  it('honors an explicit isDlqEligible=false flag on foreign errors', () => {
    const error = Object.assign(new Error('recoverable'), {
      isDlqEligible: false,
    });
    expect(classifyHandlerError(error)).toBe('retry');
  });

  it('honors an explicit isDlqEligible=true flag on foreign errors', () => {
    const error = Object.assign(new Error('fatal'), { isDlqEligible: true });
    expect(classifyHandlerError(error)).toBe('deadletter');
  });

  it('treats unknown failures as transient (retry)', () => {
    expect(classifyHandlerError(new Error('connection reset'))).toBe('retry');
    expect(classifyHandlerError('boom')).toBe('retry');
    expect(classifyHandlerError(undefined)).toBe('retry');
  });

  it('ignores a non-boolean isDlqEligible flag', () => {
    const error = Object.assign(new Error('odd'), { isDlqEligible: 'yes' });
    expect(classifyHandlerError(error)).toBe('retry');
  });
});
