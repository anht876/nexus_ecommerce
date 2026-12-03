import type { FC } from "react";
import { TooltipProvider } from "../ui/tooltip";
import { useAdminUsers } from "../../hooks/useAdminUsers";
import { UserFilterBar } from "./users/UserFilterBar";
import { UserTable } from "./users/UserTable";
import { UserPagination } from "./users/UserPagination";
import { UserDetailModal } from "./users/UserDetailModal";
import { CreateUserModal } from "./users/CreateUserModal";
import { EditUserModal } from "./users/EditUserModal";
import { StatusChangeModal } from "./users/StatusChangeModal";
import { ChangePasswordModal } from "./users/ChangePasswordModal";
import { RoleAssignModal } from "./users/RoleAssignModal";
import { DeleteUserModal } from "./users/DeleteUserModal";
import type { AuthView } from "../../types/appType";

type AdminUsersViewProps = {
  onNavigate: (view: AuthView, tab?: undefined, itemId?: string) => void;
};

export const AdminUsersView: FC<AdminUsersViewProps> = ({ onNavigate }) => {
  const state = useAdminUsers();

  return (
    <TooltipProvider delayDuration={300}>
      <div className="space-y-5">
        <UserFilterBar {...state} />
        <UserTable
          {...state}
          onOpenReputation={(userId: string) =>
            onNavigate("admin-reputation", undefined, userId)
          }
        />
        <UserPagination {...state} />
        <UserDetailModal {...state} />
        <CreateUserModal {...state} />
        <EditUserModal {...state} />
        <StatusChangeModal {...state} />
        <ChangePasswordModal {...state} />
        <RoleAssignModal {...state} />
        <DeleteUserModal {...state} />
      </div>
    </TooltipProvider>
  );
};
