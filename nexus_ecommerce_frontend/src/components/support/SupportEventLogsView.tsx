import { useState } from "react";
import { RefreshCw, ScrollText, Search } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { useSupportEventLogs } from "../../hooks/useSupportOperations";
import type { EventLogDetail } from "../../types/supportOperationsType";
import {
  SupportCard,
  SupportField,
  SupportSectionHeader,
} from "./SupportShell";
import { SupportStateBlock } from "./SupportStateBlock";
import { SupportPagination } from "./SupportPagination";

type Props = { canViewDetail: boolean };
const date = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));

export function SupportEventLogsView({ canViewDetail }: Props) {
  const state = useSupportEventLogs();
  const [search, setSearch] = useState("");
  const [eventType, setEventType] = useState("");
  const [action, setAction] = useState<"" | "PUBLISH" | "RECEIVE">("");
  const applyFilters = () =>
    state.setQuery({
      ...state.query,
      search: search.trim() || undefined,
      eventType: eventType.trim() || undefined,
      action: action || undefined,
      page: 1,
    });
  const logs = state.data?.items ?? [];
  return (
    <>
      <SupportSectionHeader
        icon={ScrollText}
        title="Nhật ký sự kiện"
        description="Tra cứu thông điệp và hoạt động đã được ghi nhận."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={state.refresh}
            disabled={state.loading}
          >
            <RefreshCw /> Làm mới
          </Button>
        }
      />
      <SupportCard>
        <div className="grid gap-3 border-b border-border p-4 sm:grid-cols-[1fr_1fr_10rem_auto]">
          <Input
            aria-label="Tìm nhật ký"
            placeholder="Từ khóa hoặc mã truy vết"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && applyFilters()}
          />
          <Input
            aria-label="Loại sự kiện"
            placeholder="Loại sự kiện"
            value={eventType}
            onChange={(event) => setEventType(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && applyFilters()}
          />
          <select
            aria-label="Hành động"
            className="h-10 rounded-md border border-border bg-white px-3 text-sm"
            value={action}
            onChange={(event) => setAction(event.target.value as typeof action)}
          >
            <option value="">Mọi hành động</option>
            <option value="PUBLISH">Gửi</option>
            <option value="RECEIVE">Nhận</option>
          </select>
          <Button variant="outline" onClick={applyFilters}>
            <Search /> Tìm
          </Button>
        </div>
        {state.loading && <SupportStateBlock state="loading" />}
        {!state.loading && state.error && (
          <SupportStateBlock
            state="error"
            description={state.error.message}
            onRetry={state.refresh}
          />
        )}
        {!state.loading && !state.error && !logs.length && (
          <SupportStateBlock
            state="empty"
            title="Không tìm thấy nhật ký"
            description="Thử thay đổi từ khóa hoặc bộ lọc."
          />
        )}
        {!state.loading && logs.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="border-b border-border text-xs text-muted-foreground">
                <tr>
                  <th className="p-3">Thời gian</th>
                  <th className="p-3">Hành động</th>
                  <th className="p-3">Sự kiện</th>
                  <th className="p-3">Người thao tác</th>
                  <th className="p-3">Mã truy vết</th>
                  <th className="p-3">Chi tiết</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((entry) => (
                  <tr
                    key={entry.id}
                    className="border-b border-border last:border-0"
                  >
                    <td className="whitespace-nowrap p-3">
                      {date(entry.createdAt)}
                    </td>
                    <td className="p-3">
                      {entry.action === "PUBLISH" ? "Gửi" : "Nhận"}
                    </td>
                    <td className="p-3">{entry.eventType}</td>
                    <td className="p-3">{entry.operator}</td>
                    <td className="p-3 font-mono text-xs">
                      {entry.traceId ?? "—"}
                    </td>
                    <td className="p-3">
                      {canViewDetail && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => state.select(entry.id)}
                        >
                          Xem
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {state.data && (
          <SupportPagination
            page={state.data.pagination.page}
            totalPages={state.data.pagination.totalPages}
            total={state.data.pagination.total}
            limit={state.data.pagination.limit}
            onPageChange={(page) => state.setQuery({ ...state.query, page })}
          />
        )}
      </SupportCard>
      <Dialog
        open={Boolean(state.selected) || state.detailLoading}
        onOpenChange={(open) => !open && state.setSelected(null)}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          {state.detailLoading ? (
            <SupportStateBlock state="loading" />
          ) : (
            state.selected && <EventLogDetailView log={state.selected} />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}

function EventLogDetailView({ log }: { log: EventLogDetail }) {
  return (
    <>
      <DialogHeader>
        <DialogTitle>Chi tiết sự kiện</DialogTitle>
        <DialogDescription>{log.eventType}</DialogDescription>
      </DialogHeader>
      <dl className="grid gap-4 py-3 sm:grid-cols-2">
        <SupportField
          label="Hành động"
          value={log.action === "PUBLISH" ? "Gửi" : "Nhận"}
        />
        <SupportField label="Mã sự kiện" value={log.eventId} mono />
        <SupportField label="Người thao tác" value={log.operator} />
        <SupportField
          label="Mã truy vết"
          value={log.traceId ?? "Chưa có"}
          mono
        />
        <SupportField label="Thời gian" value={date(log.createdAt)} />
        <div className="sm:col-span-2">
          <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
            Nội dung
          </dt>
          <dd className="mt-2 max-h-96 overflow-auto rounded-lg bg-slate-50 p-3">
            <pre className="whitespace-pre-wrap break-words text-xs">
              {JSON.stringify(log.message, null, 2)}
            </pre>
          </dd>
        </div>
      </dl>
    </>
  );
}
