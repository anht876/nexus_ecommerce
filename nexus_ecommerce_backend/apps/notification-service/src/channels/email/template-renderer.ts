import Handlebars from 'handlebars';

/**
 * Handlebars rendering core (NEB-75), pure and DB-free so it is fully
 * unit-testable:
 * - {{var}} auto-escapes HTML (XSS defense); templates containing {{{raw}}}
 *   or {{&raw}} are REJECTED at compile time (stored-XSS guard — no template
 *   may inject unescaped content);
 * - every required variable must be present and non-empty (after trim), else
 *   rendering fails with TEMPLATE_VARS_MISSING;
 * - a plain-text fallback is derived by stripping tags from the rendered
 *   HTML (SendGrid sends both text/plain and text/html parts).
 */

export type TemplateFailureCode =
  'TEMPLATE_NOT_FOUND' | 'TEMPLATE_VARS_MISSING' | 'TEMPLATE_RENDER_FAILED';

export class TemplateRenderError extends Error {
  constructor(
    public readonly code: TemplateFailureCode,
    /** Variable names that were missing (TEMPLATE_VARS_MISSING only). */
    public readonly missingVars: readonly string[],
    message: string,
  ) {
    super(message);
    this.name = 'TemplateRenderError';
  }
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const RAW_MUSTACHE_PATTERN = /\{\{\{|\{\{&/;

/**
 * Validates required vars and renders subject + body. Throws
 * TemplateRenderError with the normalized codes above; never throws raw
 * Handlebars errors upward.
 */
export function renderTemplate(input: {
  subjectTemplate: string;
  bodyTemplate: string;
  requiredVars: readonly string[];
  vars: Readonly<Record<string, unknown>>;
}): RenderedEmail {
  if (
    RAW_MUSTACHE_PATTERN.test(input.subjectTemplate) ||
    RAW_MUSTACHE_PATTERN.test(input.bodyTemplate)
  ) {
    throw new TemplateRenderError(
      'TEMPLATE_RENDER_FAILED',
      [],
      'Template uses unescaped {{{raw}}} syntax; only escaped {{var}} is allowed.',
    );
  }

  const missing = input.requiredVars.filter((name) => {
    const value = input.vars[name];
    return value === undefined || value === null || String(value).trim() === '';
  });
  if (missing.length > 0) {
    throw new TemplateRenderError(
      'TEMPLATE_VARS_MISSING',
      missing,
      `Missing required template variables: ${missing.join(', ')}.`,
    );
  }

  try {
    const subject = Handlebars.compile(input.subjectTemplate, {
      noEscape: false,
      strict: false,
    })(input.vars);
    const html = Handlebars.compile(input.bodyTemplate, {
      noEscape: false,
      strict: false,
    })(input.vars);
    return { subject, html, text: htmlToText(html) };
  } catch {
    // Handlebars parse/runtime errors: permanent, message not propagated
    // (it may quote template content).
    throw new TemplateRenderError(
      'TEMPLATE_RENDER_FAILED',
      [],
      'Template failed to compile or render.',
    );
  }
}

/**
 * Derives the text/plain part from rendered HTML: drops script/style blocks,
 * replaces block-level endings with newlines, strips remaining tags and
 * decodes the entities Handlebars escaping produces.
 */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*(script|style)[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(br|\/p|\/div|\/h[1-6]|\/li|\/tr)\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .split('\n')
    .map((line) => line.trim())
    .join('\n')
    .trim();
}
