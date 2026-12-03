import React, { useState } from "react";
import {
  assignAdminUserRoles,
  changeAdminUserPassword,
  createAdminUser,
  deleteAdminUser,
  updateAdminUser,
} from "../api/adminApi";
import type { IdentityApiError } from "../types/apiType";
import type { UserMutationOptions } from "../types/adminMutationType";
import { toDateInputValue } from "../lib/format";
import {
  getApiFieldErrors,
  getFriendlyErrorMessage,
} from "../utils/apiErrorHelpers";

export function useUserMutations(options: UserMutationOptions) {
  const {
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
    mapAdminUser,
    assignableRoles,
    canChangeUserRole,
    currentUserId,
    showError,
    createFieldErrors,
    setCreateFieldErrors,
    editFieldErrors,
    setEditFieldErrors,
  } = options;
  const [isMutating, setIsMutating] = useState(false);

  const beginMutation = () => {
    if (isMutating) return false;
    setIsMutating(true);
    return true;
  };

  const endMutation = () => setIsMutating(false);

  const handleCreateUser = () => {
    const payload = {
      email: createForm.email,
      phone: createForm.phone,
      fullName: createForm.name,
      identityNumber: createForm.idCardNumber,
      gender: createForm.gender,
      address: createForm.address,
      dateOfBirth: createForm.dateOfBirth,
      password: createForm.password,
    };
    if (!beginMutation()) return;
    setCreateFieldErrors({});
    createAdminUser(payload)
      .then((created) => {
        setUsers((prev) => [mapAdminUser(created), ...prev]);
        setIsCreateModalOpen(false);
        showToast(`Đã tạo thành công thành viên mới: "${created.fullName}"`);
      })
      .catch((error: IdentityApiError) => {
        const fieldErrors = getApiFieldErrors(error);
        if (Object.keys(fieldErrors).length > 0) {
          setCreateFieldErrors(fieldErrors);
          showError("Thông tin nhập chưa hợp lệ. Vui lòng kiểm tra lại.");
          return;
        }
        showError("Không thể tạo thành viên. Vui lòng kiểm tra lại thông tin.");
      })
      .finally(endMutation);
  };

  const handleUpdateUser = () => {
    if (!editingUser) return;
    const dateOfBirth = toDateInputValue(editForm.dateOfBirth);
    const fullName = editForm.name.trim();
    const email = editForm.email.trim();
    const address = editForm.address.trim();
    const unchanged =
      fullName === editingUser.name.trim() &&
      email === editingUser.email.trim() &&
      address === (editingUser.address || "").trim() &&
      dateOfBirth === toDateInputValue(editingUser.dateOfBirth) &&
      editForm.gender === (editingUser.gender || "UNSPECIFIED");
    if (unchanged) {
      setEditingUser(null);
      return;
    }
    const payload = {
      fullName,
      email,
      address,
      dateOfBirth,
      gender: editForm.gender,
    };
    if (!beginMutation()) return;
    setEditFieldErrors({});
    updateAdminUser(editingUser.id, payload)
      .then((updated) => {
        setUsers((prev) =>
          prev.map((item) =>
            item.id === editingUser.id ? mapAdminUser(updated) : item,
          ),
        );
        showToast(
          `Đã cập nhật thông tin thành viên "${editForm.name}" thành công!`,
        );
        setEditingUser(null);
      })
      .catch((error: IdentityApiError) => {
        const fieldErrors = getApiFieldErrors(error);
        if (Object.keys(fieldErrors).length > 0) {
          setEditFieldErrors(fieldErrors);
          showError("Thông tin nhập chưa hợp lệ. Vui lòng kiểm tra lại.");
          return;
        }
        if (error.code === "EMAIL_ALREADY_EXISTS") {
          showError("Email này đã được sử dụng. Vui lòng chọn email khác.");
          return;
        }
        if (error.code === "USER_NOT_FOUND") {
          showError("Tài khoản không còn tồn tại. Vui lòng tải lại danh sách.");
          return;
        }
        if (error.status === 401 || error.status === 403) {
          showError("Bạn không có quyền cập nhật thông tin này.");
          return;
        }
        if (error.status === 400) {
          showError("Thông tin nhập chưa hợp lệ. Vui lòng kiểm tra lại.");
          return;
        }
        showError("Không thể cập nhật thành viên. Vui lòng thử lại.");
      })
      .finally(endMutation);
  };

  const handleApplyStatusChange = () => {
    if (!statusModalUser) return;
    if (newStatus !== "ACTIVE" && newStatus !== "SUSPENDED") {
      showError("Trạng thái này chưa được hỗ trợ.");
      return;
    }
    if (
      !statusModalUser.dateOfBirth ||
      !statusModalUser.gender ||
      !statusModalUser.address
    ) {
      showError("Không đủ thông tin tài khoản để cập nhật trạng thái.");
      return;
    }
    const payload = {
      fullName: statusModalUser.name,
      email: statusModalUser.email,
      dateOfBirth: statusModalUser.dateOfBirth.slice(0, 10),
      gender: statusModalUser.gender,
      address: statusModalUser.address,
      status: newStatus,
    } as const;
    if (!beginMutation()) return;
    updateAdminUser(statusModalUser.id, payload)
      .then((updated) => {
        setUsers((prev) =>
          prev.map((item) =>
            item.id === statusModalUser.id ? mapAdminUser(updated) : item,
          ),
        );
        showToast(`Đã cập nhật trạng thái của "${statusModalUser.name}".`);
        setStatusModalUser(null);
      })
      .catch((error: IdentityApiError) => {
        showError(
          getFriendlyErrorMessage(
            error,
            "Không thể cập nhật trạng thái. Vui lòng thử lại.",
          ),
        );
      })
      .finally(endMutation);
  };

  const handleApplyPasswordChange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordModalUser || !newPassword) return;
    if (!beginMutation()) return;
    changeAdminUserPassword(passwordModalUser.id, newPassword)
      .then(() => {
        showToast(`Đã đổi mật khẩu cho "${passwordModalUser.name}".`);
        setPasswordModalUser(null);
      })
      .catch(() => showError("Không thể đổi mật khẩu. Vui lòng thử lại."))
      .finally(endMutation);
  };

  const handleApplyRoleChange = () => {
    if (!roleModalUser || !canChangeUserRole(roleModalUser)) return;
    if (roleModalUser.id === currentUserId) {
      showError("Không thể thay đổi vai trò của tài khoản đang đăng nhập.");
      return;
    }
    if (!assignableRoles.some((role) => role.code === selectedRole)) {
      showError("Vai trò đã chọn không khả dụng.");
      return;
    }
    const roleId = assignableRoles.find(
      (role) => role.code === selectedRole,
    )?.id;
    if (!roleId) {
      showError("Không tìm thấy vai trò đã chọn.");
      return;
    }
    if (!beginMutation()) return;
    assignAdminUserRoles(roleModalUser.id, [roleId])
      .then((updated) => {
        setUsers((prev) =>
          prev.map((item) =>
            item.id === roleModalUser.id ? mapAdminUser(updated) : item,
          ),
        );
        showToast(`Đã cập nhật vai trò cho "${roleModalUser.name}".`);
        setRoleModalUser(null);
      })
      .catch((error: IdentityApiError) => {
        if (error.code === "SELLER_ROLE_REQUIRES_APPROVED_APPLICATION") {
          showError(
            "Không thể gán vai trò Người bán vì hồ sơ nâng cấp người bán chưa được duyệt.",
          );
          return;
        }
        if (error.code === "ROLE_ID_INVALID") {
          showError(
            "Vai trò đã chọn không còn khả dụng. Vui lòng tải lại trang.",
          );
          return;
        }
        if (error.status === 401 || error.status === 403) {
          showError("Bạn không có quyền thực hiện thay đổi này.");
          return;
        }
        showError("Không thể cập nhật vai trò. Vui lòng thử lại.");
      })
      .finally(endMutation);
  };

  const handleDeleteUser = () => {
    if (!deleteModalUser) return;
    if (!beginMutation()) return;
    deleteAdminUser(deleteModalUser.id)
      .then(() => {
        reloadUsers();
        showToast(`Đã xóa tài khoản "${deleteModalUser.name}".`);
        setDeleteModalUser(null);
      })
      .catch(() => showError("Không thể xóa tài khoản. Vui lòng thử lại."))
      .finally(endMutation);
  };

  return {
    isMutating,
    handleCreateUser,
    handleUpdateUser,
    handleApplyStatusChange,
    handleApplyPasswordChange,
    handleApplyRoleChange,
    handleDeleteUser,
  };
}
