export const CHAT_MANUAL_DB_NAME = 'nexus_manual_chat';

const PLACEHOLDER_PATTERN =
  /YOUR_POSTGRES_PASSWORD|<your-password>|CHANGE_ME|PLACEHOLDER|GENERATE_/i;

/**
 * Use a dedicated Chat database. When CHAT_DATABASE_URL is absent or still a
 * template placeholder, derive host/credentials from COMMERCE_DATABASE_URL but
 * switch the database path. The URL is derived in memory and never written to
 * the shared .env file.
 */
export function resolveChatDatabaseUrl(
  env: {
    CHAT_DATABASE_URL?: string;
    COMMERCE_DATABASE_URL?: string;
  } = process.env,
): string {
  const configured = env.CHAT_DATABASE_URL;
  if (configured && !PLACEHOLDER_PATTERN.test(configured)) {
    return validatePostgresUrl(configured, 'CHAT_DATABASE_URL');
  }

  const commerceUrl = env.COMMERCE_DATABASE_URL;
  if (!commerceUrl || PLACEHOLDER_PATTERN.test(commerceUrl)) {
    throw new Error(
      `Set CHAT_DATABASE_URL or configure a valid COMMERCE_DATABASE_URL. Chat uses its own ${CHAT_MANUAL_DB_NAME} database and derives only the connection host/credentials when needed.`,
    );
  }

  const derived = new URL(
    validatePostgresUrl(commerceUrl, 'COMMERCE_DATABASE_URL'),
  );
  derived.pathname = `/${CHAT_MANUAL_DB_NAME}`;
  derived.searchParams.delete('schema');
  return derived.toString();
}

function validatePostgresUrl(value: string, name: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${name} must be a valid PostgreSQL URL.`);
  }
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error(`${name} must use postgres:// or postgresql://.`);
  }
  return url.toString();
}
