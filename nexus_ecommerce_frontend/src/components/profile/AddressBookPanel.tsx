import React, { useEffect, useState } from "react";
import {
  createMyAddress,
  deleteMyAddress,
  getMyAddresses,
  updateMyAddress,
} from "../../api/profileApi";
import type {
  AddressInput,
  AddressUpdateInput,
  UserAddress,
} from "../../types/authType";
import { ConfirmDialog } from "../ConfirmDialog";
import { AddressForm } from "./AddressForm";
import { AddressList } from "./AddressList";

type AddressBookPanelProps = {
  onNotice: (type: "success" | "error", text: string) => void;
};

type AddressForm = AddressInput;

const emptyForm: AddressForm = {
  label: "Nhà riêng",
  recipientName: "",
  phone: "",
  addressLine1: "",
  addressLine2: "",
  ward: "",
  district: "",
  province: "",
  postalCode: "",
  countryCode: "VN",
  isDefault: false,
};

function toForm(address: UserAddress): AddressForm {
  return {
    label: address.label,
    recipientName: address.recipientName,
    phone: address.phone,
    addressLine1: address.addressLine1,
    addressLine2: address.addressLine2 || "",
    ward: address.ward || "",
    district: address.district || "",
    province: address.province,
    postalCode: address.postalCode || "",
    countryCode: address.countryCode,
    isDefault: address.isDefault,
  };
}

function validate(form: AddressForm): string {
  if (form.recipientName.trim().length < 2)
    return "Vui lòng nhập tên người nhận hợp lệ.";
  if (!/^\+?[0-9]{8,15}$/.test(form.phone.trim()))
    return "Vui lòng nhập số điện thoại hợp lệ.";
  if (form.addressLine1.trim().length < 2)
    return "Vui lòng nhập địa chỉ cụ thể.";
  if (form.province.trim().length < 2)
    return "Vui lòng nhập tỉnh hoặc thành phố.";
  return "";
}

export function AddressBookPanel({ onNotice }: AddressBookPanelProps) {
  const [addresses, setAddresses] = useState<UserAddress[]>([]);
  const [form, setForm] = useState<AddressForm>(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<UserAddress | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState("");

  const load = async () => {
    setLoading(true);
    try {
      const result = await getMyAddresses();
      setAddresses(result.items);
    } catch {
      onNotice("error", "Không thể tải sổ địa chỉ. Vui lòng thử lại sau.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const updateField = (field: keyof AddressForm, value: string | boolean) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const resetForm = () => {
    setForm(emptyForm);
    setEditingId(null);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const error = validate(form);
    if (error) {
      onNotice("error", error);
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...form,
        label: form.label.trim() || "Nhà riêng",
        recipientName: form.recipientName.trim(),
        phone: form.phone.trim(),
        addressLine1: form.addressLine1.trim(),
        addressLine2: form.addressLine2?.trim() || undefined,
        ward: form.ward?.trim() || undefined,
        district: form.district?.trim() || undefined,
        province: form.province.trim(),
        postalCode: form.postalCode?.trim() || undefined,
        countryCode: form.countryCode.trim().toUpperCase(),
      };
      if (editingId) {
        const updated = await updateMyAddress(
          editingId,
          payload satisfies AddressUpdateInput,
        );
        setAddresses((current) =>
          current.map((address) =>
            address.id === updated.id ? updated : address,
          ),
        );
        onNotice("success", "Địa chỉ đã được cập nhật.");
      } else {
        const created = await createMyAddress(payload);
        setAddresses((current) => [
          created,
          ...current.map((address) =>
            created.isDefault ? { ...address, isDefault: false } : address,
          ),
        ]);
        onNotice("success", "Địa chỉ mới đã được thêm.");
      }
      resetForm();
    } catch {
      onNotice(
        "error",
        "Không thể lưu địa chỉ. Vui lòng kiểm tra thông tin và thử lại.",
      );
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    if (!removeTarget) return;
    setRemoving(true);
    setRemoveError("");
    deleteMyAddress(removeTarget.id)
      .then(() => load())
      .then(() => {
        setRemoveTarget(null);
        onNotice("success", "Địa chỉ đã được xoá.");
      })
      .catch(() => {
        const message = "Không thể xoá địa chỉ. Vui lòng thử lại sau.";
        setRemoveError(message);
        onNotice("error", message);
      })
      .finally(() => setRemoving(false));
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-border pb-4">
        <h2 className="text-lg font-extrabold text-heading">Sổ địa chỉ</h2>
        <p className="text-xs text-muted mt-1">
          Lưu địa chỉ nhận hàng để hoàn tất giao dịch nhanh hơn.
        </p>
      </div>
      <AddressList
        addresses={addresses}
        loading={loading}
        onEdit={(address) => {
          setEditingId(address.id);
          setForm(toForm(address));
        }}
        onRemove={setRemoveTarget}
      />
      <AddressForm
        form={form}
        editing={Boolean(editingId)}
        saving={saving}
        onChange={updateField}
        onCancel={resetForm}
        onSubmit={submit}
      />
      <ConfirmDialog
        open={removeTarget !== null}
        title="Xóa địa chỉ?"
        description={
          removeTarget
            ? `Bạn có chắc muốn xóa địa chỉ ${removeTarget.label} không?`
            : ""
        }
        confirmLabel="Xóa"
        busy={removing}
        errorMessage={removeError}
        onConfirm={remove}
        onCancel={() => {
          setRemoveTarget(null);
          setRemoveError("");
        }}
      />
    </div>
  );
}
