import React from "react";
import type { AuthView } from "../types/appType";
import { CheckCircle2, ArrowRight, User } from "lucide-react";
import { Button } from "../components/ui/button";

interface SuccessViewProps {
  onNavigate: (view: AuthView) => void;
  message?: string;
  subMessage?: string;
}

export const SuccessView: React.FC<SuccessViewProps> = ({
  onNavigate,
  message = "Thao tác thành công!",
  subMessage = "Tài khoản Nexus của bạn đã sẵn sàng.",
}) => {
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
      </div>

      {/* Main Card */}
      <div className="w-full max-w-[440px] mx-auto my-auto py-8 text-center">
        <div className="w-16 h-16 bg-emerald-50 text-emerald-600 rounded-full flex items-center justify-center mx-auto mb-5 shadow-sm">
          <CheckCircle2 className="w-9 h-9" />
        </div>
        <h1 className="text-2xl font-extrabold text-heading tracking-tight mb-2">
          {message}
        </h1>
        <p className="text-xs text-muted leading-relaxed mb-6">{subMessage}</p>

        <div className="space-y-3">
          <Button
            type="button"
            onClick={() => onNavigate("login")}
            className="w-full h-auto py-2.5 rounded-xl text-xs shadow-md shadow-indigo-100 active:scale-[0.99]"
          >
            <span>Đến trang Đăng nhập</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => onNavigate("register")}
            className="w-full h-auto py-2.5 rounded-xl bg-slate-50 text-text-secondary border-slate-200 hover:bg-slate-100 text-xs"
          >
            Đăng ký tài khoản khác
          </Button>
        </div>
      </div>
    </div>
  );
};
