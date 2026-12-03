import { useState } from "react";
import type { Shipment } from "../../types/supportOperationsType";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { SupportPagination } from "./SupportPagination";
import { SupportStateBlock } from "./SupportStateBlock";

type Props = {
  shipments: Shipment[];
  loading: boolean;
  error: Error | null;
  onSelect: (shipment: Shipment) => void;
  onRetry: () => void;
};
const PAGE_SIZE = 10;

export function SupportShipmentTable({
  shipments,
  loading,
  error,
  onSelect,
  onRetry,
}: Props) {
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const filtered = shipments.filter((shipment) =>
    shipment.orderId.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageShipments = filtered.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );
  return (
    <section className="rounded-xl border border-border bg-white">
      <div className="border-b border-slate-200 p-4">
        <Input
          aria-label="Lọc mã đơn"
          placeholder="Lọc theo mã đơn hàng"
          value={filter}
          onChange={(event) => {
            setFilter(event.target.value);
            setPage(1);
          }}
        />
      </div>
      {loading && <SupportStateBlock state="loading" />}
      {!loading && error && (
        <SupportStateBlock
          state="error"
          description={error.message}
          onRetry={onRetry}
        />
      )}
      {!loading && !error && !filtered.length && (
        <SupportStateBlock
          state="empty"
          title="Chưa có vận đơn"
          description="Không tìm thấy vận đơn phù hợp."
        />
      )}
      {!loading && Boolean(filtered.length) && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-border text-xs text-muted-foreground">
              <tr>
                <th className="p-3">Mã vận đơn</th>
                <th className="p-3">Mã đơn</th>
                <th className="p-3">Đơn vị</th>
                <th className="p-3">Mã theo dõi</th>
                <th className="p-3">Trạng thái</th>
                <th className="p-3">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {pageShipments.map((shipment) => (
                <tr
                  key={shipment.id}
                  className="border-b border-border last:border-0"
                >
                  <td className="p-3 font-mono text-xs">{shipment.id}</td>
                  <td className="p-3 font-mono text-xs">{shipment.orderId}</td>
                  <td className="p-3">{shipment.carrier}</td>
                  <td className="p-3">{shipment.trackingNumber ?? "—"}</td>
                  <td className="p-3">{shipment.status}</td>
                  <td className="p-3">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onSelect(shipment)}
                    >
                      Chi tiết
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {filtered.length > 0 && (
        <SupportPagination
          page={currentPage}
          totalPages={totalPages}
          total={filtered.length}
          limit={PAGE_SIZE}
          onPageChange={setPage}
        />
      )}
    </section>
  );
}
