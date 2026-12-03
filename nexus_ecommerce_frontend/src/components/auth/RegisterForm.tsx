import React from "react";
import { useFormik } from "formik";
import { Calendar, CheckCircle, Lightbulb } from "lucide-react";
import { RegisterPasswordFields } from "./RegisterPasswordFields";
import { Button } from "../ui/button";
import type { RegisterState } from "../../hooks/useRegister";
import { registerSchema } from "../../utils/validationSchemas";

type Props = RegisterState;

export function RegisterForm({
  showPass,
  setShowPass,
  showConfirm,
  setShowConfirm,
  fullName,
  setFullName,
  email,
  setEmail,
  phone,
  setPhone,
  idNumber,
  setIdNumber,
  gender,
  setGender,
  dob,
  setDob,
  address,
  setAddress,
  password,
  setPassword,
  confirmPassword,
  setConfirmPassword,
  isSubmitting,
  handleSubmit,
}: Props) {
  const formik = useFormik({
    initialValues: {
      fullName,
      email,
      phone,
      password,
      confirmPassword,
    },
    validationSchema: registerSchema,
    enableReinitialize: true,
    onSubmit: handleSubmit,
  });
  const fieldError = (field: keyof typeof formik.values) =>
    formik.touched[field] ? formik.errors[field] : undefined;

  return (
    <>
      <div className="text-center mb-8">
        <span className="text-[11px] font-bold tracking-wider text-primary uppercase block mb-2">
          BẮT ĐẦU CÙNG NEXUS
        </span>
        <h1 className="text-3xl font-extrabold text-heading tracking-tight mb-2">
          Đăng ký tài khoản
        </h1>
        <p className="text-xs text-muted">
          Tạo tài khoản để mua sắm và khám phá thế giới đấu giá.
        </p>
      </div>

      <form onSubmit={formik.handleSubmit} noValidate className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-dark">
              Họ tên <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              name="fullName"
              value={formik.values.fullName}
              onChange={(event) => {
                formik.handleChange(event);
                setFullName(event.target.value);
              }}
              onBlur={formik.handleBlur}
              placeholder="Nhập họ tên"
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none text-heading transition-all"
            />
            {fieldError("fullName") && (
              <p className="text-xs text-red-500">{fieldError("fullName")}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-dark">
              Email <span className="text-red-500">*</span>
            </label>
            <input
              type="email"
              required
              name="email"
              value={formik.values.email}
              onChange={(event) => {
                formik.handleChange(event);
                setEmail(event.target.value);
              }}
              onBlur={formik.handleBlur}
              placeholder="Nhập địa chỉ email"
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none text-heading transition-all"
            />
            {fieldError("email") && (
              <p className="text-xs text-red-500">{fieldError("email")}</p>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-dark">
              Số điện thoại <span className="text-red-500">*</span>
            </label>
            <input
              type="tel"
              required
              name="phone"
              value={formik.values.phone}
              onChange={(event) => {
                formik.handleChange(event);
                setPhone(event.target.value);
              }}
              onBlur={formik.handleBlur}
              placeholder="Nhập số điện thoại"
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none text-heading transition-all"
            />
            {fieldError("phone") && (
              <p className="text-xs text-red-500">{fieldError("phone")}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-dark">
              Số định danh <span className="text-red-500">*</span>
            </label>
            <input
              type="text"
              required
              value={idNumber}
              onChange={(e) => setIdNumber(e.target.value)}
              placeholder="Nhập số định danh"
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none text-heading transition-all"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-dark">
              Giới tính <span className="text-red-500">*</span>
            </label>
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none text-heading bg-white transition-all cursor-pointer"
            >
              <option value="" disabled>
                Chọn giới tính
              </option>
              <option value="Nam">Nam</option>
              <option value="Nữ">Nữ</option>
              <option value="Khác">Khác</option>
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-dark">
              Ngày sinh <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <input
                type="date"
                value={dob}
                onChange={(e) => setDob(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none text-heading transition-all"
              />
              <Calendar className="w-4 h-4 text-subtle absolute right-3.5 top-3 pointer-events-none" />
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-dark">
            Địa chỉ <span className="text-red-500">*</span>
          </label>
          <input
            type="text"
            required
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Nhập địa chỉ"
            className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-border-strong focus:border-primary focus:ring-2 focus:ring-primary/10 outline-none text-heading transition-all"
          />
        </div>

        <RegisterPasswordFields
          values={formik.values}
          errors={formik.errors}
          touched={formik.touched}
          handleChange={formik.handleChange}
          handleBlur={formik.handleBlur}
          showPass={showPass}
          setShowPass={setShowPass}
          showConfirm={showConfirm}
          setShowConfirm={setShowConfirm}
          setPassword={setPassword}
          setConfirmPassword={setConfirmPassword}
        />

        <div className="p-3 bg-warning-surface border border-warning-border rounded-xl flex items-start gap-2.5 text-xs text-warning-text">
          <Lightbulb className="w-4 h-4 shrink-0 text-warning mt-0.5" />
          <span>
            Nên kết hợp chữ, số và ký tự đặc biệt. Tránh dùng thông tin dễ đoán
            hoặc mật khẩu đã dùng ở nơi khác.
          </span>
        </div>

        <Button
          type="submit"
          disabled={isSubmitting}
          className="w-full h-auto py-2.5 rounded-xl text-xs shadow-md shadow-indigo-100 active:scale-[0.99] mt-2 disabled:opacity-75"
        >
          {isSubmitting ? (
            <span className="flex items-center gap-1.5">
              <CheckCircle className="w-3.5 h-3.5 animate-spin" /> Đang tạo tài
              khoản...
            </span>
          ) : (
            <>
              <span>Tạo tài khoản</span>
              <span>→</span>
            </>
          )}
        </Button>
      </form>
    </>
  );
}
