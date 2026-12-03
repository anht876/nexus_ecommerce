/**
 * Placeholder rendering for notification titles and bodies (NEB-73).
 *
 * Templates use {field} placeholders resolved from the ALREADY VALIDATED event
 * payload (the rule's real v1 schema): ids, decimal strings, ISO timestamps.
 * Values are substituted as-is — money stays a string, never a float. Any
 * non-scalar value (object, array, null) or missing field renders as an empty
 * string; placeholders are never left unresolved in persisted content.
 *
 * Sensitive data: rule templates may only reference non-sensitive payload
 * fields (no emails, phones, addresses); the rendered title/content is stored
 * in the notifications table and must stay free of PII.
 */

/** notifications.title column width (migration AddNotificationRulesAndHistory). */
export const NOTIFICATION_TITLE_MAX_LENGTH = 200;

const PLACEHOLDER_PATTERN = /\{([A-Za-z0-9_]+)\}/g;

function isRenderableScalar(value: unknown): boolean {
  return (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'bigint' ||
    typeof value === 'boolean'
  );
}

/** Replaces every {field} with its payload value ('' when not renderable). */
export function renderNotificationTemplate(
  template: string,
  payload: Readonly<Record<string, unknown>>,
): string {
  return template.replace(PLACEHOLDER_PATTERN, (_match, key: string) => {
    const value = payload[key];
    return isRenderableScalar(value) ? String(value) : '';
  });
}

/** Renders a title and truncates it to the persisted column width. */
export function renderNotificationTitle(
  template: string,
  payload: Readonly<Record<string, unknown>>,
): string {
  return renderNotificationTemplate(template, payload).slice(
    0,
    NOTIFICATION_TITLE_MAX_LENGTH,
  );
}

/** Placeholder names used by a template (config validation in unit tests). */
export function templatePlaceholders(template: string): string[] {
  const names: string[] = [];
  for (const match of template.matchAll(PLACEHOLDER_PATTERN)) {
    const name = match[1];
    if (name !== undefined && !names.includes(name)) names.push(name);
  }
  return names;
}
