import { formatDateTime } from "../lib/format";
import type { AdminPrivilege, AdminRole } from "../types/adminType";
import type {
  PrivilegePermission,
  SystemRoleDefinition,
} from "../types/adminUiType";

export function mapAdminRole(role: AdminRole): SystemRoleDefinition {
  return {
    id: role.id,
    name: role.name,
    roleKey: role.code,
    badgeColor: role.is_system
      ? "bg-slate-100 text-slate-700 border-slate-200"
      : "bg-indigo-50 text-indigo-700 border-indigo-200",
    description: role.description || "",
    userCount: null,
    isSystemDefault: role.is_system,
    permissions: role.privileges || [],
    updatedAt: formatDateTime(role.updated_at),
  };
}

export function mapAdminPrivilege(
  privilege: AdminPrivilege,
): PrivilegePermission {
  const [module = "system"] = privilege.code.split(".");
  return {
    key: privilege.code,
    name: privilege.code,
    description: privilege.description || "",
    module: module.toLowerCase() as PrivilegePermission["module"],
  };
}

export function isSystemRole(role: SystemRoleDefinition | null): boolean {
  return Boolean(role?.isSystemDefault);
}

export function validateRoleCode(code: string): string | null {
  if (!/^[A-Z][A-Z0-9_]{1,63}$/.test(code)) {
    return "Mã vai trò phải viết hoa, bắt đầu bằng chữ cái và chỉ gồm A-Z, 0-9, dấu gạch dưới.";
  }
  return null;
}

export function roleErrorMessage(error: unknown): string {
  const code = (error as { code?: string }).code;
  switch (code) {
    case "ROLE_CODE_ALREADY_EXISTS":
      return "Mã vai trò đã tồn tại. Vui lòng chọn mã khác.";
    case "PRIVILEGE_CODE_INVALID":
      return "Một hoặc nhiều quyền không còn hợp lệ. Vui lòng tải lại danh sách quyền.";
    case "SYSTEM_ROLE_PROTECTED":
      return "Vai trò hệ thống không thể xóa hoặc chỉnh sửa.";
    case "ROLE_IN_USE":
      return "Không thể xóa vai trò đang được gán cho người dùng.";
    case "ROLE_NOT_FOUND":
      return "Vai trò không còn tồn tại. Vui lòng tải lại danh sách.";
    default:
      return "Không thể hoàn tất thao tác với vai trò. Vui lòng thử lại.";
  }
}
