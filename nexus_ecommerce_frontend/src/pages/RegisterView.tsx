import React from "react";
import { ExternalLink, User } from "lucide-react";
import type { AuthView } from "../types/appType";
import { RegisterForm } from "../components/auth/RegisterForm";
import { useRegister } from "../hooks/useRegister";

interface RegisterViewProps {
  onNavigate: (view: AuthView) => void;
  onRegisterSuccess?: (data: { email: string; fullName: string }) => void;
}

export const RegisterView: React.FC<RegisterViewProps> = ({
  onNavigate,
  onRegisterSuccess,
}) => {
  const registerState = useRegister(onNavigate, onRegisterSuccess);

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

      {/* Main Register Form */}
      <div className="w-full max-w-[560px] mx-auto my-auto py-8">
        <RegisterForm {...registerState} />

        {/* Login Link */}
        <div className="text-center mt-6 text-xs text-muted">
          Đã có tài khoản?{" "}
          <button
            type="button"
            onClick={() => onNavigate("login")}
            className="text-primary font-bold hover:underline cursor-pointer"
          >
            Đăng nhập
          </button>
        </div>
      </div>
    </div>
  );
};
