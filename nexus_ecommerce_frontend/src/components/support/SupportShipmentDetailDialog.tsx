import { useState } from "react";
import { updateSupportShipmentStatus } from "../../api/supportOperationsApi";
import type {
  Shipment,
  ShipmentEvent,
} from "../../types/supportOperationsType";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { SupportField } from "./SupportShell";

type Props = {
  shipment: Shipment | null;
  events: ShipmentEvent[];
  canUpdate: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onUpdated: () => void;
  onLoadEvents: (shipmentId: string) => Promise<void>;
};
const statuses = [
  "READY_FOR_PICKUP",
  "PICKED_UP",
  "IN_TRANSIT",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "FAILED",
  "RETURNED",
  "CANCELLED",
];

export function SupportShipmentDetailDialog({
  shipment,
  events,
  canUpdate,
  onClose,
  onSuccess,
  onError,
  onUpdated,
  onLoadEvents,
}: Props) {
  const [status, setStatus] = useState("IN_TRANSIT");
  const [confirm, setConfirm] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const loadEvents = () => {
    if (!shipment) return;
    setEventsError(null);
    onLoadEvents(shipment.id).catch((error: Error) =>
      setEventsError(error.message),
    );
  };
  const updateStatus = () => {
    if (!shipment) return;
    const payload = {
      externalStatus: status,
      carrierEventId: crypto.randomUUID(),
    };
    setUpdating(true);
    updateSupportShipmentStatus(shipment.id, payload)
      .then(() => {
        onSuccess("Đã cập nhật trạng thái vận đơn.");
        setConfirm(false);
        onClose();
        onUpdated();
      })
      .catch((error: Error) => onError(error.message))
      .finally(() => setUpdating(false));
  };

  return (
    <Dialog
      open={Boolean(shipment)}
      onOpenChange={(open) => !open && onClose()}
    >
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Chi tiết vận đơn</DialogTitle>
          <DialogDescription>Thông tin và lịch sử theo dõi.</DialogDescription>
        </DialogHeader>
        {shipment && (
          <div className="space-y-4">
            {eventsError && (
              <p role="alert" className="text-sm text-destructive">
                {eventsError}
              </p>
            )}
            <dl className="grid gap-3 sm:grid-cols-2">
              <SupportField label="Mã vận đơn" value={shipment.id} mono />
              <SupportField label="Mã đơn hàng" value={shipment.orderId} mono />
              <SupportField
                label="Đơn vị vận chuyển"
                value={shipment.carrier}
              />
              <SupportField
                label="Mã theo dõi"
                value={shipment.trackingNumber ?? "Chưa có"}
              />
              <SupportField label="Trạng thái" value={shipment.status} />
            </dl>
            <section>
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold">Lịch sử cập nhật</h3>
                <Button size="sm" variant="outline" onClick={loadEvents}>
                  Tải lại
                </Button>
              </div>
              {events.map((event) => (
                <div
                  key={event.id}
                  className="border-b border-border py-2 text-sm"
                >
                  {event.externalStatus} → {event.internalStatus}{" "}
                  <span className="text-xs text-slate-500">
                    {event.occurredAt ?? ""}
                  </span>
                </div>
              ))}
            </section>
            {canUpdate && (
              <div className="flex gap-2">
                <select
                  aria-label="Trạng thái mới"
                  className="h-10 min-w-0 flex-1 rounded-md border border-border bg-white px-3 text-sm"
                  value={status}
                  onChange={(event) => setStatus(event.target.value)}
                >
                  {statuses.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
                <Button disabled={updating} onClick={() => setConfirm(true)}>
                  Cập nhật
                </Button>
              </div>
            )}
            <Dialog
              open={confirm}
              onOpenChange={(open) => !open && !updating && setConfirm(false)}
            >
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Xác nhận cập nhật</DialogTitle>
                  <DialogDescription>
                    Đặt trạng thái vận đơn thành {status}?
                  </DialogDescription>
                </DialogHeader>
                <div className="flex justify-end gap-2">
                  <Button
                    variant="outline"
                    disabled={updating}
                    onClick={() => setConfirm(false)}
                  >
                    Quay lại
                  </Button>
                  <Button disabled={updating} onClick={updateStatus}>
                    {updating ? "Đang cập nhật..." : "Xác nhận"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
