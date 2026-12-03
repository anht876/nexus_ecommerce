import type {
  AdminUserRecord,
  SystemUserRole,
  UserAccountStatus,
} from "../types/adminUiType";
import type { AdminRole, AdminUser } from "../types/adminType";
import { formatDateTime, toDateInputValue } from "../lib/format";

export function mapAdminUser(
  user: AdminUser,
  preferredRole?: SystemUserRole,
): AdminUserRecord {
  const role =
    preferredRole && user.roles?.includes(preferredRole)
      ? preferredRole
      : user.roles?.[0] || "BUYER";

  return {
    id: user.id,
    code: user.id,
    name: user.fullName,
    email: user.email,
    phone: user.phone || "",
    role: role as SystemUserRole,
    roles: user.roles?.length ? user.roles : ["BUYER"],
    roleTitle: role,
    status: (user.status || "ACTIVE") as UserAccountStatus,
    reputationScore: 0,
    reputationTier: "Chưa cập nhật",
    kycStatus: "UNVERIFIED",
    idCardNumber: user.identityNumber,
    is2FAEnabled: false,
    totalOrders: 0,
    totalSpent: 0,
    disputesCount: 0,
    joinedDate: formatDateTime(user.createdAt),
    lastActive: formatDateTime(user.lastLoginAt),
    lastLoginIp: "",
    address: user.address,
    dateOfBirth: toDateInputValue(user.dateOfBirth),
    gender: user.gender as AdminUserRecord["gender"],
  };
}

export function getRoleId(roles: AdminRole[], role: SystemUserRole) {
  return roles.find((item) => item.code === role)?.id || null;
}

export function isAssignableRole(role: AdminRole) {
  return role.code === "BUYER" || role.code === "SELLER";
}

export const assignableRoleDetails: Record<
  string,
  { title: string; desc: string }
> = {
  BUYER: {
    title: "Người mua hàng",
    desc: "Có thể tìm kiếm, mua sắm, tham gia đấu giá tiêu chuẩn",
  },
  SELLER: {
    title: "Người bán hàng",
    desc: "Mở gian hàng, đăng bán sản phẩm và tạo phiên đấu giá",
  },
};

export function getRoleBadge(role: SystemUserRole) {
  switch (role) {
    case "ADMIN":
      return {
        label: "Quản trị viên",
        color: "bg-indigo-50 text-indigo-700 border-indigo-200",
      };
    case "SUPPORT_STAFF":
      return {
        label: "Hỗ trợ khách hàng",
        color: "bg-sky-50 text-sky-700 border-sky-200",
      };
    case "USER":
      return {
        label: "Người dùng",
        color: "bg-amber-50 text-amber-700 border-amber-200",
      };
    case "SELLER":
      return {
        label: "Người bán hàng",
        color: "bg-purple-50 text-purple-700 border-purple-200",
      };
    case "BUYER":
    default:
      return {
        label: "Người mua hàng",
        color: "bg-slate-100 text-slate-700 border-slate-200",
      };
  }
}

export function getStatusBadge(status: UserAccountStatus) {
  switch (status) {
    case "ACTIVE":
      return {
        label: "Hoạt động",
        color: "bg-emerald-50 text-emerald-700 border-emerald-200",
        dot: "bg-emerald-500",
      };
    case "SUSPENDED":
      return {
        label: "Tạm khóa",
        color: "bg-amber-50 text-amber-700 border-amber-200",
        dot: "bg-amber-500",
      };
    case "BANNED":
      return {
        label: "Đã khóa",
        color: "bg-rose-50 text-rose-700 border-rose-200",
        dot: "bg-rose-500",
      };
    case "PENDING_KYC":
      return {
        label: "Chờ duyệt CCCD",
        color: "bg-sky-50 text-sky-700 border-sky-200",
        dot: "bg-sky-500",
      };
    case "DELETED":
      return {
        label: "Đã xóa",
        color: "bg-gray-100 text-gray-600 border-gray-300",
        dot: "bg-gray-400",
      };
    default:
      return {
        label: status,
        color: "bg-slate-100 text-slate-700 border-slate-200",
        dot: "bg-slate-400",
      };
  }
}
