import React from "react";
import type { AdminUsersState } from "../../../hooks/useAdminUsers";
import { Check, Copy, Key } from "lucide-react";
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
  | "passwordModalUser"
  | "setPasswordModalUser"
  | "newPassword"
  | "setNewPassword"
  | "copiedPassword"
  | "generateRandomPassword"
  | "copyToClipboard"
  | "handleApplyPasswordChange"
  | "isMutating"
>;

export function ChangePasswordModal({
  passwordModalUser,
  setPasswordModalUser,
  newPassword,
  setNewPassword,
  copiedPassword,
  generateRandomPassword,
  copyToClipboard,
  handleApplyPasswordChange,
  isMutating,
}: Props) {
  return (
    <AdminUserDialog
      open={Boolean(passwordModalUser)}
      busy={isMutating}
      onClose={() => setPasswordModalUser(null)}
      className="max-w-md text-xs"
    >
      {passwordModalUser && (
        <div className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Key className="w-5 h-5 text-amber-600" />
              Admin đổi mật khẩu người dùng
            </DialogTitle>
            <DialogDescription>
              Đổi mật khẩu cho: <strong>{passwordModalUser.name}</strong>
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleApplyPasswordChange} className="space-y-3.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="font-bold text-slate-700">
                  Mật khẩu mới <span className="text-rose-600">*</span>:
                </label>
                <button
                  type="button"
                  onClick={() => setNewPassword(generateRandomPassword())}
                  className="text-[11px] font-bold text-indigo-600 hover:underline"
                >
                  Tạo mật khẩu mạnh
                </button>
              </div>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Nhập mật khẩu mới..."
                  className="w-full border border-slate-300 rounded-lg p-2.5 pr-20 font-mono text-slate-900 outline-none focus:border-indigo-600"
                />
                <button
                  type="button"
                  onClick={() => copyToClipboard(newPassword)}
                  className="absolute right-2 top-2 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold flex items-center gap-1"
                >
                  {copiedPassword ? (
                    <Check className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedPassword ? "Đã chép" : "Sao chép"}</span>
                </button>
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setPasswordModalUser(null)}
                disabled={isMutating}
              >
                Hủy
              </Button>
              <Button type="submit" variant="destructive" disabled={isMutating}>
                {isMutating ? "Đang xử lý..." : "Xác nhận đổi mật khẩu"}
              </Button>
            </DialogFooter>
          </form>
        </div>
      )}
    </AdminUserDialog>
  );
}
