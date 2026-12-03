export type PasswordResetRequestResult = {
  message: string;
  development?: {
    resetToken: string;
    expiresInMinutes: number;
  };
};

export type StoredUser = {
  id: string;
  email: string;
  fullName?: string;
  roles?: string[];
  permissions?: string[];
};

export interface StoredSession {
  storage: Storage;
  accessToken: string;
  refreshToken: string | null;
}

export type LoginResult = {
  accessToken: string;
  refreshToken: string;
  tokenType: string;
  expiresIn: number;
  user: StoredUser;
};

export type RegisterInput = {
  email: string;
  phone: string;
  fullName: string;
  identityNumber: string;
  gender: ProfileGender;
  address: string;
  dateOfBirth: string;
  password: string;
  deviceInfo?: string;
};

export type ProfileGender = "MALE" | "FEMALE" | "OTHER" | "UNSPECIFIED";

export type UserProfile = {
  id: string;
  email: string;
  phone?: string;
  fullName: string;
  identityNumber?: string;
  gender: ProfileGender;
  address: string;
  dateOfBirth: string;
  status?: string;
  roles?: string[];
  lastLoginAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
};

export type ReputationSummary = {
  userId: string;
  fullName: string;
  score: number;
  trustLevel: string;
  transactionSummary: {
    total: number;
    successful: number;
    failed: number;
    successfulAuctions: number;
    failedAuctions: number;
  };
  updatedAt: string | null;
};

export type ReputationRating = {
  id: string;
  transaction_type: string;
  score: number;
  comment: string | null;
  submitted_at: string;
  rater_name: string;
};

export type ReputationRatings = {
  items: ReputationRating[];
  pagination: { page: number; limit: number; total: number };
  averageScore: number | null;
  empty: boolean;
};

export type UserAddress = {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  addressLine1: string;
  addressLine2: string | null;
  ward: string | null;
  district: string | null;
  province: string;
  postalCode: string | null;
  countryCode: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AddressInput = Omit<UserAddress, "id" | "createdAt" | "updatedAt">;
export type AddressUpdateInput = Partial<AddressInput>;
export type AddressRequestInput = Omit<
  AddressInput,
  "addressLine2" | "ward" | "district" | "postalCode"
> & {
  addressLine2?: string;
  ward?: string;
  district?: string;
  postalCode?: string;
};

export type UserSession = {
  id: string;
  deviceInfo: string | null;
  ipAddress: string | null;
  activeMode: "BUYER" | "SELLER" | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
  revokedAt: string | null;
  status: "ACTIVE" | "REVOKED" | "EXPIRED" | "IDLE_TIMEOUT";
  isCurrent: boolean;
  canRevoke: boolean;
};

export type AccountMode = {
  userId: string;
  sessionId: string;
  activeMode: "BUYER" | "SELLER" | null;
  availableModes: Array<"BUYER" | "SELLER">;
  canSwitchMode: boolean;
};

export type SellerUpgradeRequest = {
  id: string;
  shopName: string;
  shopDescription: string | null;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  submittedAt: string;
  reviewedAt: string | null;
  decisionReason: string | null;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ReputationHistory = {
  items: Array<{
    scoreBefore: number | null;
    scoreAfter: number;
    delta: number;
    trustLevelBefore: string | null;
    trustLevelAfter: string;
    sourceType: string;
    reason: string | null;
    occurredAt: string;
  }>;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
  empty: boolean;
};

export type ReputationBadges = {
  userId: string;
  configured: boolean;
  items: Array<{ code: string; name: string; description: string }>;
  total: number;
  empty: boolean;
  message?: string;
};

export type ReputationEligibility = {
  userId: string;
  action: string;
  eligible: boolean;
  score: number;
  trustLevel: string;
  enforcementEnabled: boolean;
  reason: string | null;
  minimumRequiredScore?: number | null;
  restrictions?: Array<{
    id: string;
    penaltyType: string;
    restrictionUntil: string | null;
  }>;
};

export type ReputationPrivileges = {
  userId: string;
  score: number;
  trustLevel: string;
  enforcementEnabled: boolean;
  policyThresholds: { minReputationToBid: number; minReputationToSell: number };
  eligibleActions: Record<
    string,
    {
      eligible: boolean;
      reason: string | null;
      minimumRequiredScore: number | null;
      restrictions: unknown[];
    }
  >;
  transactionLimits: unknown;
  transactionLimitsConfigured: boolean;
};

export type UpdateProfileInput = Pick<
  UserProfile,
  "fullName" | "email" | "gender" | "address" | "dateOfBirth"
>;

export type RegisterResult = {
  user: StoredUser;
  message: string;
};
