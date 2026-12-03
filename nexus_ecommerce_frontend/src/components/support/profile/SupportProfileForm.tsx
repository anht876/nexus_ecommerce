import React, { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { updateMyProfile } from "../../../api/profileApi";
import type { UserProfile } from "../../../types/authType";
import type { SupportEditUserForm } from "../../../types/supportType";
import { toDateInputValue } from "../../../lib/format";
import { describeApiError } from "../../../utils/supportMessages";
import { Button } from "../../ui/button";

type SupportProfileFormProps = {
  profile: UserProfile;
  onSaved: (profile: UserProfile) => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
};

const inputClass =
  "w-full rounded-lg border border-slate-300 p-2.5 text-xs text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100";

const labelClass = "mb-1 block text-xs font-bold text-slate-700";

export function SupportProfileForm({
  profile,
  onSaved,
  onSuccess,
  onError,
}: SupportProfileFormProps) {
  const [form, setForm] = useState<SupportEditUserForm>({
    fullName: profile.fullName || "",
    email: profile.email || "",
    gender: profile.gender || "UNSPECIFIED",
    dateOfBirth: toDateInputValue(profile.dateOfBirth),
    address: profile.address || "",
  });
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

    const nextErrors: Record<string, string> = {};
    if (form.fullName.trim().length < 2) {
      nextErrors.fullName = "Họ và tên phải có ít nhất 2 ký tự.";
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      nextErrors.email = "Địa chỉ email chưa đúng định dạng.";
    }
    if (!form.dateOfBirth) {
      nextErrors.dateOfBirth = "Vui lòng chọn ngày sinh.";
    }
    if (!form.address.trim()) {
      nextErrors.address = "Vui lòng nhập địa chỉ.";
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      return;
    }

    const payload = {
      fullName: form.fullName.trim(),
      email: form.email.trim(),
      gender: form.gender as UserProfile["gender"],
      dateOfBirth: form.dateOfBirth,
      address: form.address.trim(),
    };

    setFieldErrors({});
    setSaving(true);
    updateMyProfile(payload)
      .then((updated) => {
        onSaved(updated);
        onSuccess("Đã cập nhật thông tin cá nhân của bạn.");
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
    <form onSubmit={handleSubmit} className="space-y-4 p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={labelClass} htmlFor="staff-full-name">
            Họ và tên
          </label>
          <input
            id="staff-full-name"
            value={form.fullName}
            onChange={(event) => patch({ fullName: event.target.value })}
            aria-invalid={Boolean(fieldErrors.fullName)}
            aria-describedby={
              fieldErrors.fullName ? "staff-full-name-error" : undefined
            }
            className={`${inputClass} ${fieldErrors.fullName ? "border-danger focus:border-danger focus:ring-danger/30" : ""}`}
          />
          {fieldErrors.fullName && (
            <p id="staff-full-name-error" className="mt-1 text-xs text-danger">
              {fieldErrors.fullName}
            </p>
          )}
        </div>
        <div>
          <label className={labelClass} htmlFor="staff-email">
            Email
          </label>
          <input
            id="staff-email"
            type="email"
            value={form.email}
            onChange={(event) => patch({ email: event.target.value })}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={
              fieldErrors.email ? "staff-email-error" : undefined
            }
            className={`${inputClass} ${fieldErrors.email ? "border-danger focus:border-danger focus:ring-danger/30" : ""}`}
          />
          {fieldErrors.email && (
            <p id="staff-email-error" className="mt-1 text-xs text-danger">
              {fieldErrors.email}
            </p>
          )}
        </div>
        <div>
          <label className={labelClass} htmlFor="staff-gender">
            Giới tính
          </label>
          <select
            id="staff-gender"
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
          <label className={labelClass} htmlFor="staff-dob">
            Ngày sinh
          </label>
          <input
            id="staff-dob"
            type="date"
            value={form.dateOfBirth}
            onChange={(event) => patch({ dateOfBirth: event.target.value })}
            aria-invalid={Boolean(fieldErrors.dateOfBirth)}
            aria-describedby={
              fieldErrors.dateOfBirth ? "staff-dob-error" : undefined
            }
            className={`${inputClass} ${fieldErrors.dateOfBirth ? "border-danger focus:border-danger focus:ring-danger/30" : ""}`}
          />
          {fieldErrors.dateOfBirth && (
            <p id="staff-dob-error" className="mt-1 text-xs text-danger">
              {fieldErrors.dateOfBirth}
            </p>
          )}
        </div>
      </div>

      <div>
        <label className={labelClass} htmlFor="staff-address">
          Địa chỉ
        </label>
        <textarea
          id="staff-address"
          rows={2}
          value={form.address}
          onChange={(event) => patch({ address: event.target.value })}
          aria-invalid={Boolean(fieldErrors.address)}
          aria-describedby={
            fieldErrors.address ? "staff-address-error" : undefined
          }
          className={`${inputClass} resize-none ${fieldErrors.address ? "border-danger focus:border-danger focus:ring-danger/30" : ""}`}
        />
        {fieldErrors.address && (
          <p id="staff-address-error" className="mt-1 text-xs text-danger">
            {fieldErrors.address}
          </p>
        )}
      </div>

      <div className="flex justify-end">
        <Button
          type="submit"
          size="sm"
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
      </div>
    </form>
  );
}
