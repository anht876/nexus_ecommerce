import React from "react";
import { Button } from "../../ui/button";
import type { SystemRoleDefinition } from "../../../types/adminUiType";

interface Props {
  role: SystemRoleDefinition;
  selected: boolean;
  permissionCount: number;
  onSelect: () => void;
}

export function RoleTableRow({
  role,
  selected,
  permissionCount,
  onSelect,
}: Props) {
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={onSelect}
      className={`h-auto w-full justify-start rounded-xl border p-4 text-left transition-all relative ${
        selected
          ? "bg-white border-indigo-600 shadow-md ring-2 ring-indigo-500/20"
          : "bg-white border-slate-200 hover:border-slate-300 shadow-xs"
      }`}
      aria-pressed={selected}
    >
      <div className="flex items-start justify-between gap-2">
        <span
          className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${role.badgeColor}`}
        >
          {role.isSystemDefault ? "Hệ thống" : "Tùy chỉnh"}
        </span>
        <span className="text-[10px] text-slate-400 font-medium">
          {role.userCount === null
            ? "Số người dùng chưa có"
            : `${role.userCount} thành viên`}
        </span>
      </div>

      <h4 className="font-extrabold text-xs text-slate-900 mt-2 line-clamp-1">
        {role.name}
      </h4>
      <p className="text-[11px] text-slate-500 mt-1 line-clamp-2 leading-relaxed">
        {role.description}
      </p>
      <p className="text-[10px] text-slate-400 mt-2 font-mono">
        {role.roleKey}
      </p>

      <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[10px]">
        <span className="text-indigo-600 font-bold">
          {role.permissions.length} / {permissionCount} đặc quyền
        </span>
        <span className="text-slate-400">{role.updatedAt || "Chưa có"}</span>
      </div>
    </Button>
  );
}
