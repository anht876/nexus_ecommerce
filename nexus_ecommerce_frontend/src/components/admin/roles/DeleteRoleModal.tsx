import React from "react";
import type { AdminRolesState } from "../../../hooks/useAdminRoles";
import { Button } from "../../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";

interface Props extends Pick<
  AdminRolesState,
  "selectedRole" | "isSystemRole" | "handleDeleteRole" | "mutationBusy"
> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DeleteRoleModal({
  open,
  onOpenChange,
  selectedRole,
  isSystemRole,
  handleDeleteRole,
  mutationBusy,
}: Props) {
  if (!selectedRole || isSystemRole) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Xóa vai trò?</DialogTitle>
          <DialogDescription>
            Vai trò <strong>{selectedRole.name}</strong> sẽ được gỡ khỏi danh
            sách. Chỉ tiếp tục nếu vai trò không còn được sử dụng.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={mutationBusy}
          >
            Hủy
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={() => {
              handleDeleteRole();
              onOpenChange(false);
            }}
            disabled={mutationBusy}
          >
            {mutationBusy ? "Đang xóa..." : "Xóa vai trò"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
