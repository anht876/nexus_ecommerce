import React, { useRef, useState } from "react";
import { useToast } from "../components/ToastProvider";
import { User, Mail, Info, ExternalLink } from "lucide-react";
import { requestPasswordReset } from "../api/authApi";
import type { AuthView } from "../types/appType";
import { Button } from "../components/ui/button";

interface ForgotPasswordViewProps {
  onNavigate: (view: AuthView) => void;
  email: string;
  setEmail: (email: string) => void;
  onResetTokenReceived: (resetToken: string) => void;
}

export const ForgotPasswordView: React.FC<ForgotPasswordViewProps> = ({
  onNavigate,
  email,
  setEmail,
  onResetTokenReceived,
}) => {
  const [loading, setLoading] = useState(false);
  const [emailError, setEmailError] = useState("");
  const { error: showError } = useToast();
  const emailRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailError("");
    if (!email.trim()) {
      setEmailError("Vui lòng nhập email.");
      emailRef.current?.focus();
      return;
    }
    setLoading(true);
    try {
      const result = await requestPasswordReset(email.trim());
      onResetTokenReceived(result.development?.resetToken || "");
      onNavigate("verify-code");
    } catch {
      showError("Không thể gửi mã khôi phục. Vui lòng thử lại sau.");
    } finally {
      setLoading(false);
    }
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
          <div className="flex items-center gap-2 text-primary">
            <span className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold">
              1
            </span>
            <span>Email</span>
          </div>
          <div className="w-10 h-0.5 bg-border" />
          <div className="flex items-center gap-2 text-subtle">
            <span className="w-6 h-6 rounded-full border border-border-strong text-subtle flex items-center justify-center text-xs">
              2
            </span>
            <span>Xác minh</span>
          </div>
          <div className="w-10 h-0.5 bg-border" />
          <div className="flex items-center gap-2 text-subtle">
            <span className="w-6 h-6 rounded-full border border-border-strong text-subtle flex items-center justify-center text-xs">
              3
            </span>
            <span>Mật khẩu</span>
          </div>
        </div>

        <div className="text-center mb-6">
          <h1 className="text-2xl font-extrabold text-heading tracking-tight mb-2">
            Quên mật khẩu?
          </h1>
          <p className="text-xs text-muted leading-relaxed">
            Đừng lo, chúng tôi sẽ giúp bạn lấy lại quyền truy cập. Nhập email
            bạn dùng để đăng ký Nexus.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-dark">
              Email
            </label>
            <div className="relative">
              <input
                ref={emailRef}
                type="email"
                placeholder="Nhập địa chỉ email"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setEmailError("");
                }}
                aria-invalid={Boolean(emailError)}
                aria-describedby={emailError ? "forgot-email-error" : undefined}
                className={`w-full px-3.5 py-2.5 text-xs rounded-xl border focus:ring-2 outline-none pr-10 text-heading transition-all ${emailError ? "border-danger focus:border-danger focus:ring-danger/20" : "border-border-strong focus:border-primary focus:ring-primary/10"}`}
              />
              <Mail className="w-4 h-4 text-subtle absolute right-3.5 top-3 pointer-events-none" />
            </div>
          </div>

          {emailError && (
            <p id="forgot-email-error" className="text-xs text-danger">
              {emailError}
            </p>
          )}

          <div className="p-3 bg-info-surface border border-info-border rounded-xl flex items-start gap-2.5 text-xs text-primary-hover">
            <Info className="w-4 h-4 shrink-0 text-primary mt-0.5" />
            <span>
              Nếu email này được đăng ký, bạn sẽ nhận được mã khôi phục. Hãy
              kiểm tra cả thư mục thư rác.
            </span>
          </div>

          <Button
            type="submit"
            disabled={loading}
            className="w-full h-auto py-2.5 rounded-xl text-xs shadow-md shadow-indigo-100 active:scale-[0.99] mt-2 disabled:opacity-75"
          >
            {loading ? (
              <span>Đang gửi mã...</span>
            ) : (
              <>
                <span>Gửi mã</span>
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
