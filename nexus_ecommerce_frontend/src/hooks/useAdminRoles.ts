import { useEffect, useState } from "react";
import { useToast } from "../components/ToastProvider";
import {
  createAdminRole,
  deleteAdminRole,
  updateAdminRole,
} from "../api/adminApi";
import type {
  PrivilegePermission,
  RoleAuditLogRecord,
  SystemRoleDefinition,
} from "../types/adminUiType";
import {
  isSystemRole,
  roleErrorMessage,
  validateRoleCode,
  mapAdminRole,
} from "../utils/adminRolesHelpers";
import { useAdminRoleQuery } from "./useAdminRoleQuery";

export function useAdminRoles() {
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"name" | "code" | "createdAt">("name");
  const [sortOrder, setSortOrder] = useState<"ASC" | "DESC">("ASC");
  const query = useAdminRoleQuery({ search, sortBy, sortOrder });
  const [selectedRoleId, setSelectedRoleId] = useState("");
  const [auditLogs] = useState<RoleAuditLogRecord[]>([]);
  const [activeTab, setActiveTab] = useState<"matrix" | "members" | "audit">(
    "matrix",
  );
  const [searchPermQuery, setSearchPermQuery] = useState("");
  const { success, error: showError } = useToast();
  const [mutationBusy, setMutationBusy] = useState(false);
  const [isCreateRoleModalOpen, setIsCreateRoleModalOpen] = useState(false);
  const [newRoleName, setNewRoleName] = useState("");
  const [newRoleCode, setNewRoleCode] = useState("");
  const [newRoleDesc, setNewRoleDesc] = useState("");

  const selectedRole =
    query.roles.find((role) => role.id === selectedRoleId) || query.roles[0];
  const selectedIsSystemRole = isSystemRole(selectedRole || null);
  const validPrivilegeKeys = new Set(
    query.allPermissions.map((permission) => permission.key),
  );

  useEffect(() => {
    if (!query.roles.some((role) => role.id === selectedRoleId)) {
      setSelectedRoleId(query.roles[0]?.id || "");
    }
  }, [query.roles, selectedRoleId]);

  const replaceRole = (updated: Parameters<typeof mapAdminRole>[0]) => {
    query.setRoles((prev) =>
      prev.map((role) =>
        role.id === updated.id ? mapAdminRole(updated) : role,
      ),
    );
  };

  const updateRole = (role: SystemRoleDefinition, privileges: string[]) => {
    if (selectedIsSystemRole || mutationBusy) return;
    const payload = {
      name: role.name,
      description: role.description,
      privileges,
    };
    setMutationBusy(true);
    updateAdminRole(role.id, payload)
      .then((updated) => {
        replaceRole(updated);
        success("Đã cập nhật quyền vai trò.");
      })
      .catch((error) => showError(roleErrorMessage(error)))
      .finally(() => setMutationBusy(false));
  };

  const handleTogglePermission = (permKey: string) => {
    if (!selectedRole || selectedIsSystemRole) {
      showError("Vai trò hệ thống được bảo vệ và không thể chỉnh sửa.");
      return;
    }
    const permissions = selectedRole.permissions.includes(permKey)
      ? selectedRole.permissions.filter((key) => key !== permKey)
      : [...selectedRole.permissions, permKey];
    updateRole(
      selectedRole,
      permissions.filter((key) => validPrivilegeKeys.has(key)),
    );
  };

  const handleToggleModulePerms = (moduleName: string, grantAll: boolean) => {
    if (!selectedRole || selectedIsSystemRole) return;
    const moduleKeys = query.allPermissions
      .filter((permission) => permission.module === moduleName)
      .map((permission) => permission.key);
    const permissions = grantAll
      ? Array.from(new Set([...selectedRole.permissions, ...moduleKeys]))
      : selectedRole.permissions.filter((key) => !moduleKeys.includes(key));
    updateRole(selectedRole, permissions);
  };

  const handleCreateNewRole = (event: React.FormEvent) => {
    event.preventDefault();
    const codeError = validateRoleCode(newRoleCode.trim());
    if (!newRoleName.trim() || !newRoleDesc.trim() || codeError) {
      showError(codeError || "Vui lòng nhập đầy đủ tên, mã và mô tả vai trò.");
      return;
    }
    if (mutationBusy) return;
    const payload = {
      name: newRoleName.trim(),
      code: newRoleCode.trim(),
      description: newRoleDesc.trim(),
      privileges: query.allPermissions
        .filter((permission) =>
          ["USER.VIEW", "PRODUCT.VIEW"].includes(permission.key),
        )
        .map((permission) => permission.key),
    };
    setMutationBusy(true);
    createAdminRole(payload)
      .then((created) => {
        const mappedRole = mapAdminRole(created);
        query.setRoles((prev) => [...prev, mappedRole]);
        setSelectedRoleId(mappedRole.id);
        setIsCreateRoleModalOpen(false);
        setNewRoleName("");
        setNewRoleCode("");
        setNewRoleDesc("");
        success(`Đã tạo vai trò ${mappedRole.name}.`);
      })
      .catch((error) => showError(roleErrorMessage(error)))
      .finally(() => setMutationBusy(false));
  };

  const handleDeleteRole = () => {
    if (!selectedRole || selectedIsSystemRole || mutationBusy) return;
    const deletedRoleId = selectedRole.id;
    setMutationBusy(true);
    deleteAdminRole(deletedRoleId)
      .then(() => {
        query.setRoles((prev) =>
          prev.filter((role) => role.id !== deletedRoleId),
        );
        success("Đã xóa vai trò.");
      })
      .catch((error) => showError(roleErrorMessage(error)))
      .finally(() => setMutationBusy(false));
  };

  return {
    roles: query.roles,
    allPermissions: query.allPermissions,
    loading: query.loading,
    loadError: query.loadError,
    reload: query.reload,
    search,
    setSearch,
    sortBy,
    setSortBy,
    sortOrder,
    setSortOrder,
    selectedRoleId,
    setSelectedRoleId,
    auditLogs,
    activeTab,
    setActiveTab,
    searchPermQuery,
    setSearchPermQuery,
    mutationBusy,
    isCreateRoleModalOpen,
    setIsCreateRoleModalOpen,
    newRoleName,
    setNewRoleName,
    newRoleCode,
    setNewRoleCode,
    newRoleDesc,
    setNewRoleDesc,
    selectedRole,
    isSystemRole: selectedIsSystemRole,
    handleTogglePermission,
    handleToggleModulePerms,
    handleCreateNewRole,
    handleDeleteRole,
  };
}

export type AdminRolesState = ReturnType<typeof useAdminRoles>;
