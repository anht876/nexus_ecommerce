import React from "react";
import type { SupportNavKey } from "../../types/supportType";
import { groupSupportNav } from "./supportNav";
import type { SupportNavItem } from "./supportNav";

type SupportSidebarProps = {
  items: SupportNavItem[];
  currentKey: SupportNavKey;
  onSelect: (key: SupportNavKey) => void;
};

export function SupportSidebar({
  items,
  currentKey,
  onSelect,
}: SupportSidebarProps) {
  const groups = groupSupportNav(items);

  return (
    <nav
      aria-label="Điều hướng khu vực hỗ trợ"
      className="h-full space-y-4 overflow-y-auto px-3 py-5"
    >
      {groups.map((group) => (
        <div key={group.group}>
          <p className="px-2 pb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {group.group}
          </p>
          <div className="space-y-1">
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = item.key === currentKey;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => onSelect(item.key)}
                  aria-current={isActive ? "page" : undefined}
                  className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition-all ${
                    isActive
                      ? "bg-sky-600 text-white shadow-sm"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  }`}
                >
                  <Icon
                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                      isActive ? "text-white" : "text-slate-400"
                    }`}
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-bold leading-tight">
                      {item.title}
                    </span>
                    <span
                      className={`mt-0.5 block text-[10px] leading-tight ${
                        isActive ? "text-sky-100" : "text-slate-400"
                      }`}
                    >
                      {item.subtitle}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
