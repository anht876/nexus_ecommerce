import { useState } from "react";
import { ClipboardList, RefreshCw } from "lucide-react";
import {
  cancelSupportOrder,
  refundSupportOrder,
} from "../../api/supportOperationsApi";
import { useSupportOrders } from "../../hooks/useSupportOrders";
import { hasPrivilege } from "../../utils/tokenUtils";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { SupportSectionHeader } from "./SupportShell";
import { SupportStateBlock } from "./SupportStateBlock";
import { SupportOrderList } from "./SupportOrderList";
import { SupportOrderDetail } from "./SupportOrderDetail";

type Props = {
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
};

export function SupportOrdersView({ onSuccess, onError }: Props) {
  const canCancel = hasPrivilege("ORDER.CANCEL");
  const canRefund = hasPrivilege("ORDER.REFUND");
  const canViewDetail = hasPrivilege("ORDER.VIEW");
  const state = useSupportOrders();
  const [confirmAction, setConfirmAction] = useState<
    "cancel" | "refund" | null
  >(null);
  const [submitting, setSubmitting] = useState(false);
  const selected = state.selected;
  const eligibleForCancel =
    selected &&
    ["PENDING_PAYMENT", "PAID", "PROCESSING"].includes(selected.status);
  const eligibleForRefund =
    selected &&
    ["PAID", "COMPLETED", "PARTIALLY_REFUNDED"].includes(selected.status);

  const confirm = () => {
    if (!selected || !confirmAction) return;
    setSubmitting(true);
    const request =
      confirmAction === "cancel"
        ? cancelSupportOrder(selected.id)
        : refundSupportOrder(selected.id, {
            reasonCode: "SUPPORT_REQUEST",
            reason: "Yêu cầu được Support xử lý.",
          });
    request
      .then(() => {
        onSuccess(
          confirmAction === "cancel"
            ? "Đã gửi yêu cầu hủy đơn hàng."
            : "Đã hoàn tiền vào Ví Nexus của người mua.",
        );
        setSubmitting(false);
        setConfirmAction(null);
        state.setSelected(null);
        state.refresh();
      })
      .catch((error: Error) => {
        setSubmitting(false);
        onError(error.message);
      });
  };

  return (
    <>
      <SupportSectionHeader
        icon={ClipboardList}
        title="Quản lý đơn hàng"
        description="Tra cứu đơn hàng và xử lý yêu cầu hủy hoặc hoàn tiền theo quyền được cấp."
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
      <SupportOrderList state={state} canViewDetail={canViewDetail} />
      <Dialog
        open={Boolean(selected) || state.detailLoading}
        onOpenChange={(open) => !open && state.setSelected(null)}
      >
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          {state.detailLoading ? (
            <SupportStateBlock state="loading" />
          ) : (
            selected && (
              <>
                <DialogHeader>
                  <DialogTitle>{selected.orderNumber}</DialogTitle>
                  <DialogDescription>
                    Chi tiết và lịch sử xử lý đơn hàng.
                  </DialogDescription>
                </DialogHeader>
                <SupportOrderDetail order={selected} />
                <div className="flex flex-wrap justify-end gap-2">
                  {canCancel && eligibleForCancel && (
                    <Button
                      variant="destructive"
                      onClick={() => setConfirmAction("cancel")}
                    >
                      Hủy đơn
                    </Button>
                  )}
                  {canRefund && eligibleForRefund && (
                    <Button onClick={() => setConfirmAction("refund")}>
                      Hoàn tiền
                    </Button>
                  )}
                </div>
              </>
            )
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => !open && !submitting && setConfirmAction(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {confirmAction === "cancel"
                ? "Xác nhận hủy đơn"
                : "Xác nhận hoàn tiền"}
            </DialogTitle>
            <DialogDescription>
              {confirmAction === "cancel"
                ? `Gửi yêu cầu hủy đơn ${selected?.orderNumber}?`
                : `Hoàn tiền đơn ${selected?.orderNumber} vào Ví Nexus của người mua?`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              disabled={submitting}
              onClick={() => setConfirmAction(null)}
            >
              Quay lại
            </Button>
            <Button
              variant={confirmAction === "cancel" ? "destructive" : "default"}
              disabled={submitting}
              onClick={confirm}
            >
              {submitting ? "Đang xử lý..." : "Xác nhận"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
