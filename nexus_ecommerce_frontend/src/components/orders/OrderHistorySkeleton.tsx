export function OrderHistorySkeleton() {
  return (
    <div
      className="space-y-4"
      aria-busy="true"
      aria-label="Đang tải danh sách đơn hàng"
    >
      {[1, 2, 3].map((item) => (
        <div
          key={item}
          className="animate-pulse rounded-lg border border-border bg-surface p-5"
        >
          <div className="flex items-center justify-between border-b border-border-subtle pb-3">
            <div className="flex items-center gap-3">
              <div className="h-4 w-36 rounded bg-slate-200" />
              <div className="h-4 w-28 rounded bg-slate-100" />
            </div>
            <div className="h-6 w-24 rounded-md bg-slate-200" />
          </div>
          <div className="flex items-start gap-4 py-4">
            <div className="h-20 w-20 shrink-0 rounded-lg bg-slate-200" />
            <div className="flex-1 space-y-2.5 pt-1">
              <div className="h-4 w-3/4 rounded bg-slate-200" />
              <div className="h-3.5 w-1/3 rounded bg-slate-100" />
            </div>
            <div className="h-4 w-24 rounded bg-slate-200" />
          </div>
          <div className="flex items-center justify-between border-t border-border-subtle pt-3.5">
            <div className="h-3.5 w-44 rounded bg-slate-100" />
            <div className="flex items-center gap-2">
              <div className="h-9 w-28 rounded-lg bg-slate-200" />
              <div className="h-9 w-24 rounded-lg bg-slate-100" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
