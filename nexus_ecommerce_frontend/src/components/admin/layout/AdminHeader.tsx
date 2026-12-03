/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from "react";
import { Layers, ShieldCheck, RefreshCw } from "lucide-react";

interface AdminHeaderProps {
  onRefresh: () => void;
  onResetData: () => void;
  isRefreshing?: boolean;
}

export const AdminHeader: React.FC<AdminHeaderProps> = ({
  onRefresh,
  onResetData,
  isRefreshing,
}) => {
  return (
    <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16 gap-4">
          {/* Brand Zone */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="h-9 w-9 overflow-hidden rounded-lg bg-white shadow-xs ring-1 ring-slate-200">
              <img
                src="/nexus-logo-transparent-1024.png"
                alt="Nexus"
                className="h-full w-full object-contain"
              />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold text-slate-900 tracking-tight">
                  Nexus
                </span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                  Admin Portal
                </span>
              </div>
              <div className="text-xs text-slate-500 hidden sm:block">
                Hệ sinh thái thương mại điện tử
              </div>
            </div>
          </div>

          {/* Center Navigation Breadcrumbs */}
          <nav
            className="hidden md:flex items-center gap-2 text-xs text-slate-500"
            aria-label="Breadcrumb"
          >
            <span>Sàn Nexus</span>
            <span aria-hidden="true">/</span>
            <span>Quản trị hệ thống</span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-slate-800">
              Quản lý danh mục
            </span>
          </nav>

          {/* Right Action & Admin Profile Zone */}
          <div className="flex items-center gap-3 shrink-0">
            {/* Quick Demo Reset Data */}
            <button
              type="button"
              onClick={onResetData}
              title="Khôi phục lại dữ liệu mẫu ban đầu"
              className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-md transition-colors"
            >
              Khôi phục mẫu
            </button>

            {/* Refresh */}
            <button
              type="button"
              onClick={onRefresh}
              disabled={isRefreshing}
              title="Làm mới dữ liệu"
              className="p-2 text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-md transition-colors disabled:opacity-50"
              aria-label="Làm mới bảng"
            >
              <RefreshCw
                className={`w-4 h-4 ${isRefreshing ? "animate-spin" : ""}`}
              />
            </button>

            <div className="h-5 w-px bg-slate-200 hidden sm:block" />

            {/* Admin identity */}
            <div className="flex items-center gap-2 pl-1">
              <div className="w-8 h-8 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center text-xs font-semibold text-slate-700">
                AD
              </div>
              <div className="hidden sm:block text-left">
                <div className="text-xs font-semibold text-slate-900 leading-tight flex items-center gap-1">
                  Quản trị viên
                  <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" />
                </div>
                <div className="text-[11px] text-slate-500 leading-tight">
                  Toàn quyền sàn
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </header>
  );
};
