/**
 * Blacklisted sensitive field patterns that must NEVER appear in event payloads.
 * Messages containing these fields will be rejected at the producer level.
 */
export const FORBIDDEN_SENSITIVE_FIELD_PATTERNS = [
  /^password/i,
  /password$/i,
  /password_hash/i,
  /passwordHash/i,
  /^secret$/i,
  /^token$/i,
  /access_token/i,
  /accessToken/i,
  /refresh_token/i,
  /refreshToken/i,
  /reset_token/i,
  /resetToken/i,
  /reset_token_encrypted/i,
  /resetTokenEncrypted/i,
  /private_key/i,
  /privateKey/i,
  /card_number/i,
  /cardNumber/i,
  /^cvv$/i,
  /^cvc$/i,
  /^pin$/i,
  /identity_number_ciphertext/i,
  /identityNumberCiphertext/i,
] as const;

/**
 * Checks if a field name matches any forbidden sensitive pattern.
 */
export function isSensitiveFieldName(fieldName: string): boolean {
  return FORBIDDEN_SENSITIVE_FIELD_PATTERNS.some((pattern) =>
    pattern.test(fieldName),
  );
}
