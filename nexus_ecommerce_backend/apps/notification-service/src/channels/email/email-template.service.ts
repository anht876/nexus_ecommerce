import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import {
  renderTemplate,
  TemplateRenderError,
  type RenderedEmail,
} from './template-renderer.js';

/**
 * Template lookup + rendering (NEB-75).
 *
 * Resolution order for a notification type:
 * 1. highest ACTIVE version of (template_key = type, locale = requested);
 * 2. highest ACTIVE version of (template_key = type, locale = default);
 * 3. the seeded GENERIC fallback with the same locale cascade.
 * Nothing found -> permanent TEMPLATE_NOT_FOUND.
 *
 * The default locale comes from EMAIL_DEFAULT_LOCALE (fallback 'vi'). SRS
 * requires vi + en support but does not define where a user's locale lives;
 * until it does, every email renders in the default locale (accepted gap).
 */

export const GENERIC_TEMPLATE_KEY = 'GENERIC';
export const DEFAULT_EMAIL_LOCALE = 'vi';
export const SUPPORTED_EMAIL_LOCALES = ['vi', 'en'] as const;

interface TemplateRow {
  template_key: string;
  version: number;
  locale: string;
  subject: string;
  body: string;
  required_vars: string[];
}

export interface RenderedTemplate extends RenderedEmail {
  templateKey: string;
  version: number;
  locale: string;
}

@Injectable()
export class EmailTemplateService {
  constructor(
    private readonly db: DataSource,
    private readonly config: ConfigService,
  ) {}

  defaultLocale(): string {
    const configured = this.config.get<string>('EMAIL_DEFAULT_LOCALE');
    return configured &&
      (SUPPORTED_EMAIL_LOCALES as readonly string[]).includes(configured)
      ? configured
      : DEFAULT_EMAIL_LOCALE;
  }

  /**
   * Renders the email for a notification type. Throws TemplateRenderError
   * (TEMPLATE_NOT_FOUND | TEMPLATE_VARS_MISSING | TEMPLATE_RENDER_FAILED);
   * all are permanent delivery failures.
   */
  async render(
    notificationType: string,
    vars: Readonly<Record<string, unknown>>,
    locale?: string,
  ): Promise<RenderedTemplate> {
    const wanted =
      locale && (SUPPORTED_EMAIL_LOCALES as readonly string[]).includes(locale)
        ? locale
        : this.defaultLocale();
    const fallback = this.defaultLocale();

    const row =
      (await this.findTemplate(notificationType, wanted)) ??
      (wanted !== fallback
        ? await this.findTemplate(notificationType, fallback)
        : null) ??
      (await this.findTemplate(GENERIC_TEMPLATE_KEY, wanted)) ??
      (await this.findTemplate(GENERIC_TEMPLATE_KEY, fallback));
    if (!row) {
      throw new TemplateRenderError(
        'TEMPLATE_NOT_FOUND',
        [],
        `No active email template for type ${notificationType}.`,
      );
    }

    const rendered = renderTemplate({
      subjectTemplate: row.subject,
      bodyTemplate: row.body,
      requiredVars: row.required_vars ?? [],
      vars,
    });
    return {
      ...rendered,
      templateKey: row.template_key,
      version: row.version,
      locale: row.locale,
    };
  }

  /** Highest active version of one (key, locale) pair, or null. */
  private async findTemplate(
    templateKey: string,
    locale: string,
  ): Promise<TemplateRow | null> {
    const rows = (await this.db.query(
      `SELECT template_key, version, locale, subject, body, required_vars
       FROM email_templates
       WHERE template_key = $1 AND locale = $2 AND is_active
       ORDER BY version DESC
       LIMIT 1`,
      [templateKey, locale],
    )) as TemplateRow[];
    return rows[0] ?? null;
  }
}
