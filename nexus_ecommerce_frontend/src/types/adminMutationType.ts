import type { Dispatch, SetStateAction } from "react";
import type { AdminRole, AdminUser } from "./adminType";
import type {
  AdminUserRecord,
  SystemUserRole,
  UserAccountStatus,
} from "./adminUiType";

type ModalState = {
  createForm: {
    name: string;
    email: string;
    phone: string;
    idCardNumber: string;
    address: string;
    dateOfBirth: string;
    gender: string;
    password: string;
  };
  setIsCreateModalOpen: Dispatch<SetStateAction<boolean>>;
  editingUser: AdminUserRecord | null;
  setEditingUser: Dispatch<SetStateAction<AdminUserRecord | null>>;
  editForm: {
    name: string;
    email: string;
    phone: string;
    idCardNumber: string;
    address: string;
    dateOfBirth: string;
    gender: string;
  };
  statusModalUser: AdminUserRecord | null;
  setStatusModalUser: Dispatch<SetStateAction<AdminUserRecord | null>>;
  newStatus: UserAccountStatus;
  passwordModalUser: AdminUserRecord | null;
  setPasswordModalUser: Dispatch<SetStateAction<AdminUserRecord | null>>;
  newPassword: string;
  roleModalUser: AdminUserRecord | null;
  setRoleModalUser: Dispatch<SetStateAction<AdminUserRecord | null>>;
  selectedRole: SystemUserRole;
  deleteModalUser: AdminUserRecord | null;
  setDeleteModalUser: Dispatch<SetStateAction<AdminUserRecord | null>>;
  createFieldErrors: Record<string, string>;
  setCreateFieldErrors: Dispatch<SetStateAction<Record<string, string>>>;
  editFieldErrors: Record<string, string>;
  setEditFieldErrors: Dispatch<SetStateAction<Record<string, string>>>;
};

export type UserMutationOptions = ModalState & {
  showError: (message: string) => void;
  setUsers: Dispatch<SetStateAction<AdminUserRecord[]>>;
  reloadUsers: () => void;
  showToast: (message: string) => void;
  mapAdminUser: (user: AdminUser) => AdminUserRecord;
  assignableRoles: AdminRole[];
  canChangeUserRole: (user: AdminUserRecord) => boolean;
  currentUserId?: string;
};
