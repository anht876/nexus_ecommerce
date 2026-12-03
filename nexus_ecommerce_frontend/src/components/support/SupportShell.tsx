import React from "react";
import { X } from "lucide-react";
import type { LucideIcon } from "lucide-react";

type SupportSectionHeaderProps = {
  icon: LucideIcon;
  title: string;
  description: string;
  actions?: React.ReactNode;
};

export function SupportSectionHeader({
  icon: Icon,
  title,
  description,
  actions,
}: SupportSectionHeaderProps) {
  return (
    <div className="flex flex-col gap-4 border-b border-slate-200 pb-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-600 ring-1 ring-sky-100">
          <Icon className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
            {title}
          </h1>
          <p className="mt-0.5 max-w-2xl text-xs leading-relaxed text-slate-500">
            {description}
          </p>
        </div>
      </div>
      {actions && (
        <div className="flex shrink-0 items-center gap-2">{actions}</div>
      )}
    </div>
  );
}

export function SupportCard({
  title,
  description,
  actions,
  children,
  className = "",
}: {
  title?: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs ${className}`}
    >
      {title && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/60 px-4 py-3">
          <div>
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 text-[11px] text-slate-500">{description}</p>
            )}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
  );
}

export function SupportModal({
  title,
  subtitle,
  onClose,
  footer,
  children,
  width = "max-w-2xl",
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
  width?: string;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`flex max-h-[90vh] w-full ${width} flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl`}
      >
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-900 px-5 py-4">
          <div>
            <h3 className="text-base font-extrabold text-white">{title}</h3>
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-300">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>

        {footer && (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}

export function SupportField({
  label,
  value,
  mono = false,
  span = false,
}: {
  label: string;
  value?: React.ReactNode;
  mono?: boolean;
  span?: boolean;
}) {
  return (
    <div className={span ? "col-span-2" : undefined}>
      <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
        {label}
      </dt>
      <dd
        className={`mt-0.5 text-xs font-semibold text-slate-900 ${
          mono ? "font-mono" : ""
        }`}
      >
        {value || <span className="font-normal text-slate-400">Chưa có</span>}
      </dd>
    </div>
  );
}
