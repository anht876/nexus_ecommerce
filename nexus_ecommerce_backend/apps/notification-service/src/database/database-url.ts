/**
 * Database URL resolution for the Notification Service.
 *
 * No credentials are ever invented here: an explicit NOTIFICATION_DATABASE_URL
 * wins; otherwise a URL is derived from COMMERCE_DATABASE_URL by swapping the
 * database name (its user/password/host are reused as configured). When
 * neither variable holds a valid postgres URL, resolution fails fast with a
 * clear error instead of silently falling back to defaults.
 */

export const NOTIFICATION_MANUAL_DB_NAME = 'nexus_manual_notification';
export const NOTIFICATION_TEST_DB_NAME = 'nexus_test_notification';

export interface NotificationDatabaseEnv {
  readonly NOTIFICATION_DATABASE_URL?: string | undefined;
  readonly COMMERCE_DATABASE_URL?: string | undefined;
}

function isPostgresUrl(parsed: URL): boolean {
  return parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:';
}

/** Returns the URL unchanged when it is a valid postgres URL, else undefined. */
function validPgUrl(sourceUrl: string | undefined): string | undefined {
  if (!sourceUrl) return undefined;
  try {
    const parsed = new URL(sourceUrl);
    return isPostgresUrl(parsed) ? parsed.toString() : undefined;
  } catch {
    return undefined;
  }
}

function deriveUrl(
  sourceUrl: string | undefined,
  dbName: string,
): string | undefined {
  if (!sourceUrl) return undefined;
  try {
    const parsed = new URL(sourceUrl);
    if (!isPostgresUrl(parsed)) return undefined;
    parsed.pathname = `/${dbName}`;
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function missingConfigError(expectedDb: string): Error {
  return new Error(
    `Notification database URL is not configured: set NOTIFICATION_DATABASE_URL (or COMMERCE_DATABASE_URL to derive it) to a valid postgres:// URL pointing at "${expectedDb}". No default credentials are assumed.`,
  );
}

/** URL of the notification-service owned database (manual/dev by default). */
export function resolveNotificationDatabaseUrl(
  env: NotificationDatabaseEnv = {},
): string {
  const explicit = validPgUrl(env.NOTIFICATION_DATABASE_URL);
  if (explicit) return explicit;
  const derived = deriveUrl(
    env.COMMERCE_DATABASE_URL,
    NOTIFICATION_MANUAL_DB_NAME,
  );
  if (derived) return derived;
  throw missingConfigError(NOTIFICATION_MANUAL_DB_NAME);
}

/**
 * URL of the dedicated test database (nexus_test_notification). Never the
 * manual database: integration tests create and drop this one.
 */
export function resolveNotificationTestDatabaseUrl(
  env: NotificationDatabaseEnv = {},
): string {
  const derived =
    deriveUrl(env.NOTIFICATION_DATABASE_URL, NOTIFICATION_TEST_DB_NAME) ??
    deriveUrl(env.COMMERCE_DATABASE_URL, NOTIFICATION_TEST_DB_NAME);
  if (derived) return derived;
  throw missingConfigError(NOTIFICATION_TEST_DB_NAME);
}
