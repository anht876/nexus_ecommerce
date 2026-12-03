import { Edit2, Lock, User } from "lucide-react";
import { Button } from "../ui/button";
import type {
  ProfileGender,
  UpdateProfileInput,
  UserProfile,
} from "../../types/authType";

type ProfileForm = UpdateProfileInput;

type ProfileFormPanelProps = {
  profile: UserProfile;
  form: ProfileForm;
  editing: boolean;
  saving: boolean;
  genderLabels: Record<ProfileGender, string>;
  today: string;
  onChange: (field: keyof ProfileForm, value: string) => void;
  onEdit: () => void;
  onCancel: () => void;
  onSubmit: (event: React.FormEvent) => void;
};

export function ProfileFormPanel({
  profile,
  form,
  editing,
  saving,
  genderLabels,
  today,
  onChange,
  onEdit,
  onCancel,
  onSubmit,
}: ProfileFormPanelProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="flex items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h2 className="text-lg font-extrabold text-heading">
            Thông tin tài khoản
          </h2>
          <p className="text-xs text-muted mt-1">
            Thông tin định danh và liên hệ được dùng cho giao dịch trên Nexus.
          </p>
        </div>
        {!editing && (
          <Button
            type="button"
            variant="outline"
            onClick={onEdit}
            className="h-auto inline-flex gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-text hover:text-primary hover:border-primary"
          >
            <Edit2 className="w-3.5 h-3.5" /> Chỉnh sửa
          </Button>
        )}
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Field
          label="Họ và tên"
          value={editing ? form.fullName : profile.fullName}
          editing={editing}
          onChange={(value) => onChange("fullName", value)}
        />
        <Field
          label="Email"
          type="email"
          value={editing ? form.email : profile.email}
          editing={editing}
          onChange={(value) => onChange("email", value)}
        />
        <Field label="Số điện thoại" value={profile.phone || "Chưa cập nhật"} />
        <Field
          label="Số CCCD"
          value={maskIdentityNumber(profile.identityNumber)}
        />
        {editing ? (
          <label className="space-y-1.5">
            <span className="text-xs font-semibold text-slate-dark">
              Giới tính
            </span>
            <select
              value={form.gender}
              onChange={(event) => onChange("gender", event.target.value)}
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none text-heading"
            >
              <option value="MALE">Nam</option>
              <option value="FEMALE">Nữ</option>
              <option value="OTHER">Khác</option>
              <option value="UNSPECIFIED">Chưa xác định</option>
            </select>
          </label>
        ) : (
          <Field label="Giới tính" value={genderLabels[profile.gender]} />
        )}
        {editing ? (
          <Field
            label="Ngày sinh"
            type="date"
            value={form.dateOfBirth}
            max={today}
            editing
            onChange={(value) => onChange("dateOfBirth", value)}
          />
        ) : (
          <Field label="Ngày sinh" value={formatDate(profile.dateOfBirth)} />
        )}
        <div className="md:col-span-2">
          <Field
            label="Địa chỉ"
            value={editing ? form.address : profile.address || "Chưa cập nhật"}
            editing={editing}
            multiline
            onChange={(value) => onChange("address", value)}
          />
        </div>
      </div>
      {editing && (
        <div className="flex justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            className="h-auto px-4 py-2 rounded-lg text-xs font-bold text-text"
          >
            Huỷ
          </Button>
          <Button
            type="submit"
            disabled={saving}
            className="h-auto px-4 py-2 rounded-lg text-xs font-bold disabled:opacity-60"
          >
            {saving ? "Đang lưu..." : "Lưu thay đổi"}
          </Button>
        </div>
      )}
    </form>
  );
}

function maskIdentityNumber(value?: string): string {
  if (!value) return "Chưa cập nhật";
  const compact = value.replace(/\s/g, "");
  return compact.length <= 4
    ? `•••• ${compact}`
    : `•••• •••• ${compact.slice(-4)}`;
}

function formatDate(value: string): string {
  const valueDate = value.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || "";
  const date = new Date(`${valueDate}T00:00:00`);
  if (!valueDate || Number.isNaN(date.getTime())) return "Chưa cập nhật";
  const [year, month, day] = valueDate.split("-");
  return `${day}/${month}/${year}`;
}

type FieldProps = {
  label: string;
  value: string;
  type?: string;
  editing?: boolean;
  multiline?: boolean;
  onChange?: (value: string) => void;
  max?: string;
};

function Field({
  label,
  value,
  type = "text",
  editing = false,
  multiline = false,
  onChange,
  max,
}: FieldProps) {
  return (
    <label className="space-y-1.5 block">
      <span className="text-xs font-semibold text-slate-dark">{label}</span>
      {editing && onChange ? (
        multiline ? (
          <textarea
            value={value}
            onChange={(event) => onChange(event.target.value)}
            rows={3}
            className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none text-heading resize-y"
          />
        ) : (
          <input
            type={type}
            value={value}
            max={max}
            onChange={(event) => onChange(event.target.value)}
            className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none text-heading"
          />
        )
      ) : (
        <div className="min-h-10 px-3.5 py-2.5 text-xs rounded-xl border border-border bg-surface text-heading break-words">
          {value}
        </div>
      )}
    </label>
  );
}
