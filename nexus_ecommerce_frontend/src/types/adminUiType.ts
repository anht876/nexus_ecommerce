export type SystemUserRole = string;

export type UserAccountStatus =
  "ACTIVE" | "SUSPENDED" | "BANNED" | "PENDING_KYC" | "DELETED";

export interface AdminUserRecord {
  id: string;
  code: string;
  name: string;
  email: string;
  phone: string;
  role: SystemUserRole;
  roles: SystemUserRole[];
  roleTitle: string;
  status: UserAccountStatus;
  reputationScore: number;
  reputationTier: string;
  kycStatus: "UNVERIFIED" | "PENDING" | "VERIFIED" | "REJECTED";
  idCardNumber?: string;
  is2FAEnabled: boolean;
  totalOrders: number;
  totalSpent: number;
  sellerShopName?: string;
  sellerRating?: number;
  disputesCount: number;
  joinedDate: string;
  lastActive: string;
  lastLoginIp: string;
  suspensionReason?: string;
  suspensionEnd?: string;
  isDeleted?: boolean;
  deletedAt?: string;
  address?: string;
  dateOfBirth?: string;
  gender?: "MALE" | "FEMALE" | "OTHER" | "UNSPECIFIED";
  avatar?: string;
}

export interface PrivilegePermission {
  key: string;
  name: string;
  description: string;
  module:
    | "users"
    | "roles"
    | "catalog"
    | "auctions"
    | "finance"
    | "disputes"
    | "system";
}

export interface SystemRoleDefinition {
  id: string;
  name: string;
  roleKey: SystemUserRole;
  badgeColor: string;
  description: string;
  userCount: number | null;
  isSystemDefault: boolean;
  permissions: string[];
  updatedAt: string;
  assignedUsers?: string[];
}

export interface RoleAuditLogRecord {
  id: string;
  timestamp: string;
  actorName: string;
  actorEmail: string;
  action: string;
  target: string;
  details: string;
  ipAddress: string;
}
