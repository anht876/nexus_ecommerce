import React, { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { updateAdminUser } from "../../../api/adminApi";
import type { AdminUser } from "../../../types/adminType";
import type { SupportEditUserForm } from "../../../types/supportType";
import { toDateInputValue } from "../../../lib/format";
import { describeApiError } from "../../../utils/supportMessages";
import { Button } from "../../ui/button";
import { RoleBadge } from "../SupportBadges";
import { SupportModal } from "../SupportShell";

type SupportUserEditModalProps = {
  user: AdminUser;
  onClose: () => void;
  onSaved: (user: AdminUser) => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
};

const inputClass =
  "w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100";

const labelClass = "mb-1 block text-xs font-bold text-slate-700";

function buildForm(user: AdminUser): SupportEditUserForm {
  return {
    fullName: user.fullName || "",
    email: user.email || "",
    gender: user.gender || "UNSPECIFIED",
    dateOfBirth: toDateInputValue(user.dateOfBirth),
    address: user.address || "",
  };
}

function validate(form: SupportEditUserForm): Record<string, string> {
  const errors: Record<string, string> = {};
  if (form.fullName.trim().length < 2) {
    errors.fullName = "Họ và tên phải có ít nhất 2 ký tự.";
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
    errors.email = "Địa chỉ email chưa đúng định dạng.";
  }
  if (!form.dateOfBirth) {
    errors.dateOfBirth = "Vui lòng chọn ngày sinh.";
  } else if (new Date(form.dateOfBirth) > new Date()) {
    errors.dateOfBirth = "Ngày sinh không thể ở tương lai.";
  }
  if (!form.address.trim()) {
    errors.address = "Vui lòng nhập địa chỉ.";
  }
  return errors;
}

export function SupportUserEditModal({
  user,
  onClose,
  onSaved,
  onSuccess,
  onError,
}: SupportUserEditModalProps) {
  const [form, setForm] = useState<SupportEditUserForm>(() => buildForm(user));
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const patch = (next: Partial<SupportEditUserForm>) => {
    setForm((previous) => ({ ...previous, ...next }));
    setFieldErrors((previous) => {
      const nextErrors = { ...previous };
      Object.keys(next).forEach((field) => delete nextErrors[field]);
      return nextErrors;
    });
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const invalid = validate(form);
    if (Object.keys(invalid).length > 0) {
      setFieldErrors(invalid);
      return;
    }
    setFieldErrors({});

    const payload = {
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      gender: form.gender,
      dateOfBirth: form.dateOfBirth,
      address: form.address.trim(),
    };

    setSaving(true);
    updateAdminUser(user.id, payload)
      .then((updated) => {
        onSaved(updated);
        onSuccess(`Đã cập nhật thông tin của ${updated.fullName}.`);
        onClose();
      })
      .catch((requestError) => {
        onError(
          describeApiError(
            requestError,
            "Không cập nhật được thông tin. Vui lòng thử lại.",
          ),
        );
      })
      .finally(() => setSaving(false));
  };

  return (
    <SupportModal
      title="Cập nhật thông tin người dùng"
      subtitle={user.email}
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={onClose}
            disabled={saving}
          >
            Hủy
          </Button>
          <Button
            size="sm"
            form="support-user-edit"
            type="submit"
            disabled={saving}
            className="bg-sky-600 text-xs hover:bg-sky-700"
          >
            {saving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Save className="h-3.5 w-3.5" />
            )}
            Lưu thay đổi
          </Button>
        </>
      }
    >
      <form
        id="support-user-edit"
        onSubmit={handleSubmit}
        className="space-y-4"
      >
        <div>
          <label className={labelClass} htmlFor="support-full-name">
            Họ và tên
          </label>
          <input
            id="support-full-name"
            value={form.fullName}
            onChange={(event) => patch({ fullName: event.target.value })}
            aria-invalid={Boolean(fieldErrors.fullName)}
            aria-describedby={
              fieldErrors.fullName ? "support-full-name-error" : undefined
            }
            className={`${inputClass} ${fieldErrors.fullName ? "border-danger focus:border-danger focus:ring-danger/30" : ""}`}
          />
          {fieldErrors.fullName && (
            <p
              id="support-full-name-error"
              className="mt-1 text-xs text-danger"
            >
              {fieldErrors.fullName}
            </p>
          )}
        </div>

        <div>
          <label className={labelClass} htmlFor="support-email">
            Email
          </label>
          <input
            id="support-email"
            type="email"
            value={form.email}
            onChange={(event) => patch({ email: event.target.value })}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={
              fieldErrors.email ? "support-email-error" : undefined
            }
            className={`${inputClass} ${fieldErrors.email ? "border-danger focus:border-danger focus:ring-danger/30" : ""}`}
          />
          {fieldErrors.email && (
            <p id="support-email-error" className="mt-1 text-xs text-danger">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="support-gender">
              Giới tính
            </label>
            <select
              id="support-gender"
              value={form.gender}
              onChange={(event) => patch({ gender: event.target.value })}
              className={`${inputClass} bg-white`}
            >
              <option value="UNSPECIFIED">Chưa xác định</option>
              <option value="MALE">Nam</option>
              <option value="FEMALE">Nữ</option>
              <option value="OTHER">Khác</option>
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="support-dob">
              Ngày sinh
            </label>
            <input
              id="support-dob"
              type="date"
              value={form.dateOfBirth}
              onChange={(event) => patch({ dateOfBirth: event.target.value })}
              aria-invalid={Boolean(fieldErrors.dateOfBirth)}
              aria-describedby={
                fieldErrors.dateOfBirth ? "support-dob-error" : undefined
              }
              className={`${inputClass} ${fieldErrors.dateOfBirth ? "border-danger focus:border-danger focus:ring-danger/30" : ""}`}
            />
            {fieldErrors.dateOfBirth && (
              <p id="support-dob-error" className="mt-1 text-xs text-danger">
                {fieldErrors.dateOfBirth}
              </p>
            )}
          </div>
        </div>

        <div>
          <label className={labelClass} htmlFor="support-address">
            Địa chỉ
          </label>
          <textarea
            id="support-address"
            rows={2}
            value={form.address}
            onChange={(event) => patch({ address: event.target.value })}
            aria-invalid={Boolean(fieldErrors.address)}
            aria-describedby={
              fieldErrors.address ? "support-address-error" : undefined
            }
            className={`${inputClass} resize-none ${fieldErrors.address ? "border-danger focus:border-danger focus:ring-danger/30" : ""}`}
          />
          {fieldErrors.address && (
            <p id="support-address-error" className="mt-1 text-xs text-danger">
              {fieldErrors.address}
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
            Vai trò hiện tại
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1">
            {(user.roles?.length ? user.roles : ["BUYER"]).map((role) => (
              <RoleBadge key={role} role={role} />
            ))}
          </div>
          <p className="mt-2 text-[11px] text-slate-500">
            Vai trò và số điện thoại không thuộc phạm vi chỉnh sửa của bộ phận
            hỗ trợ.
          </p>
        </div>
      </form>
    </SupportModal>
  );
}
