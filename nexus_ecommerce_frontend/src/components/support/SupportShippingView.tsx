import { RefreshCw, Truck } from "lucide-react";
import { useSupportShipments } from "../../hooks/useSupportOperations";
import { Button } from "../ui/button";
import { SupportSectionHeader } from "./SupportShell";
import { SupportShipmentCreateForm } from "./SupportShipmentCreateForm";
import { SupportShipmentDetailDialog } from "./SupportShipmentDetailDialog";
import { SupportShipmentTable } from "./SupportShipmentTable";

type Props = {
  canCreate: boolean;
  canUpdate: boolean;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
};

export function SupportShippingView({
  canCreate,
  canUpdate,
  onSuccess,
  onError,
}: Props) {
  const state = useSupportShipments();
  return (
    <>
      <SupportSectionHeader
        icon={Truck}
        title="Vận chuyển"
        description="Theo dõi vận đơn, tạo lô giao hàng và cập nhật trạng thái xử lý."
        actions={
          <Button
            size="sm"
            variant="outline"
            onClick={state.refresh}
            disabled={state.loading}
          >
            <RefreshCw /> Làm mới
          </Button>
        }
      />
      {canCreate && (
        <SupportShipmentCreateForm
          onSuccess={onSuccess}
          onError={onError}
          onCreated={state.refresh}
        />
      )}
      <SupportShipmentTable
        shipments={state.shipments}
        loading={state.loading}
        error={state.error}
        onSelect={state.select}
        onRetry={state.refresh}
      />
      <SupportShipmentDetailDialog
        shipment={state.selected}
        events={state.events}
        canUpdate={canUpdate}
        onClose={() => state.setSelected(null)}
        onSuccess={onSuccess}
        onError={onError}
        onUpdated={state.refresh}
        onLoadEvents={state.loadEvents}
      />
    </>
  );
}
