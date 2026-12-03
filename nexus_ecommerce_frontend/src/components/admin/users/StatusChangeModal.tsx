import React from "react";
import type { UserAccountStatus } from "../../../types/adminUiType";
import type { AdminUsersState } from "../../../hooks/useAdminUsers";
import { AlertTriangle } from "lucide-react";
import {
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { Button } from "../../ui/button";
import { AdminUserDialog } from "./AdminUserDialog";

function shortUserId(value: string) {
  return `${value.slice(0, 8)}...${value.slice(-4)}`;
}

type Props = Pick<
  AdminUsersState,
  | "statusModalUser"
  | "setStatusModalUser"
  | "newStatus"
  | "setNewStatus"
  | "handleApplyStatusChange"
  | "isMutating"
>;

export function StatusChangeModal({
  statusModalUser,
  setStatusModalUser,
  newStatus,
  setNewStatus,
  handleApplyStatusChange,
  isMutating,
}: Props) {
  return (
    <AdminUserDialog
      open={Boolean(statusModalUser)}
      busy={isMutating}
      onClose={() => setStatusModalUser(null)}
      className="max-w-md text-xs"
    >
      {statusModalUser && (
        <>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-indigo-600" />
              Thay đổi trạng thái tài khoản
            </DialogTitle>
            <DialogDescription>
              Thành viên: <strong>{statusModalUser.name}</strong> (
              <span title={statusModalUser.code}>
                {shortUserId(statusModalUser.code)}
              </span>
              )
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label className="font-bold text-slate-700 block">
              Chọn trạng thái mới:
            </label>
            <select
              value={newStatus}
              onChange={(e) =>
                setNewStatus(e.target.value as UserAccountStatus)
              }
              className="w-full border border-slate-300 rounded-lg p-2.5 outline-none focus:border-indigo-600 bg-white"
            >
              <option value="ACTIVE">🟢 Đang hoạt động bình thường</option>
              <option value="SUSPENDED">
                🟠 Tạm khóa tài khoản (có thời hạn)
              </option>
            </select>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={isMutating}
              onClick={() => setStatusModalUser(null)}
            >
              Hủy
            </Button>
            <Button disabled={isMutating} onClick={handleApplyStatusChange}>
              {isMutating ? "Đang xử lý..." : "Lưu trạng thái"}
            </Button>
          </DialogFooter>
        </>
      )}
    </AdminUserDialog>
  );
}
