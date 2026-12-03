import React, { useEffect, useRef, useState } from "react";
import { ChevronDown, LogOut, UserCog, X } from "lucide-react";
import type { StoredUser } from "../../types/authType";
import { getInitials } from "./supportNav";

type SupportAccountMenuProps = {
  user: StoredUser | null;
  onOpenProfile: () => void;
  onLogout: () => void;
};

function roleLabel(user: StoredUser | null): string {
  const roles = user?.roles || [];
  if (roles.includes("SUPPORT_STAFF")) return "Nhân viên hỗ trợ";
  if (roles.includes("ADMIN")) return "Quản trị viên";
  return "Nhân viên";
}

export function SupportAccountMenu({
  user,
  onOpenProfile,
  onLogout,
}: SupportAccountMenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const initials = getInitials(user?.fullName, user?.email);

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="flex items-center gap-2 rounded-full border border-slate-700 py-1 pl-1 pr-2.5 transition-colors hover:bg-slate-800"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-sky-700 text-[11px] font-extrabold text-white">
          {initials}
        </span>
        <span className="hidden text-left lg:block">
          <span className="block text-xs font-bold leading-tight text-white">
            {user?.fullName || "Nhân viên hỗ trợ"}
          </span>
          <span className="block text-[10px] leading-tight text-slate-400">
            {roleLabel(user)}
          </span>
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 top-12 z-50 w-72 rounded-2xl border border-slate-200 bg-white p-3 text-slate-900 shadow-2xl"
        >
          <div className="mb-2 flex items-start justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-500 to-sky-700 text-xs font-extrabold text-white">
                {initials}
              </span>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">
                  {user?.fullName || "Nhân viên hỗ trợ"}
                </p>
                <p className="truncate text-[11px] text-slate-500">
                  {user?.email || "Chưa có thông tin"}
                </p>
                <span className="mt-1 inline-block rounded border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[9px] font-bold text-sky-700">
                  {roleLabel(user)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Đóng"
              className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onOpenProfile();
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100"
          >
            <UserCog className="h-4 w-4 text-slate-500" />
            Thông tin của tôi
          </button>

          <div className="mt-1 border-t border-slate-100 pt-1">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onLogout();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-bold text-rose-600 transition-colors hover:bg-rose-50"
            >
              <LogOut className="h-4 w-4" />
              Đăng xuất
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
