import { useState } from "react";
import type {
  AdminUserRecord,
  SystemUserRole,
  UserAccountStatus,
} from "../types/adminUiType";

export function useUserModalState() {
  const [detailUser, setDetailUser] = useState<AdminUserRecord | null>(null);
  const [detailUserId, setDetailUserId] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: "",
    email: "",
    phone: "",
    status: "ACTIVE" as UserAccountStatus,
    idCardNumber: "",
    address: "",
    dateOfBirth: "",
    gender: "UNSPECIFIED",
    password: "",
  });
  const [editingUser, setEditingUser] = useState<AdminUserRecord | null>(null);
  const [editForm, setEditForm] = useState({
    name: "",
    email: "",
    phone: "",
    idCardNumber: "",
    address: "",
    dateOfBirth: "",
    gender: "UNSPECIFIED",
  });
  const [statusModalUser, setStatusModalUser] =
    useState<AdminUserRecord | null>(null);
  const [newStatus, setNewStatus] = useState<UserAccountStatus>("ACTIVE");
  const [passwordModalUser, setPasswordModalUser] =
    useState<AdminUserRecord | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [copiedPassword, setCopiedPassword] = useState(false);
  const [roleModalUser, setRoleModalUser] = useState<AdminUserRecord | null>(
    null,
  );
  const [selectedRole, setSelectedRole] = useState<SystemUserRole>("BUYER");
  const [deleteModalUser, setDeleteModalUser] =
    useState<AdminUserRecord | null>(null);
  const [createFieldErrors, setCreateFieldErrors] = useState<
    Record<string, string>
  >({});
  const [editFieldErrors, setEditFieldErrors] = useState<
    Record<string, string>
  >({});

  return {
    detailUser,
    setDetailUser,
    detailUserId,
    setDetailUserId,
    detailLoading,
    setDetailLoading,
    detailError,
    setDetailError,
    isCreateModalOpen,
    setIsCreateModalOpen,
    createForm,
    setCreateForm,
    editingUser,
    setEditingUser,
    editForm,
    setEditForm,
    statusModalUser,
    setStatusModalUser,
    newStatus,
    setNewStatus,
    passwordModalUser,
    setPasswordModalUser,
    newPassword,
    setNewPassword,
    copiedPassword,
    setCopiedPassword,
    roleModalUser,
    setRoleModalUser,
    selectedRole,
    setSelectedRole,
    deleteModalUser,
    setDeleteModalUser,
    createFieldErrors,
    setCreateFieldErrors,
    editFieldErrors,
    setEditFieldErrors,
  };
}

export type UserModalState = ReturnType<typeof useUserModalState>;
