import { describe, expect, it } from 'vitest';
import { CHAT_MANUAL_DB_NAME, resolveChatDatabaseUrl } from './database-url.js';

describe('resolveChatDatabaseUrl', () => {
  it('uses an explicit Chat database URL when configured', () => {
    expect(
      resolveChatDatabaseUrl({
        CHAT_DATABASE_URL:
          'postgresql://nexus:secret@localhost:5432/nexus_manual_chat',
        COMMERCE_DATABASE_URL:
          'postgresql://nexus:secret@localhost:5432/nexus_manual_commerce',
      }),
    ).toContain('/nexus_manual_chat');
  });

  it('derives a separate Chat database using Commerce connection credentials when the template is a placeholder', () => {
    const result = resolveChatDatabaseUrl({
      CHAT_DATABASE_URL:
        'postgresql://postgres:YOUR_POSTGRES_PASSWORD@localhost:5432/nexus_manual_chat',
      COMMERCE_DATABASE_URL:
        'postgresql://nexus:secret@localhost:5432/nexus_manual_commerce?schema=public',
    });
    const parsed = new URL(result);
    expect(parsed.pathname).toBe(`/${CHAT_MANUAL_DB_NAME}`);
    expect(parsed.username).toBe('nexus');
    expect(parsed.password).toBe('secret');
    expect(parsed.searchParams.has('schema')).toBe(false);
  });

  it('rejects missing and placeholder credentials instead of silently using a fake password', () => {
    expect(() =>
      resolveChatDatabaseUrl({
        CHAT_DATABASE_URL:
          'postgresql://postgres:YOUR_POSTGRES_PASSWORD@localhost:5432/nexus_manual_chat',
        COMMERCE_DATABASE_URL:
          'postgresql://postgres:YOUR_POSTGRES_PASSWORD@localhost:5432/nexus_manual_commerce',
      }),
    ).toThrow(
      /Set CHAT_DATABASE_URL or configure a valid COMMERCE_DATABASE_URL/,
    );
  });

  it('rejects non-PostgreSQL explicit URLs', () => {
    expect(() =>
      resolveChatDatabaseUrl({
        CHAT_DATABASE_URL: 'mysql://localhost/nexus_manual_chat',
        COMMERCE_DATABASE_URL: undefined,
      }),
    ).toThrow(/must use postgres/);
  });
});
