import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import {
  DEFAULT_EMAIL_LOCALE,
  EmailTemplateService,
  GENERIC_TEMPLATE_KEY,
} from './email-template.service.js';
import { TemplateRenderError } from './template-renderer.js';

interface TemplateRow {
  template_key: string;
  version: number;
  locale: string;
  subject: string;
  body: string;
  required_vars: string[];
}

function row(overrides: Partial<TemplateRow> = {}): TemplateRow {
  return {
    template_key: 'AUCTION_ACTIVITY',
    version: 1,
    locale: 'vi',
    subject: '{{title}}',
    body: '<p>{{content}}</p>',
    required_vars: ['content'],
    ...overrides,
  };
}

function build(options: { rows?: TemplateRow[]; locale?: string }): {
  service: EmailTemplateService;
  queries: unknown[][];
} {
  const queries: unknown[][] = [];
  const rows = options.rows ?? [];
  const db = {
    query: vi.fn(async (sql: string, params: unknown[]) => {
      queries.push(params);
      // params: [template_key, locale] — newest version first (SQL orders).
      return rows
        .filter(
          (templateRow) =>
            templateRow.template_key === params[0] &&
            templateRow.locale === params[1],
        )
        .sort((a, b) => b.version - a.version)
        .slice(0, 1);
    }),
  } as unknown as DataSource;
  const config = {
    get: (key: string) =>
      key === 'EMAIL_DEFAULT_LOCALE' ? options.locale : undefined,
  } as unknown as ConfigService;
  return { service: new EmailTemplateService(db, config), queries };
}

const VARS = { title: 'Outbid', content: 'You were outbid', type: 'X' };

describe('EmailTemplateService.render', () => {
  it('uses the highest ACTIVE version of the exact (type, locale) match', async () => {
    const { service, queries } = build({
      rows: [
        row({ version: 1, subject: 'v1 {{title}}' }),
        row({ version: 2, subject: 'v2 {{title}}' }),
      ],
      locale: 'vi',
    });
    const rendered = await service.render('AUCTION_ACTIVITY', VARS);
    expect(rendered.subject).toBe('v2 Outbid');
    expect(rendered.version).toBe(2);
    expect(rendered.locale).toBe('vi');
    expect(rendered.templateKey).toBe('AUCTION_ACTIVITY');
    expect(queries[0]).toEqual(['AUCTION_ACTIVITY', 'vi']);
  });

  it('falls back to the default locale, then to GENERIC', async () => {
    const { service } = build({
      rows: [row({ template_key: GENERIC_TEMPLATE_KEY, locale: 'en' })],
      locale: 'vi',
    });
    // AUCTION_ACTIVITY/vi -> miss, AUCTION_ACTIVITY/en(=fallback? no, fallback
    // is vi) -> GENERIC/vi miss -> GENERIC/en hit.
    const rendered = await service.render('AUCTION_ACTIVITY', VARS, 'en');
    expect(rendered.templateKey).toBe(GENERIC_TEMPLATE_KEY);
    expect(rendered.locale).toBe('en');
  });

  it('renders in the requested supported locale', async () => {
    const { service } = build({
      rows: [row({ locale: 'en', subject: 'EN {{title}}' })],
      locale: 'vi',
    });
    const rendered = await service.render('AUCTION_ACTIVITY', VARS, 'en');
    expect(rendered.subject).toBe('EN Outbid');
  });

  it('ignores unsupported locales and uses the default', async () => {
    const { service } = build({ rows: [row()], locale: 'vi' });
    await service.render('AUCTION_ACTIVITY', VARS, 'de');
    expect(service.defaultLocale()).toBe(DEFAULT_EMAIL_LOCALE);
  });

  it('throws TEMPLATE_NOT_FOUND when nothing matches', async () => {
    const { service } = build({ rows: [], locale: 'vi' });
    await expect(service.render('UNKNOWN_TYPE', VARS)).rejects.toMatchObject({
      code: 'TEMPLATE_NOT_FOUND',
    });
    await expect(service.render('UNKNOWN_TYPE', VARS)).rejects.toBeInstanceOf(
      TemplateRenderError,
    );
  });

  it('propagates TEMPLATE_VARS_MISSING from the renderer', async () => {
    const { service } = build({ rows: [row()], locale: 'vi' });
    await expect(
      service.render('AUCTION_ACTIVITY', { title: 't' }),
    ).rejects.toMatchObject({
      code: 'TEMPLATE_VARS_MISSING',
      missingVars: ['content'],
    });
  });
});

describe('EmailTemplateService.defaultLocale', () => {
  it('defaults to vi and validates EMAIL_DEFAULT_LOCALE', () => {
    expect(build({ locale: undefined }).service.defaultLocale()).toBe('vi');
    expect(build({ locale: 'en' }).service.defaultLocale()).toBe('en');
    expect(build({ locale: 'de' }).service.defaultLocale()).toBe('vi');
  });
});
