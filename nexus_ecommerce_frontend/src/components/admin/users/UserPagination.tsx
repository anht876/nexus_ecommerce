import React from "react";
import { formatNumber } from "../../../lib/format";
import type { AdminUsersState } from "../../../hooks/useAdminUsers";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from "lucide-react";

type Props = Pick<AdminUsersState, "totalPages" | "safePage" | "setPage">;

export function UserPagination({ totalPages, safePage, setPage }: Props) {
  const pageItems = Array.from(
    new Set(
      [
        1,
        safePage - 2,
        safePage - 1,
        safePage,
        safePage + 1,
        safePage + 2,
        totalPages,
      ].filter((page) => page >= 1 && page <= totalPages),
    ),
  );

  return (
    <>
      {/* Pagination Bar */}
      {totalPages > 1 && (
        <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
          <div>
            Trang <strong>{formatNumber(safePage)}</strong> /{" "}
            <strong>{formatNumber(totalPages)}</strong>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPage(1)}
              disabled={safePage === 1}
              className="p-1.5 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
              title="Trang đầu"
            >
              <ChevronsLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setPage(Math.max(1, safePage - 1))}
              disabled={safePage === 1}
              className="p-1.5 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
              title="Trang trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {/* Page numbers */}
            {pageItems.map((num, index) => {
              const previous = pageItems[index - 1];
              const showGap = previous !== undefined && num - previous > 1;
              return (
                <React.Fragment key={num}>
                  {showGap && <span className="px-1 text-slate-400">...</span>}
                  <button
                    type="button"
                    onClick={() => setPage(num)}
                    className={`w-7 h-7 rounded text-xs font-bold transition-colors ${
                      safePage === num
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "bg-white border border-slate-200 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {num}
                  </button>
                </React.Fragment>
              );
            })}

            <button
              type="button"
              onClick={() => setPage(Math.min(totalPages, safePage + 1))}
              disabled={safePage === totalPages}
              className="p-1.5 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
              title="Trang sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setPage(totalPages)}
              disabled={safePage === totalPages}
              className="p-1.5 rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
              title="Trang cuối"
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
