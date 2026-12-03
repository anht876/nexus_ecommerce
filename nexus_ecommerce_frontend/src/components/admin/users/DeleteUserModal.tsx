import React from "react";
import type { AdminUsersState } from "../../../hooks/useAdminUsers";
import { Trash2 } from "lucide-react";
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
  "deleteModalUser" | "setDeleteModalUser" | "handleDeleteUser" | "isMutating"
>;

export function DeleteUserModal({
  deleteModalUser,
  setDeleteModalUser,
  handleDeleteUser,
  isMutating,
}: Props) {
  return (
    <AdminUserDialog
      open={Boolean(deleteModalUser)}
      busy={isMutating}
      onClose={() => setDeleteModalUser(null)}
      className="max-w-md text-xs"
    >
      {deleteModalUser && (
        <>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-rose-600">
              <Trash2 className="w-5 h-5" />
              Xác nhận xóa mềm tài khoản
            </DialogTitle>
            <DialogDescription className="text-slate-700">
              Bạn có chắc chắn muốn xóa mềm tài khoản{" "}
              <strong>{deleteModalUser.name}</strong> ({deleteModalUser.email})?
            </DialogDescription>
          </DialogHeader>
          <p className="text-[11px] text-slate-500">
            Hành động này không thể hoàn tác bằng giao diện hiện tại.
          </p>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDeleteModalUser(null)}
              disabled={isMutating}
            >
              Hủy bỏ
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteUser}
              disabled={isMutating}
            >
              {isMutating ? "Đang xử lý..." : "Xóa mềm"}
            </Button>
          </DialogFooter>
        </>
      )}
    </AdminUserDialog>
  );
}
