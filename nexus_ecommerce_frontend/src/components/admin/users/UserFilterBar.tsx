import React from "react";
import type { AdminUsersState } from "../../../hooks/useAdminUsers";
import {
  AlertTriangle,
  ArrowUpDown,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";

type Props = Pick<
  AdminUsersState,
  | "viewTab"
  | "setTab"
  | "setPage"
  | "activeCount"
  | "trashCount"
  | "openCreateModal"
  | "searchQuery"
  | "setSearchQuery"
  | "roleFilter"
  | "setRoleFilter"
  | "statusFilter"
  | "setStatusFilter"
  | "sortBy"
  | "setSort"
>;

export function UserFilterBar({
  viewTab,
  setTab: setViewTab,
  setPage: setCurrentPage,
  activeCount,
  trashCount,
  openCreateModal,
  searchQuery,
  setSearchQuery,
  roleFilter,
  setRoleFilter,
  statusFilter,
  setStatusFilter,
  sortBy,
  setSort: setSortBy,
}: Props) {
  return (
    <>
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight flex items-center gap-2.5">
            <Users className="w-6 h-6 text-indigo-600" />
            Quản lý người dùng
          </h1>
          <p className="text-xs text-slate-500 mt-1 max-w-2xl">
            Danh sách thành viên, phân quyền vai trò, cập nhật thông tin, thay
            đổi trạng thái và bảo mật phiên đăng nhập.
          </p>
        </div>

        {/* Action Header Buttons */}
        <div className="flex items-center gap-2.5 shrink-0">
          {/* Trash Toggle */}
          <button
            type="button"
            onClick={() => {
              setViewTab(viewTab === "ACTIVE_USERS" ? "TRASH" : "ACTIVE_USERS");
            }}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer border ${
              viewTab === "TRASH"
                ? "bg-rose-50 text-rose-700 border-rose-300 ring-2 ring-rose-200"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50"
            }`}
          >
            <Trash2 className="w-4 h-4 text-rose-500" />
            <span>Đã xóa{viewTab === "TRASH" ? ` (${trashCount})` : ""}</span>
          </button>

          {/* Add User Button */}
          <button
            type="button"
            onClick={openCreateModal}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 shadow-sm shadow-indigo-200 transition-all cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Thêm người dùng</span>
          </button>
        </div>
      </div>

      {/* View Mode Banner if in Trash */}
      {viewTab === "TRASH" && (
        <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Bạn đang xem <strong>Đã xóa ({trashCount} tài khoản)</strong>.
              Danh sách này chỉ hiển thị các tài khoản đã xóa.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setViewTab("ACTIVE_USERS")}
            className="text-xs font-bold text-indigo-700 hover:underline cursor-pointer"
          >
            ← Quay lại danh sách người dùng
          </button>
        </div>
      )}

      {/* Search, Filter, Sort Controls */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Search box */}
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              placeholder="Tìm theo tên, email, số điện thoại, mã số..."
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
              }}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-100 outline-none text-slate-900"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Filters & Sorting */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Filter by Role */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] text-slate-500 font-medium hidden sm:inline">
                Vai trò:
              </span>
              <select
                value={roleFilter}
                onChange={(e) => {
                  setRoleFilter(e.target.value);
                }}
                className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white text-slate-700 outline-none focus:border-indigo-600 font-medium"
              >
                <option value="ALL">Tất cả vai trò</option>
                <option value="BUYER">Người mua hàng</option>
                <option value="SELLER">Người bán hàng</option>
              </select>
            </div>

            {/* Filter by Status */}
            {viewTab === "ACTIVE_USERS" && (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] text-slate-500 font-medium hidden sm:inline">
                  Trạng thái:
                </span>
                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                  }}
                  className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white text-slate-700 outline-none focus:border-indigo-600 font-medium"
                >
                  <option value="ALL">Tất cả trạng thái</option>
                  <option value="ACTIVE">🟢 Đang hoạt động</option>
                  <option value="SUSPENDED">🟠 Đang tạm khóa</option>
                </select>
              </div>
            )}

            {/* Sort by */}
            <div className="flex items-center gap-1.5">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="text-xs border border-slate-200 rounded-lg px-2.5 py-2 bg-white text-slate-700 outline-none focus:border-indigo-600 font-medium"
              >
                <option value="NEWEST">Mới nhất</option>
                <option value="OLDEST">Cũ nhất</option>
                <option value="NAME_ASC">Tên (A → Z)</option>
                <option value="NAME_DESC">Tên (Z → A)</option>
                <option value="SESSIONS_DESC">
                  Nhiều phiên đăng nhập nhất
                </option>
              </select>
            </div>

            {/* Reset Filters */}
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
                className="text-xs text-rose-600 hover:underline font-semibold px-2 py-1 cursor-pointer"
              >
                Xóa bộ lọc
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
