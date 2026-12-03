import React from "react";
import { Eye, Gauge, PencilLine, ShieldAlert } from "lucide-react";
import type { AdminUser } from "../../../types/adminType";
import { formatDateTime } from "../../../lib/format";
import { genderLabel } from "../../../utils/supportLabels";
import { AccountStatusBadge, RoleBadge } from "../SupportBadges";
import { getInitials } from "../supportNav";

type SupportUserTableProps = {
  items: AdminUser[];
  canEdit: boolean;
  canViewReputation: boolean;
  onOpenDetail: (user: AdminUser) => void;
  onOpenEdit: (user: AdminUser) => void;
  onOpenStatus: (user: AdminUser) => void;
  onOpenReputation: (user: AdminUser) => void;
};

const actionClass =
  "rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100";

export function SupportUserTable({
  items,
  canEdit,
  canViewReputation,
  onOpenDetail,
  onOpenEdit,
  onOpenStatus,
  onOpenReputation,
}: SupportUserTableProps) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-xs">
        <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase tracking-wider text-slate-500">
          <tr>
            <th className="px-4 py-3">Người dùng</th>
            <th className="px-4 py-3">Liên hệ</th>
            <th className="px-4 py-3">Vai trò</th>
            <th className="px-4 py-3">Trạng thái</th>
            <th className="px-4 py-3">Tham gia</th>
            <th className="px-4 py-3 text-right">Thao tác</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((user) => (
            <tr
              key={user.id}
              className="transition-colors hover:bg-slate-50/80"
            >
              <td className="px-4 py-3">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-600">
                    {getInitials(user.fullName, user.email)}
                  </span>
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => onOpenDetail(user)}
                      className="block truncate text-left font-bold text-slate-900 hover:text-sky-700"
                    >
                      {user.fullName}
                    </button>
                    <span className="text-[10px] text-slate-400">
                      {genderLabel(user.gender)}
                    </span>
                  </div>
                </div>
              </td>

              <td className="px-4 py-3">
                <span className="block truncate text-slate-700">
                  {user.email}
                </span>
                <span className="block text-[11px] text-slate-400">
                  {user.phone || "Chưa có số điện thoại"}
                </span>
              </td>

              <td className="px-4 py-3">
                <div className="flex flex-wrap gap-1">
                  {(user.roles?.length ? user.roles : ["BUYER"]).map((role) => (
                    <RoleBadge key={role} role={role} />
                  ))}
                </div>
              </td>

              <td className="px-4 py-3">
                <AccountStatusBadge status={user.status} />
              </td>

              <td className="px-4 py-3 text-slate-600">
                {formatDateTime(user.createdAt) || "Chưa có"}
              </td>

              <td className="px-4 py-3">
                <div className="flex items-center justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => onOpenDetail(user)}
                    title="Xem chi tiết"
                    className={`${actionClass} hover:text-sky-600`}
                  >
                    <Eye className="h-4 w-4" />
                  </button>
                  {canViewReputation && (
                    <button
                      type="button"
                      onClick={() => onOpenReputation(user)}
                      title="Xem uy tín và vi phạm"
                      className={`${actionClass} hover:text-indigo-600`}
                    >
                      <Gauge className="h-4 w-4" />
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => onOpenEdit(user)}
                      title="Cập nhật thông tin"
                      className={`${actionClass} hover:text-emerald-600`}
                    >
                      <PencilLine className="h-4 w-4" />
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => onOpenStatus(user)}
                      title="Đổi trạng thái tài khoản"
                      className={`${actionClass} hover:text-amber-600`}
                    >
                      <ShieldAlert className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
