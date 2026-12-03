import React from "react";
import type { AdminRolesState } from "../../../hooks/useAdminRoles";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import { Textarea } from "../../ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";
import { ShieldCheck } from "lucide-react";

interface Props extends Pick<
  AdminRolesState,
  | "isCreateRoleModalOpen"
  | "setIsCreateRoleModalOpen"
  | "newRoleName"
  | "setNewRoleName"
  | "newRoleCode"
  | "setNewRoleCode"
  | "newRoleDesc"
  | "setNewRoleDesc"
  | "handleCreateNewRole"
  | "mutationBusy"
> {}

export function RoleFormModal({
  isCreateRoleModalOpen,
  setIsCreateRoleModalOpen,
  newRoleName,
  setNewRoleName,
  newRoleCode,
  setNewRoleCode,
  newRoleDesc,
  setNewRoleDesc,
  handleCreateNewRole,
  mutationBusy,
}: Props) {
  return (
    <Dialog
      open={isCreateRoleModalOpen}
      onOpenChange={setIsCreateRoleModalOpen}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-primary" />
            Tạo vai trò mới
          </DialogTitle>
          <DialogDescription>
            Nhập thông tin vai trò và chọn quyền phù hợp với công việc.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleCreateNewRole} className="space-y-4">
          <label className="block space-y-1.5 text-sm font-medium">
            Tên vai trò <span className="text-rose-600">*</span>
            <Input
              value={newRoleName}
              onChange={(event) => setNewRoleName(event.target.value)}
              required
              minLength={2}
              maxLength={100}
            />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            Mã vai trò <span className="text-rose-600">*</span>
            <Input
              value={newRoleCode}
              onChange={(event) =>
                setNewRoleCode(event.target.value.toUpperCase())
              }
              className="uppercase"
              placeholder="SUPPORT_AGENT"
              required
              maxLength={64}
            />
          </label>
          <label className="block space-y-1.5 text-sm font-medium">
            Mô tả <span className="text-rose-600">*</span>
            <Textarea
              value={newRoleDesc}
              onChange={(event) => setNewRoleDesc(event.target.value)}
              required
              maxLength={2000}
            />
          </label>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIsCreateRoleModalOpen(false)}
              disabled={mutationBusy}
            >
              Hủy
            </Button>
            <Button type="submit" disabled={mutationBusy}>
              {mutationBusy ? "Đang tạo..." : "Tạo vai trò"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
