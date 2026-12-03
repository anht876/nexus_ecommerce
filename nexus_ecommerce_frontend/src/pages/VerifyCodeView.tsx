import React, { useRef, useState } from "react";
import { useToast } from "../components/ToastProvider";
import type { AuthView } from "../types/appType";
import { User, Mail, ExternalLink, Check } from "lucide-react";
import { Button } from "../components/ui/button";

interface VerifyCodeViewProps {
  onNavigate: (view: AuthView) => void;
  email: string;
  developmentResetToken?: string;
  onVerified?: (resetToken: string) => void;
}

export const VerifyCodeView: React.FC<VerifyCodeViewProps> = ({
  onNavigate,
  email,
  developmentResetToken = "",
  onVerified,
}) => {
  const [resetToken, setResetToken] = useState(developmentResetToken);
  const [tokenError, setTokenError] = useState("");
  const { error: showError } = useToast();
  const tokenRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const token = resetToken.trim();
    if (!token) {
      setTokenError("Vui lòng nhập mã khôi phục nhận được trong email.");
      tokenRef.current?.focus();
      return;
    }
    if (token.length < 32) {
      setTokenError("Mã khôi phục không hợp lệ. Mã phải có ít nhất 32 ký tự.");
      tokenRef.current?.focus();
      return;
    }
    setTokenError("");
    onVerified?.(token);
    onNavigate("reset-password");
  };

  return (
    <div className="min-h-screen bg-white flex flex-col justify-between p-6 md:p-10 font-sans">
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

      <div className="w-full max-w-[440px] mx-auto my-auto py-8">
        <div className="flex items-center justify-between mb-8 max-w-xs mx-auto text-xs font-semibold">
          <div className="flex items-center gap-2 text-success">
            <span className="w-6 h-6 rounded-full bg-success text-white flex items-center justify-center text-xs font-bold">
              <Check className="w-3.5 h-3.5" />
            </span>
            <span>Email</span>
          </div>
          <div className="w-10 h-0.5 bg-primary" />
          <div className="flex items-center gap-2 text-primary">
            <span className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center text-xs font-bold">
              2
            </span>
            <span>Mã khôi phục</span>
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
            Xác minh mã khôi phục
          </h1>
          <p className="text-xs text-muted leading-relaxed">
            Nhập mã khôi phục được gửi đến email của bạn.
          </p>
        </div>

        <div className="flex items-center justify-between bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 mb-5 text-xs">
          <div className="flex items-center gap-2 text-text truncate mr-2">
            <Mail className="w-4 h-4 text-muted shrink-0" />
            <span className="truncate">{email || "Email tài khoản"}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("forgot-password")}
            className="text-primary font-semibold hover:underline shrink-0 cursor-pointer"
          >
            Đổi email
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <label
            className="text-xs font-semibold text-slate-dark block"
            htmlFor="reset-token"
          >
            Mã khôi phục
          </label>
          <input
            id="reset-token"
            ref={tokenRef}
            type="text"
            value={resetToken}
            onChange={(e) => {
              setResetToken(e.target.value);
              setTokenError("");
            }}
            placeholder="Dán mã khôi phục tại đây"
            aria-invalid={Boolean(tokenError)}
            aria-describedby={tokenError ? "reset-token-error" : undefined}
            className={`w-full px-3.5 py-2.5 text-xs rounded-xl border focus:ring-2 outline-none text-heading transition-all ${tokenError ? "border-danger focus:border-danger focus:ring-danger/20" : "border-border-strong focus:border-primary focus:ring-primary/10"}`}
          />
          {tokenError && (
            <p id="reset-token-error" className="text-xs text-danger">
              {tokenError}
            </p>
          )}
          <p className="text-[11px] text-subtle">
            Mã chỉ dùng một lần và sẽ hết hạn sau một khoảng thời gian.
          </p>
          <Button
            type="submit"
            className="w-full h-auto py-2.5 rounded-xl text-xs shadow-md shadow-indigo-100 active:scale-[0.99]"
          >
            Tiếp tục →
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
