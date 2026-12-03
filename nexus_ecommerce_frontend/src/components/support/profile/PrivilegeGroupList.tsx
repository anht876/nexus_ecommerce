import React from "react";
import { Lock } from "lucide-react";
import {
  groupPrivileges,
  privilegeAction,
} from "../../../utils/privilegeUtils";
import { SupportStateBlock } from "../SupportStateBlock";

type PrivilegeGroupListProps = {
  codes: string[];
  descriptions?: Record<string, string>;
  emptyTitle?: string;
  emptyDescription?: string;
};

export function PrivilegeGroupList({
  codes,
  descriptions,
  emptyTitle = "Chưa có quyền nào",
  emptyDescription = "Vai trò này hiện chưa được gán quyền hạn nào.",
}: PrivilegeGroupListProps) {
  if (codes.length === 0) {
    return (
      <SupportStateBlock
        state="empty"
        title={emptyTitle}
        description={emptyDescription}
        compact
      />
    );
  }

  const groups = groupPrivileges(codes);

  return (
    <div className="divide-y divide-slate-100">
      {groups.map((group) => (
        <div key={group.domain} className="px-4 py-3">
          <div className="mb-2 flex items-center justify-between">
            <h5 className="text-[11px] font-extrabold uppercase tracking-wide text-slate-700">
              {group.label}
            </h5>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-500">
              {group.codes.length} quyền
            </span>
          </div>
          <ul className="grid gap-1.5 sm:grid-cols-2">
            {group.codes.map((code) => (
              <li
                key={code}
                className="rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 py-1.5"
              >
                <span className="block font-mono text-[10px] font-bold text-sky-800">
                  {privilegeAction(code)}
                </span>
                {descriptions?.[code] && (
                  <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">
                    {descriptions[code]}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}

      <p className="flex items-center gap-1.5 bg-slate-50 px-4 py-2.5 text-[11px] text-slate-500">
        <Lock className="h-3 w-3 shrink-0" />
        Danh sách chỉ để tra cứu, không thể tạo, sửa, xóa hoặc gán quyền tại
        đây.
      </p>
    </div>
  );
}
