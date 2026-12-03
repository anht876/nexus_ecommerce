import type { ApiError } from "../types/apiType";

const FIELD_ALIASES: Record<string, string[]> = {
  name: ["name", "productName", "fullName", "roleName"],
  email: ["email", "emailAddress"],
  phone: ["phone", "phoneNumber"],
  idCardNumber: ["idCardNumber", "identityNumber", "identityNo", "cccd"],
  skuCode: ["sku", "skuCode", "code"],
  categoryId: ["category", "categoryId"],
  price: ["price", "amount"],
};

const TECHNICAL_ERROR_RE =
  /backend|frontend|\bapi\b|endpoint|database|\bsql\b|exception|stack trace|payload|\b5\d\d\b|uuid/i;

export function getFriendlyErrorMessage(
  error: unknown,
  fallback: string,
): string {
  const message = error instanceof Error ? error.message : "";
  return message && !TECHNICAL_ERROR_RE.test(message) ? message : fallback;
}

export function getApiErrorMessage(error: unknown, fallback: string): string {
  return getFriendlyErrorMessage(error, fallback);
}

export function getApiFieldErrors(error: unknown): Record<string, string> {
  const details = (error as ApiError)?.details;
  if (!details || typeof details !== "object") return {};

  const fields =
    typeof details.fields === "object" && details.fields !== null
      ? details.fields
      : details;
  const result: Record<string, string> = {};

  Object.entries(fields as Record<string, unknown>).forEach(([key, value]) => {
    const message = Array.isArray(value) ? value[0] : value;
    if (typeof message !== "string") return;
    const field = Object.entries(FIELD_ALIASES).find(([, aliases]) =>
      aliases.some((alias) => alias.toLowerCase() === key.toLowerCase()),
    )?.[0];
    if (field) result[field] = message;
  });

  return result;
}
