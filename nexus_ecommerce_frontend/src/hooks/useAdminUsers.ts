import { useEffect, useState } from "react";
import { useAdminUserQuery } from "./useAdminUserQuery";
import { useUserFilterState } from "./useUserFilterState";
import { useUserModalState } from "./useUserModalState";
import type { AdminUserRecord } from "../types/adminUiType";
import { getAdminUser, listAdminRoles } from "../api/adminApi";
import type { AdminRole } from "../types/adminType";
import { formatDateTime, toDateInputValue } from "../lib/format";
import { useUserMutations } from "./useUserMutations";
import { getStoredUser } from "../store/authStorage";
import { useToast } from "../components/ToastProvider";

import {
  assignableRoleDetails,
  getRoleBadge,
  getStatusBadge,
  isAssignableRole,
  mapAdminUser,
} from "../utils/adminUsersHelpers";

export function useAdminUsers() {
  const { success, error: showError } = useToast();
  const [adminRoles, setAdminRoles] = useState<AdminRole[]>([]);
  const storedUser = getStoredUser();
  const currentUserId = storedUser?.id;
  const currentUserRoles = storedUser?.roles ?? [];
  const canManageUserRoles =
    currentUserRoles.includes("ADMIN") &&
    !currentUserRoles.includes("SUPPORT_STAFF");
  const assignableRoles = adminRoles.filter(isAssignableRole);
  const canChangeUserRole = (user: AdminUserRecord) =>
    canManageUserRoles &&
    user.role !== "SUPPORT_STAFF" &&
    !user.isDeleted &&
    user.id !== currentUserId;
  const {
    searchQuery,
    setSearchQuery,
    roleFilter,
    setRoleFilter,
    statusFilter,
    setStatusFilter,
    sortBy,
    setSortBy,
    viewTab,
    setViewTab,
    currentPage,
    setCurrentPage,
    itemsPerPage,
    setItemsPerPage,
  } = useUserFilterState([]);
  const {
    users,
    setUsers,
    loading,
    loadError,
    totalPages,
    trashTotal,
    reloadUsers,
  } = useAdminUserQuery({
    searchQuery,
    roleFilter,
    statusFilter,
    viewTab,
    currentPage,
    itemsPerPage,
    sortBy,
  });
  const processedUsers = users;
  const paginatedUsers = users;
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    listAdminRoles()
      .then((result) => setAdminRoles(result.items))
      .catch(() => undefined);
  }, []);

  const {
    detailUser,
    setDetailUser,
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
    detailUserId,
    setDetailUserId,
    detailLoading,
    setDetailLoading,
    detailError,
    setDetailError,
  } = useUserModalState();

  const showToast = (message: string) => {
    success(message);
  };

  const generateRandomPassword = () => {
    const chars =
      "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";
    let result = "";
    for (let i = 0; i < 12; i += 1) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedPassword(true);
    setTimeout(() => setCopiedPassword(false), 2000);
  };

  const populateEditForm = (user: AdminUserRecord) => {
    setEditingUser(user);
    setEditForm({
      name: user.name,
      email: user.email,
      phone: user.phone,
      idCardNumber: user.idCardNumber || "",
      address: user.address || "",
      dateOfBirth: toDateInputValue(user.dateOfBirth),
      gender: user.gender || "UNSPECIFIED",
    });
  };

  const loadUserDetail = (userId: string) => {
    setDetailUserId(userId);
    setDetailLoading(true);
    setDetailError(null);
    getAdminUser(userId)
      .then((result) => setDetailUser(mapAdminUser(result)))
      .catch(() =>
        setDetailError("Không thể tải thông tin tài khoản. Vui lòng thử lại."),
      )
      .finally(() => setDetailLoading(false));
  };

  const openUserDetail = (user: AdminUserRecord) => {
    if (detailLoading) return;
    setDetailUser(user);
    loadUserDetail(user.id);
  };

  const openCreateModal = () => {
    setCreateForm((prev) => ({
      ...prev,
      password: generateRandomPassword(),
    }));
    setIsCreateModalOpen(true);
  };

  const openPasswordModal = (user: AdminUserRecord) => {
    setPasswordModalUser(user);
    setNewPassword(generateRandomPassword());
  };

  const openStatusModal = (user: AdminUserRecord) => {
    setStatusModalUser(user);
    setNewStatus(user.status);
  };

  const openDeleteModal = (user: AdminUserRecord) => {
    setDeleteModalUser(user);
  };

  const openRoleModal = (user: AdminUserRecord) => {
    setRoleModalUser(user);
    setSelectedRole(
      assignableRoles.some((role) => role.code === user.role)
        ? user.role
        : "BUYER",
    );
  };

  const openUserEdit = (user: AdminUserRecord) => {
    getAdminUser(user.id)
      .then((result) => populateEditForm(mapAdminUser(result)))
      .catch(() => {
        populateEditForm(user);
        showError("Không thể tải thông tin tài khoản.");
      });
  };

  // Counts
  const activeCount = viewTab === "ACTIVE_USERS" ? users.length : 0;
  const trashCount = viewTab === "TRASH" ? trashTotal : 0;

  // Role title helper
  const mutations = useUserMutations({
    createForm,
    setIsCreateModalOpen,
    editingUser,
    setEditingUser,
    editForm,
    statusModalUser,
    setStatusModalUser,
    newStatus,
    passwordModalUser,
    setPasswordModalUser,
    newPassword,
    roleModalUser,
    setRoleModalUser,
    selectedRole,
    deleteModalUser,
    setDeleteModalUser,
    setUsers,
    reloadUsers,
    showToast,
    showError,
    mapAdminUser,
    assignableRoles,
    canChangeUserRole,
    currentUserId,
    createFieldErrors,
    setCreateFieldErrors,
    editFieldErrors,
    setEditFieldErrors,
  });
  return {
    users,
    setUsers,
    adminRoles,
    assignableRoles,
    canChangeUserRole,
    loading,
    loadError,
    reloadUsers,
    trashTotal,
    searchQuery,
    setSearchQuery,
    roleFilter,
    setRoleFilter,
    statusFilter,
    setStatusFilter,
    sortBy,
    setSort: setSortBy,
    viewTab,
    setTab: setViewTab,
    currentPage,
    setPage: setCurrentPage,
    itemsPerPage,
    setLimit: setItemsPerPage,
    detailUser,
    setDetailUser,
    detailUserId,
    detailLoading,
    detailError,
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
    generateRandomPassword,
    copyToClipboard,
    openUserDetail,
    openCreateModal,
    openPasswordModal,
    openStatusModal,
    openRoleModal,
    openDeleteModal,
    loadUserDetail,
    openUserEdit,
    processedUsers,
    totalPages,
    safePage,
    paginatedUsers,
    activeCount,
    trashCount,
    getRoleBadge,
    getStatusBadge,
    formatDateTime,
    ...mutations,
    assignableRoleDetails,
  };
}

export type AdminUsersState = ReturnType<typeof useAdminUsers>;
