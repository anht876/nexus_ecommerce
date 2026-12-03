import React from "react";
import type { AdminUsersState } from "../../../hooks/useAdminUsers";
import { Users } from "lucide-react";
import { UserTableRow } from "./UserTableRow";

type Props = Pick<
  AdminUsersState,
  | "processedUsers"
  | "paginatedUsers"
  | "loading"
  | "safePage"
  | "viewTab"
  | "itemsPerPage"
  | "setLimit"
  | "setPage"
  | "searchQuery"
  | "roleFilter"
  | "statusFilter"
  | "setSearchQuery"
  | "setRoleFilter"
  | "setStatusFilter"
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
  | "detailLoading"
  | "loadError"
  | "reloadUsers"
  | "trashTotal"
> & {
  onOpenReputation: (userId: string) => void;
};

export function UserTable({
  processedUsers,
  paginatedUsers,
  loading,
  loadError,
  reloadUsers,
  trashTotal,
  safePage,
  viewTab,
  itemsPerPage,
  setLimit,
  setPage,
  searchQuery,
  roleFilter,
  statusFilter,
  setSearchQuery,
  setRoleFilter,
  setStatusFilter,
  assignableRoles,
  canChangeUserRole,
  openStatusModal,
  openPasswordModal,
  openRoleModal,
  openDeleteModal,
  openUserDetail,
  openUserEdit,
  onOpenReputation,
  getRoleBadge,
  getStatusBadge,
  formatDateTime,
  detailLoading,
}: Props) {
  const rowProps = {
    viewTab,
    assignableRoles,
    canChangeUserRole,
    openStatusModal,
    openPasswordModal,
    openRoleModal,
    openDeleteModal,
    openUserDetail,
    openUserEdit,
    onOpenReputation,
    getRoleBadge,
    getStatusBadge,
    formatDateTime,
    detailLoading,
  };

  return (
    <>
      {/* Counter Info Bar */}
      <div className="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-100">
        <div>
          Đang hiển thị{" "}
          <strong>
            {processedUsers.length === 0
              ? 0
              : (safePage - 1) * itemsPerPage + 1}{" "}
            - {Math.min(safePage * itemsPerPage, processedUsers.length)}
          </strong>{" "}
          trong trang hiện tại
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px] text-slate-500">Mỗi trang:</span>
          <select
            value={itemsPerPage}
            onChange={(e) => {
              setLimit(Number(e.target.value));
            }}
            className="text-xs border border-slate-200 rounded px-1.5 py-0.5 bg-white text-slate-700"
          >
            <option value={10}>10</option>
            <option value={20}>20</option>
            <option value={50}>50</option>
          </select>
        </div>
      </div>

      {/* Main Users Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 uppercase text-[10px] font-bold tracking-wider border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">Người dùng</th>
                <th className="py-3 px-4">Vai trò (Role)</th>
                <th className="py-3 px-4">Trạng thái</th>
                <th className="py-3 px-4">Phiên đăng nhập (Session)</th>
                <th className="py-3 px-4">Ngày tham gia</th>
                {viewTab !== "TRASH" && (
                  <th className="py-3 px-4 text-right">Thao tác</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 6 }, (_, index) => (
                  <tr key={`skeleton-${index}`} className="animate-pulse">
                    {Array.from(
                      { length: viewTab === "TRASH" ? 5 : 6 },
                      (_, cell) => (
                        <td key={cell} className="py-4 px-4">
                          <div className="h-3 rounded bg-slate-100" />
                        </td>
                      ),
                    )}
                  </tr>
                ))
              ) : loadError ? (
                <tr>
                  <td
                    colSpan={viewTab === "TRASH" ? 5 : 6}
                    className="py-12 text-center text-rose-600"
                  >
                    <p className="font-semibold text-xs">{loadError}</p>
                    <button
                      type="button"
                      onClick={reloadUsers}
                      className="mt-3 text-xs font-semibold text-indigo-600 hover:underline"
                    >
                      Thử lại
                    </button>
                  </td>
                </tr>
              ) : paginatedUsers.length === 0 ? (
                <tr>
                  <td
                    colSpan={viewTab === "TRASH" ? 5 : 6}
                    className="py-12 text-center text-slate-500"
                  >
                    <Users className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <p className="font-semibold text-xs">
                      {viewTab === "TRASH" && trashTotal === 0
                        ? "Chưa có tài khoản nào bị xóa."
                        : viewTab === "TRASH"
                          ? "Không tìm thấy người dùng nào đã xóa phù hợp với bộ lọc"
                          : "Không tìm thấy người dùng nào phù hợp với bộ lọc."}
                    </p>
                    {(searchQuery ||
                      roleFilter !== "ALL" ||
                      statusFilter !== "ALL") && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery("");
                          setRoleFilter("ALL");
                          setStatusFilter("ALL");
                        }}
                        className="mt-3 text-xs font-semibold text-rose-600 hover:underline"
                      >
                        Xóa bộ lọc
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedUsers.map((user) => (
                  <UserTableRow key={user.id} user={user} {...rowProps} />
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
