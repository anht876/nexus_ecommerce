import { describe, expect, it } from 'vitest';
import { NotificationPermanentError } from '../consumer/error-classifier.js';
import {
  classifyEventLogError,
  describePersistError,
  extractPgErrorCode,
} from './event-log-error.js';

describe('extractPgErrorCode', () => {
  it('reads code from driverError (TypeORM QueryFailedError shape)', () => {
    const error = { driverError: { code: '22001' } };
    expect(extractPgErrorCode(error)).toBe('22001');
  });

  it('reads a direct code property (pg driver error)', () => {
    expect(extractPgErrorCode({ code: '23514' })).toBe('23514');
  });

  it('returns undefined for non-objects and missing codes', () => {
    expect(extractPgErrorCode('boom')).toBeUndefined();
    expect(extractPgErrorCode(null)).toBeUndefined();
    expect(extractPgErrorCode({})).toBeUndefined();
    expect(extractPgErrorCode({ code: 42 })).toBeUndefined();
  });
});

describe('classifyEventLogError', () => {
  it('dead-letters permanent data errors that can never succeed on retry', () => {
    for (const code of ['22001', '22003', '22P02', '23502', '23514']) {
      expect(classifyEventLogError({ driverError: { code } })).toBe(
        'deadletter',
      );
    }
  });

  it('retries transient database failures', () => {
    expect(classifyEventLogError(new Error('connect ECONNREFUSED'))).toBe(
      'retry',
    );
    expect(classifyEventLogError({ driverError: { code: '40001' } })).toBe(
      'retry',
    );
    expect(classifyEventLogError({ code: 'ETIMEDOUT' })).toBe('retry');
  });

  it('dead-letters application-level permanent errors via the shared classifier', () => {
    expect(
      classifyEventLogError(new NotificationPermanentError('bad data')),
    ).toBe('deadletter');
  });
});

describe('describePersistError', () => {
  it('never echoes raw database error text (may embed statement parameters)', () => {
    const queryFailed = Object.assign(
      new Error(
        `value too long for type character varying(200) -- query: INSERT INTO event_logs ... PARAMETERS: ["trace-secret","buyer@example.com"]`,
      ),
      { name: 'QueryFailedError', driverError: { code: '22001' } },
    );
    const described = describePersistError(queryFailed);
    expect(described).toBe('database error (sqlstate 22001)');
    expect(described).not.toContain('buyer@example.com');
    expect(described).not.toContain('PARAMETERS');
  });

  it('reduces a QueryFailedError without sqlstate to its name', () => {
    const queryFailed = Object.assign(
      new Error('query: INSERT ... PARAMETERS: ["sensitive@example.com"]'),
      { name: 'QueryFailedError' },
    );
    expect(describePersistError(queryFailed)).toBe('database query failed');
  });

  it('keeps driver-level connection messages, which carry no row data', () => {
    expect(describePersistError(new Error('connect ECONNREFUSED'))).toBe(
      'connect ECONNREFUSED',
    );
    expect(describePersistError('boom')).toBe('boom');
  });
});
