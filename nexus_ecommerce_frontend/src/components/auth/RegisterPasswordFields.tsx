import React from "react";
import type { FormikErrors, FormikHandlers, FormikTouched } from "formik";
import { Eye, EyeOff } from "lucide-react";

type Values = {
  password: string;
  confirmPassword: string;
};

type Props = {
  values: Values;
  errors: FormikErrors<Values>;
  touched: FormikTouched<Values>;
  handleChange: FormikHandlers["handleChange"];
  handleBlur: FormikHandlers["handleBlur"];
  showPass: boolean;
  setShowPass: (value: boolean) => void;
  showConfirm: boolean;
  setShowConfirm: (value: boolean) => void;
  setPassword: (value: string) => void;
  setConfirmPassword: (value: string) => void;
};

export function RegisterPasswordFields({
  values,
  errors,
  touched,
  handleChange,
  handleBlur,
  showPass,
  setShowPass,
  showConfirm,
  setShowConfirm,
  setPassword,
  setConfirmPassword,
}: Props) {
  const errorFor = (field: keyof Values) =>
    touched[field] ? errors[field] : undefined;

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-slate-dark">
          Mật khẩu <span className="text-red-500">*</span>
        </label>
        <div className="relative">
          <input
            type={showPass ? "text" : "password"}
            required
            placeholder="Nhập mật khẩu"
            name="password"
            value={values.password}
            onChange={(event) => {
              handleChange(event);
              setPassword(event.target.value);
            }}
            onBlur={handleBlur}
            className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none pr-10 text-heading transition-all"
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
        {errorFor("password") && (
          <p className="text-xs text-red-500">{errorFor("password")}</p>
        )}
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-slate-dark">
          Xác nhận mật khẩu <span className="text-red-500">*</span>
        </label>
        <div className="relative">
          <input
            type={showConfirm ? "text" : "password"}
            required
            placeholder="Nhập lại mật khẩu"
            name="confirmPassword"
            value={values.confirmPassword}
            onChange={(event) => {
              handleChange(event);
              setConfirmPassword(event.target.value);
            }}
            onBlur={handleBlur}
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
        {errorFor("confirmPassword") && (
          <p className="text-xs text-red-500">{errorFor("confirmPassword")}</p>
        )}
      </div>
    </div>
  );
}
