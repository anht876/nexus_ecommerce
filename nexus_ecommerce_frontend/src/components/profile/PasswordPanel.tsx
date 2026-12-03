import React from "react";
import { Button } from "../ui/button";
import { PasswordField } from "./PasswordField";

type PasswordPanelProps = {
  password: string;
  confirmation: string;
  showPassword: boolean;
  saving: boolean;
  onPasswordChange: (value: string) => void;
  onConfirmationChange: (value: string) => void;
  onToggleVisibility: () => void;
  onSubmit: (event: React.FormEvent) => void;
};

export function PasswordPanel({
  password,
  confirmation,
  showPassword,
  saving,
  onPasswordChange,
  onConfirmationChange,
  onToggleVisibility,
  onSubmit,
}: PasswordPanelProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="border-b border-border pb-4">
        <h2 className="text-lg font-extrabold text-heading">Đổi mật khẩu</h2>
        <p className="text-xs text-muted mt-1">
          Dùng mật khẩu mới có chữ hoa, chữ thường và chữ số.
        </p>
      </div>
      <PasswordField
        label="Mật khẩu mới"
        value={password}
        onChange={onPasswordChange}
        show={showPassword}
        onToggle={onToggleVisibility}
      />
      <PasswordField
        label="Xác nhận mật khẩu mới"
        value={confirmation}
        onChange={onConfirmationChange}
        show={showPassword}
        onToggle={onToggleVisibility}
      />
      <div className="text-[11px] text-muted">
        Mật khẩu phải có ít nhất 8 ký tự, một chữ hoa, một chữ thường và một chữ
        số.
      </div>
      <div className="flex justify-end">
        <Button
          type="submit"
          disabled={saving}
          className="h-auto px-4 py-2.5 rounded-lg text-xs font-bold disabled:opacity-60"
        >
          {saving ? "Đang cập nhật..." : "Cập nhật mật khẩu"}
        </Button>
      </div>
    </form>
  );
}
