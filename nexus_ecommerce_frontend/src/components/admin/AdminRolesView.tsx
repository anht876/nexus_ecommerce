import React, { useState } from "react";
import { Plus, Search, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { useAdminRoles } from "../../hooks/useAdminRoles";
import { DeleteRoleModal } from "./roles/DeleteRoleModal";
import { RoleEditor } from "./roles/RoleEditor";
import { RoleFormModal } from "./roles/RoleFormModal";
import { RoleTable } from "./roles/RoleTable";

export const AdminRolesView: React.FC = () => {
  const state = useAdminRoles();
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="mb-1 flex items-center gap-2">
            <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-600">
              RBAC
            </span>
            <span className="text-slate-300">•</span>
            <span className="text-xs font-medium text-slate-500">
              Quản lý quyền truy cập
            </span>
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
            Quản lý Vai trò & Phân quyền
          </h1>
          <p className="mt-1 max-w-2xl text-xs text-slate-500">
            Quản lý vai trò, mã vai trò và quyền được cấp cho từng nhóm công
            việc.
          </p>
        </div>
        <Button onClick={() => state.setIsCreateRoleModalOpen(true)}>
          <Plus />
          Tạo vai trò mới
        </Button>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:flex-row">
        <label className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input
            value={state.search}
            onChange={(event) => state.setSearch(event.target.value)}
            placeholder="Tìm theo tên, mã hoặc mô tả"
            className="pl-9"
          />
        </label>
        <select
          value={state.sortBy}
          onChange={(event) =>
            state.setSortBy(event.target.value as typeof state.sortBy)
          }
          className="h-10 rounded-md border border-border bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-primary/30"
          aria-label="Sắp xếp vai trò"
        >
          <option value="name">Tên vai trò</option>
          <option value="code">Mã vai trò</option>
          <option value="createdAt">Ngày tạo</option>
        </select>
        <Button
          variant="outline"
          onClick={() =>
            state.setSortOrder(state.sortOrder === "ASC" ? "DESC" : "ASC")
          }
        >
          {state.sortOrder === "ASC" ? "A → Z" : "Z → A"}
        </Button>
      </div>

      <RoleTable
        roles={state.roles}
        selectedRoleId={state.selectedRoleId}
        allPermissions={state.allPermissions}
        setSelectedRoleId={state.setSelectedRoleId}
        loading={state.loading}
        loadError={state.loadError}
        reload={state.reload}
      />

      {state.selectedRole && (
        <>
          <RoleEditor {...state} />
          <div className="flex justify-end">
            <Button
              variant="destructive"
              onClick={() => setDeleteOpen(true)}
              disabled={state.isSystemRole || state.mutationBusy}
            >
              <Trash2 />
              {state.isSystemRole
                ? "Vai trò hệ thống được bảo vệ"
                : "Xóa vai trò"}
            </Button>
          </div>
        </>
      )}

      <RoleFormModal {...state} />
      <DeleteRoleModal
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        selectedRole={state.selectedRole}
        isSystemRole={state.isSystemRole}
        handleDeleteRole={state.handleDeleteRole}
        mutationBusy={state.mutationBusy}
      />
    </div>
  );
};
