import type { MessageOutcome } from '@nexus/rabbitmq';
import { classifyHandlerError } from '../consumer/error-classifier.js';

/**
 * PostgreSQL error codes that can never succeed on redelivery (value too
 * long, invalid text representation, not-null / check violations...). Rows
 * hitting these are dead-lettered instead of retried; every other failure
 * (connection loss, timeouts, locks) is treated as transient and retried.
 */
const PERMANENT_PG_CODES = new Set([
  '22001', // string_data_right_truncation
  '22003', // numeric_value_out_of_range
  '22P02', // invalid_text_representation
  '23502', // not_null_violation
  '23514', // check_violation
]);

interface PgErrorLike {
  readonly code?: unknown;
  readonly driverError?: { code?: unknown };
}

export function extractPgErrorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const candidate = error as PgErrorLike;
  const code = candidate.driverError?.code ?? candidate.code;
  return typeof code === 'string' ? code : undefined;
}

/**
 * Classifies an event-log persistence failure: permanent data errors go to
 * the DLQ of the event-log queue, everything else is retried there. A log
 * write failure is never acked-and-dropped.
 */
export function classifyEventLogError(error: unknown): MessageOutcome {
  const code = extractPgErrorCode(error);
  if (code && PERMANENT_PG_CODES.has(code)) return 'deadletter';
  return classifyHandlerError(error);
}

/**
 * Safe one-line description of a persistence error for application logs.
 *
 * Raw database error messages are NEVER logged: TypeORM QueryFailedError
 * messages embed the failed statement and its bind parameters, which could
 * carry sensitive values. Database errors are reduced to their SQLSTATE
 * code / error name; only non-database errors (connection refused, timeouts)
 * keep their message, which is driver-generated and contains no row data.
 */
export function describePersistError(error: unknown): string {
  const code = extractPgErrorCode(error);
  if (code) return `database error (sqlstate ${code})`;
  if (error instanceof Error && error.name === 'QueryFailedError') {
    return 'database query failed';
  }
  if (error instanceof Error) return error.message;
  return String(error);
}
