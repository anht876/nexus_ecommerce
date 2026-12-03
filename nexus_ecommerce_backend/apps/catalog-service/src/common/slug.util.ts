/**
 * Normalise text → URL-safe slug.
 * Handles Vietnamese "đ" which NFD does NOT decompose (unlike ệ → e + diacritic).
 */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/đ/g, 'd') // U+0111 — NOT handled by \p{Diacritic}
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
}
