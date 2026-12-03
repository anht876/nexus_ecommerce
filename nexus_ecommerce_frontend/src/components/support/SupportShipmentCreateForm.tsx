import { useState } from "react";
import { createSupportShipment } from "../../api/supportOperationsApi";
import type { ShipmentCreateInput } from "../../types/supportOperationsType";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { SupportCard } from "./SupportShell";

type Props = {
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onCreated: () => void;
};
type Form = Omit<ShipmentCreateInput, "shippingFee" | "address" | "parcel"> & {
  shippingFee: string;
  address: string;
  parcel: string;
};
const blankForm: Form = {
  orderId: "",
  warehouseId: "",
  carrier: "GHN",
  serviceType: "STANDARD",
  shippingFee: "0",
  address: "{}",
  parcel: "{}",
};
const warehouseIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function SupportShipmentCreateForm({
  onSuccess,
  onError,
  onCreated,
}: Props) {
  const [form, setForm] = useState(blankForm);
  const [creating, setCreating] = useState(false);

  const create = () => {
    const shippingFee = Number(form.shippingFee);
    if (
      !form.orderId.trim() ||
      !warehouseIdPattern.test(form.warehouseId.trim()) ||
      !Number.isSafeInteger(shippingFee) ||
      shippingFee < 0
    ) {
      onError("Kiểm tra mã đơn, mã kho và phí vận chuyển.");
      return;
    }

    let address: Record<string, unknown>;
    let parcel: Record<string, unknown>;
    try {
      address = JSON.parse(form.address);
      parcel = JSON.parse(form.parcel);
      if (
        !address ||
        Array.isArray(address) ||
        typeof address !== "object" ||
        !parcel ||
        Array.isArray(parcel) ||
        typeof parcel !== "object"
      )
        throw new Error();
    } catch {
      onError("Kiểm tra lại thông tin địa chỉ và kiện hàng.");
      return;
    }

    const payload: ShipmentCreateInput = {
      orderId: form.orderId.trim(),
      warehouseId: form.warehouseId.trim(),
      carrier: form.carrier,
      serviceType: form.serviceType,
      shippingFee,
      address,
      parcel,
    };
    setCreating(true);
    createSupportShipment(payload)
      .then(() => {
        onSuccess("Đã tạo vận đơn.");
        setForm(blankForm);
        onCreated();
      })
      .catch((error: Error) => onError(error.message))
      .finally(() => setCreating(false));
  };

  return (
    <SupportCard title="Tạo vận đơn">
      <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3">
        <Input
          placeholder="Mã đơn hàng"
          aria-label="Mã đơn hàng"
          value={form.orderId}
          onChange={(event) =>
            setForm({ ...form, orderId: event.target.value })
          }
        />
        <Input
          placeholder="Mã kho (UUID)"
          aria-label="Mã kho"
          value={form.warehouseId}
          onChange={(event) =>
            setForm({ ...form, warehouseId: event.target.value })
          }
        />
        <select
          aria-label="Đơn vị vận chuyển"
          className="h-10 rounded-md border border-border bg-white px-3 text-sm"
          value={form.carrier}
          onChange={(event) =>
            setForm({ ...form, carrier: event.target.value })
          }
        >
          <option value="GHN">GHN</option>
          <option value="GHTK">GHTK</option>
        </select>
        <Input
          placeholder="Dịch vụ"
          aria-label="Dịch vụ"
          value={form.serviceType}
          onChange={(event) =>
            setForm({ ...form, serviceType: event.target.value })
          }
        />
        <Input
          type="number"
          min="0"
          step="1"
          placeholder="Phí vận chuyển"
          aria-label="Phí vận chuyển"
          value={form.shippingFee}
          onChange={(event) =>
            setForm({ ...form, shippingFee: event.target.value })
          }
        />
        <Textarea
          aria-label="Địa chỉ giao hàng dạng JSON"
          placeholder="Địa chỉ giao hàng (JSON)"
          value={form.address}
          onChange={(event) =>
            setForm({ ...form, address: event.target.value })
          }
        />
        <Textarea
          aria-label="Thông tin kiện hàng dạng JSON"
          placeholder="Thông tin kiện hàng (JSON)"
          value={form.parcel}
          onChange={(event) => setForm({ ...form, parcel: event.target.value })}
        />
        <Button
          onClick={create}
          disabled={
            creating ||
            !form.orderId.trim() ||
            !warehouseIdPattern.test(form.warehouseId.trim())
          }
        >
          {creating ? "Đang tạo..." : "Tạo vận đơn"}
        </Button>
      </div>
    </SupportCard>
  );
}
