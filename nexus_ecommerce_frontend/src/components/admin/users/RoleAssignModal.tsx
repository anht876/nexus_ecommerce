import React from "react";
import type { AdminUsersState } from "../../../hooks/useAdminUsers";
import { ShieldCheck } from "lucide-react";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { Button } from "../../ui/button";
import { AdminUserDialog } from "./AdminUserDialog";

type Props = Pick<
  AdminUsersState,
  | "roleModalUser"
  | "setRoleModalUser"
  | "selectedRole"
  | "setSelectedRole"
  | "assignableRoles"
  | "getRoleBadge"
  | "handleApplyRoleChange"
  | "assignableRoleDetails"
  | "isMutating"
>;

export function RoleAssignModal({
  roleModalUser,
  setRoleModalUser,
  selectedRole,
  setSelectedRole,
  assignableRoles,
  getRoleBadge,
  handleApplyRoleChange,
  assignableRoleDetails,
  isMutating,
}: Props) {
  return (
    <AdminUserDialog
      open={Boolean(roleModalUser)}
      busy={isMutating}
      onClose={() => setRoleModalUser(null)}
      className="max-w-md text-xs"
    >
      {roleModalUser && (
        <>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-indigo-600" />
              Gán & thay đổi vai trò
            </DialogTitle>
            <DialogDescription>
              Thành viên: <strong>{roleModalUser.name}</strong> • Vai trò hiện
              tại: {getRoleBadge(roleModalUser.role).label}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label className="font-bold text-slate-700 block">
              Chọn vai trò mới:
            </label>
            <div className="space-y-2">
              {assignableRoles.map((role) => {
                const item = assignableRoleDetails[role.code];
                if (!item) return null;
                return (
                  <label
                    key={role.id}
                    className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition-all cursor-pointer ${
                      selectedRole === role.code
                        ? "border-indigo-600 bg-indigo-50/60 ring-1 ring-indigo-500"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <input
                      type="radio"
                      name="userRole"
                      checked={selectedRole === role.code}
                      onChange={() => setSelectedRole(role.code)}
                      className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div>
                      <span className="font-bold text-slate-900 block">
                        {item.title}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        {item.desc}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={isMutating}
              onClick={() => setRoleModalUser(null)}
            >
              Hủy
            </Button>
            <Button disabled={isMutating} onClick={handleApplyRoleChange}>
              {isMutating ? "Đang xử lý..." : "Cập nhật vai trò"}
            </Button>
          </DialogFooter>
        </>
      )}
    </AdminUserDialog>
  );
}
