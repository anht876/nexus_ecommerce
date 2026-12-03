import React from "react";
import { Button } from "../../ui/button";
import type { AdminRolesState } from "../../../hooks/useAdminRoles";
import { RoleTableRow } from "./RoleTableRow";

interface Props {
  roles: AdminRolesState["roles"];
  selectedRoleId: string;
  allPermissions: AdminRolesState["allPermissions"];
  setSelectedRoleId: AdminRolesState["setSelectedRoleId"];
  loading: boolean;
  loadError: string | null;
  reload: () => void;
}

function RoleSkeleton() {
  return (
    <div className="h-40 rounded-xl border border-slate-200 bg-slate-100 animate-pulse" />
  );
}

export function RoleTable({
  roles,
  selectedRoleId,
  allPermissions,
  setSelectedRoleId,
  loading,
  loadError,
  reload,
}: Props) {
  if (loading) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
        {Array.from({ length: 4 }, (_, index) => (
          <RoleSkeleton key={index} />
        ))}
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="rounded-xl border border-danger/30 bg-danger/5 p-6 text-center">
        <p className="text-sm font-semibold text-danger">{loadError}</p>
        <Button variant="outline" size="sm" onClick={reload} className="mt-3">
          Thử lại
        </Button>
      </div>
    );
  }

  if (roles.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center">
        <p className="text-sm font-semibold text-slate-700">
          Chưa có vai trò phù hợp
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Thử thay đổi từ khóa hoặc tạo vai trò mới.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
      {roles.map((role) => (
        <RoleTableRow
          key={role.id}
          role={role}
          selected={role.id === selectedRoleId}
          permissionCount={allPermissions.length}
          onSelect={() => setSelectedRoleId(role.id)}
        />
      ))}
    </div>
  );
}
