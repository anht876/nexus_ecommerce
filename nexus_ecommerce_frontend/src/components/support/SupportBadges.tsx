import React from "react";

type BadgeTone = {
  label: string;
  className: string;
  dot?: string;
};

const accountStatusTones: Record<string, BadgeTone> = {
  ACTIVE: {
    label: "Đang hoạt động",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dot: "bg-emerald-500",
  },
  INACTIVE: {
    label: "Ngừng hoạt động",
    className: "bg-slate-100 text-slate-600 border-slate-200",
    dot: "bg-slate-400",
  },
  SUSPENDED: {
    label: "Đang tạm khóa",
    className: "bg-amber-50 text-amber-700 border-amber-200",
    dot: "bg-amber-500",
  },
  DELETED: {
    label: "Đã xóa",
    className: "bg-rose-50 text-rose-700 border-rose-200",
    dot: "bg-rose-500",
  },
};

const roleTones: Record<string, BadgeTone> = {
  ADMIN: {
    label: "Quản trị viên",
    className: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  SUPPORT_STAFF: {
    label: "Nhân viên hỗ trợ",
    className: "bg-sky-50 text-sky-700 border-sky-200",
  },
  SELLER: {
    label: "Người bán",
    className: "bg-purple-50 text-purple-700 border-purple-200",
  },
  BUYER: {
    label: "Người mua",
    className: "bg-slate-100 text-slate-700 border-slate-200",
  },
  USER: {
    label: "Người dùng",
    className: "bg-slate-100 text-slate-600 border-slate-200",
  },
};

const applicationTones: Record<string, BadgeTone> = {
  PENDING: {
    label: "Chờ xét duyệt",
    className: "bg-amber-50 text-amber-700 border-amber-200",
    dot: "bg-amber-500",
  },
  APPROVED: {
    label: "Đã chấp thuận",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dot: "bg-emerald-500",
  },
  REJECTED: {
    label: "Đã từ chối",
    className: "bg-rose-50 text-rose-700 border-rose-200",
    dot: "bg-rose-500",
  },
  CANCELLED: {
    label: "Người dùng đã hủy",
    className: "bg-slate-100 text-slate-600 border-slate-200",
    dot: "bg-slate-400",
  },
};

function fallbackTone(value: string): BadgeTone {
  return {
    label: value,
    className: "bg-slate-100 text-slate-700 border-slate-200",
    dot: "bg-slate-400",
  };
}

function Pill({ tone, withDot }: { tone: BadgeTone; withDot?: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold ${tone.className}`}
    >
      {withDot && tone.dot && (
        <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
      )}
      {tone.label}
    </span>
  );
}

export function AccountStatusBadge({ status }: { status?: string }) {
  const key = status || "ACTIVE";
  return <Pill tone={accountStatusTones[key] || fallbackTone(key)} withDot />;
}

export function RoleBadge({ role }: { role?: string }) {
  const key = role || "BUYER";
  return <Pill tone={roleTones[key] || fallbackTone(key)} />;
}

export function ApplicationStatusBadge({ status }: { status: string }) {
  return (
    <Pill tone={applicationTones[status] || fallbackTone(status)} withDot />
  );
}

export function TrustLevelBadge({ trustLevel }: { trustLevel?: string }) {
  const tones: Record<string, string> = {
    TRUSTED: "bg-emerald-50 text-emerald-700 border-emerald-200",
    STANDARD: "bg-sky-50 text-sky-700 border-sky-200",
    WATCH: "bg-amber-50 text-amber-700 border-amber-200",
    RESTRICTED: "bg-rose-50 text-rose-700 border-rose-200",
  };
  const labels: Record<string, string> = {
    TRUSTED: "Đáng tin cậy",
    STANDARD: "Tiêu chuẩn",
    WATCH: "Cần theo dõi",
    RESTRICTED: "Bị hạn chế",
  };
  const key = trustLevel || "STANDARD";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold ${
        tones[key] || "bg-slate-100 text-slate-700 border-slate-200"
      }`}
    >
      {labels[key] || key}
    </span>
  );
}
