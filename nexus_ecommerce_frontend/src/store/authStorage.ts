import type {
  LoginResult,
  StoredSession,
  StoredUser,
  UserProfile,
} from "../types/authType";

export const ACCESS_TOKEN_KEY = "nexus_access_token";
export const REFRESH_TOKEN_KEY = "nexus_refresh_token";
const USER_KEY = "nexus_user";
const SELLER_ACCESS_KEY = "nexus_seller_access";

export type { StoredSession } from "../types/authType";

function getStorages(): Storage[] {
  try {
    return [globalThis.localStorage, globalThis.sessionStorage];
  } catch {
    return [];
  }
}

export function getStoredSession(): StoredSession | null {
  for (const storage of getStorages()) {
    try {
      const accessToken = storage.getItem(ACCESS_TOKEN_KEY);
      const refreshToken = storage.getItem(REFRESH_TOKEN_KEY);
      if (accessToken || refreshToken) {
        return {
          storage,
          accessToken: accessToken || "",
          refreshToken,
        };
      }
    } catch {
      // Continue when browser storage is unavailable.
    }
  }
  return null;
}

export function hasStoredSession(): boolean {
  return Boolean(getStoredSession()?.accessToken);
}

export function hasAdminAccess(): boolean {
  const roles = getStoredUser()?.roles || [];
  return roles.includes("ADMIN");
}

export function hasSellerAccess(): boolean {
  const user = getStoredUser();
  for (const storage of getStorages()) {
    try {
      if (storage.getItem(SELLER_ACCESS_KEY) === "true") return true;
    } catch {
      // Continue when browser storage is unavailable.
    }
  }
  return Boolean(
    user?.roles?.includes("SELLER") ||
    user?.permissions?.includes("PRODUCT.CREATE"),
  );
}

export function setSellerAccess(approved: boolean): void {
  for (const storage of getStorages()) {
    try {
      if (storage.getItem(ACCESS_TOKEN_KEY)) {
        storage.setItem(SELLER_ACCESS_KEY, String(approved));
      }
    } catch {
      // Continue when browser storage is unavailable.
    }
  }
}

export function hasSupportAccess(): boolean {
  const roles = getStoredUser()?.roles || [];
  return roles.includes("SUPPORT_STAFF") || roles.includes("ADMIN");
}

/** Support staff work only inside their console; the shop is not theirs to use. */
export function isSupportOnlyStaff(): boolean {
  const roles = getStoredUser()?.roles || [];
  return roles.includes("SUPPORT_STAFF") && !roles.includes("ADMIN");
}

export function getStoredUser(): StoredUser | null {
  for (const storage of getStorages()) {
    try {
      const rawUser = storage.getItem(USER_KEY);
      if (!rawUser) continue;
      const user = JSON.parse(rawUser) as Partial<StoredUser>;
      if (typeof user.id === "string" && typeof user.email === "string") {
        return {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          roles: user.roles,
          permissions: user.permissions,
        };
      }
    } catch {
      // Continue when browser storage contains invalid data.
    }
  }
  return null;
}

export function saveSession(result: LoginResult, rememberMe: boolean): boolean {
  try {
    const storages = getStorages();
    const storage = rememberMe ? storages[0] : storages[1];
    if (!storage) return false;
    for (const otherStorage of storages) {
      otherStorage.removeItem(ACCESS_TOKEN_KEY);
      otherStorage.removeItem(REFRESH_TOKEN_KEY);
      otherStorage.removeItem(USER_KEY);
      otherStorage.removeItem(SELLER_ACCESS_KEY);
    }
    storage.setItem(ACCESS_TOKEN_KEY, result.accessToken);
    storage.setItem(REFRESH_TOKEN_KEY, result.refreshToken);
    storage.setItem(USER_KEY, JSON.stringify(result.user));
    return hasStoredSession();
  } catch {
    return false;
  }
}

export function clearSession(): void {
  for (const storage of getStorages()) {
    try {
      storage.removeItem(ACCESS_TOKEN_KEY);
      storage.removeItem(REFRESH_TOKEN_KEY);
      storage.removeItem(USER_KEY);
      storage.removeItem(SELLER_ACCESS_KEY);
    } catch {
      // Ignore storage errors while ending the session.
    }
  }
}

export function updateStoredUser(profile: UserProfile | StoredUser): void {
  const storedUser: StoredUser = {
    id: profile.id,
    email: profile.email,
    fullName: profile.fullName,
    roles: "roles" in profile ? profile.roles : undefined,
    permissions: "permissions" in profile ? profile.permissions : undefined,
  };
  for (const storage of getStorages()) {
    try {
      if (storage.getItem(USER_KEY)) {
        storage.setItem(USER_KEY, JSON.stringify(storedUser));
      }
    } catch {
      // Keep the profile response usable when storage is unavailable.
    }
  }
}
