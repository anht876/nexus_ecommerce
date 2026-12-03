import React, { useRef, useState } from "react";
import { useToast } from "../components/ToastProvider";
import {
  User,
  Eye,
  EyeOff,
  ShieldCheck,
  ExternalLink,
  Check,
  CheckCircle,
} from "lucide-react";
import { resetPassword } from "../api/authApi";
import type { AuthView } from "../types/appType";
import { Button } from "../components/ui/button";

interface ResetPasswordViewProps {
  onNavigate: (view: AuthView) => void;
  onResetSuccess?: () => void;
  email: string;
  resetToken: string;
}

export const ResetPasswordView: React.FC<ResetPasswordViewProps> = ({
  onNavigate,
  onResetSuccess,
  email,
  resetToken,
}) => {
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [fieldError, setFieldError] = useState("");
  const [loading, setLoading] = useState(false);
  const { error: showError } = useToast();
  const passwordRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFieldError("");
    if (password && confirmPassword && password !== confirmPassword) {
      setFieldError("Mật khẩu xác nhận không khớp. Vui lòng thử lại.");
      passwordRef.current?.focus();
      return;
    }
    if (!password || !confirmPassword) {
      setFieldError("Vui lòng nhập đầy đủ mật khẩu.");
      passwordRef.current?.focus();
      return;
    }
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(password)) {
      setFieldError(
        "Mật khẩu phải có ít nhất 8 ký tự, gồm chữ hoa, chữ thường và số.",
      );
      passwordRef.current?.focus();
      return;
    }
    if (!resetToken) {
      showError("Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn.");
      return;
    }
    setLoading(true);
    resetPassword(email, password, resetToken)
      .then(() => {
        onResetSuccess?.();
        onNavigate("success");
      })
      .catch((error) => {
        showError("Không thể cập nhật mật khẩu. Vui lòng thử lại sau.");
      })
      .finally(() => setLoading(false));
  };

  return (
    <div className="min-h-screen bg-white flex flex-col justify-between p-6 md:p-10 font-sans">
      {/* Top Bar */}
      <div className="w-full max-w-4xl mx-auto flex items-center justify-between text-xs text-text font-semibold">
        <div
          className="flex items-center gap-1.5 cursor-pointer hover:text-primary transition-colors"
          onClick={() => onNavigate("login")}
        >
          <img
            src="/nexus-logo-transparent-1024.png"
            alt="Nexus"
            className="h-7 w-7 rounded-md object-contain ring-1 ring-slate-200"
          />
          <span className="font-bold">NEXUS</span>
        </div>
        <button
          type="button"
          onClick={() => onNavigate("login")}
          className="flex items-center gap-1 text-text-secondary hover:text-primary transition-colors cursor-pointer"
        >
          <span>Xem trang công khai</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Main Content */}
      <div className="w-full max-w-[440px] mx-auto my-auto py-8">
        {/* Stepper */}
        <div className="flex items-center justify-between mb-8 max-w-xs mx-auto text-xs font-semibold">
          <div className="flex items-center gap-2 text-success">
            <span className="w-6 h-6 rounded-full bg-success text-white flex items-center justify-center text-xs font-bold">
              <Check className="w-3.5 h-3.5" />
            </span>
            <span>Email</span>
          </div>
          <div className="w-10 h-0.5 bg-success" />
          <div className="flex items-center gap-2 text-success">
            <span className="w-6 h-6 rounded-full bg-success text-white flex items-center justify-center text-xs font-bold">
              <Check className="w-3.5 h-3.5" />
            </span>
            <span>Xác minh</span>
          </div>
          <div className="w-10 h-0.5 bg-primary" />
          <div className="flex items-center gap-2 text-primary">
            <span className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold">
              3
            </span>
            <span>Mật khẩu</span>
          </div>
        </div>

        <div className="text-center mb-6">
          <h1 className="text-2xl font-extrabold text-heading tracking-tight mb-2">
            Đặt lại mật khẩu
          </h1>
          <p className="text-xs text-muted leading-relaxed">
            Chọn mật khẩu mới cho tài khoản Nexus của bạn. Bạn sẽ dùng mật khẩu
            này cho lần đăng nhập tiếp theo.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-dark block">
              Mật khẩu mới
            </label>
            <div className="relative">
              <input
                ref={passwordRef}
                type={showPass ? "text" : "password"}
                placeholder="Nhập mật khẩu mới"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setFieldError("");
                }}
                aria-invalid={Boolean(fieldError)}
                aria-describedby={
                  fieldError ? "reset-password-error" : undefined
                }
                className={`w-full px-3.5 py-2.5 text-xs rounded-xl border focus:ring-2 outline-none pr-10 text-heading transition-all ${fieldError ? "border-danger focus:border-danger focus:ring-danger/20" : "border-border-strong focus:border-primary focus:ring-primary/10"}`}
              />
              <button
                type="button"
                onClick={() => setShowPass(!showPass)}
                className="absolute right-3.5 top-3 text-subtle hover:text-text-secondary cursor-pointer"
                aria-label={showPass ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              >
                {showPass ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
            {fieldError && (
              <p id="reset-password-error" className="text-xs text-danger">
                {fieldError}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-dark block">
              Xác nhận mật khẩu mới
            </label>
            <div className="relative">
              <input
                type={showConfirm ? "text" : "password"}
                required
                placeholder="Nhập lại mật khẩu mới"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none pr-10 text-heading transition-all"
              />
              <button
                type="button"
                onClick={() => setShowConfirm(!showConfirm)}
                className="absolute right-3.5 top-3 text-subtle hover:text-text-secondary cursor-pointer"
                aria-label={showConfirm ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              >
                {showConfirm ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div className="p-3 bg-info-surface border border-info-border rounded-xl flex items-start gap-2.5 text-xs text-primary-hover">
            <ShieldCheck className="w-4 h-4 shrink-0 text-primary mt-0.5" />
            <span>
              Nên dùng mật khẩu riêng cho Nexus, kết hợp chữ, số và ký tự đặc
              biệt. Tránh thông tin cá nhân dễ đoán.
            </span>
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="w-full h-auto py-2.5 rounded-xl text-xs shadow-md shadow-indigo-100 active:scale-[0.99] mt-2 disabled:opacity-75"
          >
            {loading ? (
              <span className="flex items-center gap-1.5">
                <CheckCircle className="w-3.5 h-3.5 animate-spin" /> Đang cập
                nhật...
              </span>
            ) : (
              <>
                <span>Đặt lại mật khẩu</span>
                <span>→</span>
              </>
            )}
          </Button>
        </form>

        <div className="text-center mt-6">
          <button
            type="button"
            onClick={() => onNavigate("login")}
            className="text-xs font-semibold text-text-secondary hover:text-heading transition-colors cursor-pointer"
          >
            ← Quay lại đăng nhập
          </button>
        </div>
      </div>
    </div>
  );
};
