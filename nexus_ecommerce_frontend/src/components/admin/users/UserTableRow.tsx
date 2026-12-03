import React from "react";
import type { AdminUsersState } from "../../../hooks/useAdminUsers";
import {
  AlertTriangle,
  Edit,
  Eye,
  Key,
  MoreHorizontal,
  Shield,
  Trash2,
} from "lucide-react";
import { Button } from "../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../ui/tooltip";

type Props = Pick<
  AdminUsersState,
  | "viewTab"
  | "detailLoading"
  | "assignableRoles"
  | "canChangeUserRole"
  | "openStatusModal"
  | "openPasswordModal"
  | "openRoleModal"
  | "openDeleteModal"
  | "openUserDetail"
  | "openUserEdit"
  | "getRoleBadge"
  | "getStatusBadge"
  | "formatDateTime"
> & {
  user: AdminUsersState["paginatedUsers"][number];
  onOpenReputation: (userId: string) => void;
};

function TruncatedValue({
  value,
  className,
}: {
  value: string;
  className: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className={`block truncate ${className}`} title={value}>
          {value}
        </span>
      </TooltipTrigger>
      <TooltipContent>{value}</TooltipContent>
    </Tooltip>
  );
}

export function UserTableRow({ user, ...props }: Props) {
  const roleBadges = user.roles.map((role) => props.getRoleBadge(role));
  const statusBadge = props.getStatusBadge(user.status);

  return (
    <tr key={user.id} className="hover:bg-slate-50/80 transition-colors">
      <td className="py-3 px-4">
        <div className="flex items-center gap-3">
          <img
            src={
              user.avatar ||
              "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=100&q=80"
            }
            alt={user.name}
            className="w-9 h-9 rounded-full object-cover border border-slate-200 shrink-0"
          />
          <div className="min-w-0 max-w-sm">
            <button
              type="button"
              className="block max-w-full font-bold text-slate-900 hover:text-indigo-600 cursor-pointer truncate"
              onClick={() => props.openUserDetail(user)}
              disabled={props.detailLoading}
              title={user.name}
            >
              {user.name}
            </button>
            <TruncatedValue
              value={user.email}
              className="max-w-sm text-[11px] text-slate-500"
            />
            <TruncatedValue
              value={user.phone}
              className="max-w-xs text-[10px] text-slate-400"
            />
          </div>
        </div>
      </td>

      <td className="py-3 px-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {roleBadges.map((roleBadge) => (
            <span
              key={roleBadge.label}
              className={`inline-block text-[10px] px-2.5 py-1 rounded-full font-bold border ${roleBadge.color}`}
            >
              {roleBadge.label}
            </span>
          ))}
          {props.canChangeUserRole(user) && (
            <button
              type="button"
              onClick={() => props.openRoleModal(user)}
              className="p-1 rounded text-slate-400 hover:text-indigo-600 hover:bg-slate-100"
              title="Thay đổi vai trò"
            >
              <Shield className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {user.sellerShopName && (
          <TruncatedValue
            value={`Gian hàng: ${user.sellerShopName}`}
            className="max-w-sm text-[10px] text-purple-600 mt-0.5"
          />
        )}
      </td>

      <td className="py-3 px-4">
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold border ${statusBadge.color}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${statusBadge.dot}`} />
            {statusBadge.label}
          </span>
          {!user.isDeleted && (
            <button
              type="button"
              onClick={() => {
                props.openStatusModal(user);
              }}
              className="p-1 rounded text-slate-400 hover:text-amber-600 hover:bg-slate-100"
              title="Đổi trạng thái tài khoản"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        {user.isDeleted && user.deletedAt && (
          <span className="text-[10px] text-gray-500 block mt-0.5">
            Xóa vào: {props.formatDateTime(user.deletedAt)}
          </span>
        )}
      </td>

      <td className="py-3 px-4">
        <span className="text-[11px] text-slate-600">
          Hoạt động: {user.lastActive || "Chưa cập nhật"}
        </span>
      </td>

      <td className="py-3 px-4">
        <span className="text-slate-700 block font-medium">
          {user.joinedDate || "Chưa cập nhật"}
        </span>
      </td>

      {props.viewTab !== "TRASH" && (
        <td className="py-3 px-4 text-right">
          <div className="flex items-center justify-end gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => props.openUserDetail(user)}
              disabled={props.detailLoading}
              aria-label="Xem chi tiết người dùng"
            >
              <Eye />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => props.openUserEdit(user)}
              aria-label="Cập nhật thông tin"
            >
              <Edit />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Thêm thao tác"
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="!bg-white !text-slate-900"
              >
                <DropdownMenuItem
                  onSelect={() => props.openPasswordModal(user)}
                >
                  <Key />
                  Đổi mật khẩu
                </DropdownMenuItem>
                {props.canChangeUserRole(user) && (
                  <DropdownMenuItem onSelect={() => props.openRoleModal(user)}>
                    <Shield />
                    Đổi vai trò
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem
                  onSelect={() => props.onOpenReputation(user.id)}
                >
                  <Shield />
                  Quản lý uy tín
                </DropdownMenuItem>
                {!user.isDeleted && (
                  <DropdownMenuItem
                    onSelect={() => {
                      props.openStatusModal(user);
                    }}
                  >
                    <AlertTriangle />
                    Đổi trạng thái
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="text-rose-600 focus:text-rose-600"
                  onSelect={() => props.openDeleteModal(user)}
                >
                  <Trash2 />
                  Xóa mềm
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </td>
      )}
    </tr>
  );
}
