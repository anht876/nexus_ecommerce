import React, { useEffect, useState } from "react";
import { Loader2, Search, UserRound } from "lucide-react";
import { listAdminUsers } from "../../../api/adminApi";
import type { AdminUser } from "../../../types/adminType";
import { getInitials } from "../supportNav";

type SupportUserPickerProps = {
  selectedUser: AdminUser | null;
  onSelect: (user: AdminUser) => void;
};

export function SupportUserPicker({
  selectedUser,
  onSelect,
}: SupportUserPickerProps) {
  const [term, setTerm] = useState("");
  const [debounced, setDebounced] = useState("");
  const [results, setResults] = useState<AdminUser[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    setTerm(selectedUser?.fullName || "");
    setResults([]);
  }, [selectedUser?.id]);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebounced(term.trim()), 350);
    return () => window.clearTimeout(timeout);
  }, [term]);

  useEffect(() => {
    if (debounced.length < 2 || selectedUser?.fullName === debounced) {
      setResults([]);
      return;
    }

    let active = true;
    setSearching(true);

    listAdminUsers({ search: debounced, page: 1, limit: 8 })
      .then((result) => {
        if (active) setResults(result.items || []);
      })
      .catch(() => {
        if (active) setResults([]);
      })
      .finally(() => {
        if (active) setSearching(false);
      });

    return () => {
      active = false;
    };
  }, [debounced, selectedUser?.fullName]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
      <label
        htmlFor="support-reputation-search"
        className="mb-1.5 block text-xs font-bold text-slate-700"
      >
        Chọn người dùng cần tra cứu
      </label>
      <div className="relative">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
        <input
          id="support-reputation-search"
          type="search"
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          placeholder="Nhập tên, email hoặc số điện thoại…"
          className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-9 text-xs text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
        />
        {searching && (
          <Loader2 className="absolute right-3 top-2.5 h-4 w-4 animate-spin text-sky-500" />
        )}
      </div>

      {term.trim().length > 0 && term.trim().length < 2 && (
        <p className="mt-2 text-[11px] text-slate-400">
          Vui lòng nhập ít nhất 2 ký tự để tìm kiếm.
        </p>
      )}

      {results.length > 0 && (
        <ul className="mt-3 max-h-64 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200">
          {results.map((user) => {
            const isSelected = selectedUser?.id === user.id;
            return (
              <li key={user.id}>
                <button
                  type="button"
                  onClick={() => onSelect(user)}
                  aria-pressed={isSelected}
                  className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors ${
                    isSelected ? "bg-sky-50" : "hover:bg-slate-50"
                  }`}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-600">
                    {getInitials(user.fullName, user.email)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-bold text-slate-900">
                      {user.fullName}
                    </span>
                    <span className="block truncate text-[11px] text-slate-500">
                      {user.email}
                    </span>
                  </span>
                  {isSelected && (
                    <span className="shrink-0 rounded bg-sky-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
                      Đang xem
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {debounced.length >= 2 && !searching && results.length === 0 && (
        <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-400">
          <UserRound className="h-3.5 w-3.5" />
          Không tìm thấy người dùng phù hợp.
        </p>
      )}
    </div>
  );
}
