import React, { useEffect, useState } from "react";
import { Headset, Menu, X } from "lucide-react";
import type { StoredUser } from "../../types/authType";
import type { SupportNavKey } from "../../types/supportType";
import { SupportAccountMenu } from "./SupportAccountMenu";
import { SupportSidebar } from "./SupportSidebar";
import { supportNavItems } from "./supportNav";
import { hasPrivilege } from "../../utils/tokenUtils";

type SupportLayoutProps = {
  currentKey: SupportNavKey;
  user: StoredUser | null;
  onSelect: (key: SupportNavKey) => void;
  onLogout: () => void;
  children: React.ReactNode;
};

export function SupportLayout({
  currentKey,
  user,
  onSelect,
  onLogout,
  children,
}: SupportLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const allowedItems = supportNavItems.filter((item) =>
    hasPrivilege(item.privilege),
  );

  useEffect(() => {
    setMobileOpen(false);
    window.scrollTo(0, 0);
  }, [currentKey]);

  const handleSelect = (key: SupportNavKey) => {
    setMobileOpen(false);
    onSelect(key);
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 font-sans text-slate-900">
      <header className="sticky top-0 z-40 border-b border-slate-800 bg-slate-900 text-white">
        <div className="flex items-center justify-between gap-3 px-4 py-3 lg:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(!mobileOpen)}
              aria-label="Mở menu"
              aria-expanded={mobileOpen}
              className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white lg:hidden"
            >
              {mobileOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </button>

            <div className="flex items-center gap-2.5">
              <span className="h-9 w-9 overflow-hidden rounded-lg bg-white shadow-sm ring-2 ring-sky-400/30">
                <img
                  src="/nexus-logo-transparent-1024.png"
                  alt="Nexus"
                  className="h-full w-full object-contain"
                />
              </span>
              <div className="flex flex-col">
                <span className="flex items-center gap-1.5">
                  <span className="text-sm font-extrabold tracking-tight">
                    NEXUS
                  </span>
                  <span className="rounded border border-sky-500/40 bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-200">
                    HỖ TRỢ KHÁCH HÀNG
                  </span>
                </span>
                <span className="hidden text-[10px] font-medium tracking-wide text-slate-400 sm:block">
                  Tra cứu và hỗ trợ người mua, người bán
                </span>
              </div>
            </div>
          </div>

          <SupportAccountMenu
            user={user}
            onOpenProfile={() => handleSelect("support-profile")}
            onLogout={onLogout}
          />
        </div>
      </header>

      <div className="mx-auto flex w-full max-w-[1600px] flex-1">
        <aside className="hidden w-72 shrink-0 border-r border-slate-200 bg-white lg:block">
          <div className="sticky top-[57px] h-[calc(100vh-57px)]">
            <SupportSidebar
              items={allowedItems}
              currentKey={currentKey}
              onSelect={handleSelect}
            />
          </div>
        </aside>

        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div
              className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs"
              onClick={() => setMobileOpen(false)}
            />
            <div className="relative z-10 h-full w-72 bg-white shadow-2xl">
              <SupportSidebar
                items={allowedItems}
                currentKey={currentKey}
                onSelect={handleSelect}
              />
            </div>
          </div>
        )}

        <main className="min-w-0 flex-1 space-y-5 p-4 sm:p-6 lg:p-8">
          {children}
        </main>
      </div>
    </div>
  );
}
