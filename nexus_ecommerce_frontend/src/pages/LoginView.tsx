import React from "react";
import { useToast } from "../components/ToastProvider";
import { useFormik } from "formik";
import { login } from "../api/authApi";
import type { ApiError } from "../types/apiType";
import { saveSession } from "../store/authStorage";
import type { AuthView } from "../types/appType";
import {
  User,
  Mail,
  Eye,
  EyeOff,
  Lock,
  ExternalLink,
  CheckCircle,
} from "lucide-react";
import { Button } from "../components/ui/button";
import { loginSchema } from "../utils/validationSchemas";

interface LoginViewProps {
  onNavigate: (view: AuthView) => void;
  onLoginSuccess?: (email: string) => void | Promise<void>;
}

export const LoginView: React.FC<LoginViewProps> = ({
  onNavigate,
  onLoginSuccess,
}) => {
  const [showPassword, setShowPassword] = React.useState(false);
  const [rememberMe, setRememberMe] = React.useState(true);
  const [submitted, setSubmitted] = React.useState(false);
  const { error: showError } = useToast();
  const formik = useFormik({
    initialValues: { email: "", password: "" },
    validationSchema: loginSchema,
    onSubmit: async ({ email, password }) => {
      if (submitted) return;
      setSubmitted(true);
      try {
        const result = await login(email, password);
        if (!saveSession(result, rememberMe)) {
          throw new Error(
            "Không thể ghi nhớ đăng nhập. Vui lòng kiểm tra cài đặt trình duyệt và thử lại.",
          );
        }
        await onLoginSuccess?.(result.user.email || email);
      } catch (error) {
        const apiError = error as ApiError;
        showError(
          apiError.status === undefined
            ? "Không thể kết nối. Vui lòng kiểm tra mạng và thử lại."
            : "Đăng nhập thất bại. Vui lòng kiểm tra email và mật khẩu.",
        );
      } finally {
        setSubmitted(false);
      }
    },
  });
  const emailError = formik.touched.email ? formik.errors.email : undefined;
  const passwordError = formik.touched.password
    ? formik.errors.password
    : undefined;

  return (
    <div className="min-h-screen bg-white flex flex-col justify-between p-6 md:p-10 font-sans">
      {/* Top Bar */}
      <div className="w-full max-w-4xl mx-auto flex items-center justify-between text-xs text-text font-semibold">
        <div
          className="flex items-center gap-1.5 cursor-pointer hover:text-primary transition-colors"
          onClick={() => onNavigate("home")}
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
          onClick={() => onNavigate("home")}
          className="flex items-center gap-1 text-text-secondary hover:text-primary transition-colors"
        >
          <span>Xem trang công khai</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Main Login Card */}
      <div className="w-full max-w-[440px] mx-auto my-auto py-8">
        <div className="text-center mb-8">
          <span className="text-[11px] font-bold tracking-wider text-primary uppercase block mb-2">
            CHÀO MỪNG TRỞ LẠI
          </span>
          <h1 className="text-3xl font-extrabold text-heading tracking-tight mb-3">
            Đăng nhập
          </h1>
          <p className="text-xs text-muted leading-relaxed">
            Tiếp tục khám phá, mua sắm và tham gia những phiên đấu giá bạn yêu
            thích.
          </p>
        </div>

        <form onSubmit={formik.handleSubmit} noValidate className="space-y-4">
          {/* Email input */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-dark block">
              Email
            </label>
            <div className="relative">
              <input
                type="email"
                required
                autoComplete="email"
                placeholder="Nhập địa chỉ email"
                name="email"
                value={formik.values.email}
                onChange={formik.handleChange}
                onBlur={formik.handleBlur}
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none pr-10 text-heading transition-all"
              />
              <Mail className="w-4 h-4 text-subtle absolute right-3.5 top-3 pointer-events-none" />
            </div>
            {emailError && <p className="text-xs text-red-500">{emailError}</p>}
          </div>

          {/* Password input */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-dark block">
              Mật khẩu
            </label>
            <div className="relative">
              <input
                type={showPassword ? "text" : "password"}
                required
                autoComplete="current-password"
                placeholder="Nhập mật khẩu"
                name="password"
                value={formik.values.password}
                onChange={formik.handleChange}
                onBlur={formik.handleBlur}
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none pr-10 text-heading transition-all"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3.5 top-3 text-subtle hover:text-text-secondary cursor-pointer"
                aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
            {passwordError && (
              <p className="text-xs text-red-500">{passwordError}</p>
            )}
          </div>

          {/* Remember me & Forgot Password */}
          <div className="flex items-center justify-between text-xs pt-1">
            <label className="flex items-center gap-2 text-text-secondary cursor-pointer select-none">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="rounded border-border-strong text-primary focus:ring-primary w-3.5 h-3.5 cursor-pointer accent-primary"
              />
              <span>Ghi nhớ đăng nhập</span>
            </label>
            <button
              type="button"
              onClick={() => onNavigate("forgot-password")}
              className="text-primary font-semibold hover:underline cursor-pointer"
            >
              Quên mật khẩu?
            </button>
          </div>

          {/* Submit Button */}
          <Button
            type="submit"
            disabled={submitted}
            className="w-full h-auto py-2.5 rounded-xl text-xs shadow-md shadow-indigo-100 active:scale-[0.99] mt-2 disabled:opacity-75"
          >
            {submitted ? (
              <span className="flex items-center gap-1.5">
                <CheckCircle className="w-3.5 h-3.5 animate-spin" /> Đang đăng
                nhập...
              </span>
            ) : (
              <>
                <span>Đăng nhập</span>
                <span>→</span>
              </>
            )}
          </Button>
        </form>

        {/* Register Prompt */}
        <div className="text-center mt-6 text-xs text-muted">
          Chưa có tài khoản?{" "}
          <button
            type="button"
            onClick={() => onNavigate("register")}
            className="text-primary font-bold hover:underline cursor-pointer"
          >
            Đăng ký ngay
          </button>
        </div>

        {/* Security badge */}
        <div className="flex items-center justify-center gap-1.5 text-[11px] text-subtle mt-6">
          <Lock className="w-3.5 h-3.5" />
          <span>Không chia sẻ mật khẩu của bạn với bất kỳ ai.</span>
        </div>
      </div>
    </div>
  );
};
