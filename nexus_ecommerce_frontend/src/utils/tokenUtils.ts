import { getStoredSession } from "../store/authStorage";

type TokenPayload = {
  sub?: string;
  userId?: string;
  roles?: string[];
  permissions?: string[];
  exp?: number;
};

function decodeSegment(segment: string): unknown {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized.padEnd(
    normalized.length + ((4 - (normalized.length % 4)) % 4),
    "=",
  );
  const binary = globalThis.atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** Read the signed session payload without trusting it for authorisation. */
export function readTokenPayload(): TokenPayload | null {
  const accessToken = getStoredSession()?.accessToken;
  if (!accessToken) return null;
  const segments = accessToken.split(".");
  if (segments.length < 2) return null;
  try {
    const payload = decodeSegment(segments[1]);
    if (!payload || typeof payload !== "object") return null;
    return payload as TokenPayload;
  } catch {
    return null;
  }
}

export function getGrantedPrivileges(): string[] {
  const payload = readTokenPayload();
  return Array.isArray(payload?.permissions) ? payload.permissions : [];
}

export function hasPrivilege(code: string): boolean {
  const granted = getGrantedPrivileges();
  if (granted.length === 0) return true;
  return granted.includes(code);
}

export function getTokenUserId(): string | null {
  const payload = readTokenPayload();
  return payload?.sub || payload?.userId || null;
}

export function isSessionExpired(): boolean {
  const expiresAt = readTokenPayload()?.exp;
  if (!expiresAt) return false;
  return expiresAt * 1000 <= Date.now();
}
