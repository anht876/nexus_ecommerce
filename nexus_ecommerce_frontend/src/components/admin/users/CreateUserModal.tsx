import React from "react";
import { useFormik } from "formik";
import type { AdminUsersState } from "../../../hooks/useAdminUsers";
import { UserPlus } from "lucide-react";
import { AdminUserDialog } from "./AdminUserDialog";
import { createUserSchema } from "../../../utils/validationSchemas";
import { AdminUserFieldError } from "./AdminUserFieldError";
import { CreateUserPasswordField } from "./CreateUserPasswordField";

type Props = Pick<
  AdminUsersState,
  | "isCreateModalOpen"
  | "setIsCreateModalOpen"
  | "createForm"
  | "setCreateForm"
  | "copiedPassword"
  | "generateRandomPassword"
  | "copyToClipboard"
  | "handleCreateUser"
  | "isMutating"
  | "createFieldErrors"
  | "setCreateFieldErrors"
>;

export function CreateUserModal({
  isCreateModalOpen,
  setIsCreateModalOpen,
  createForm,
  setCreateForm,
  copiedPassword,
  generateRandomPassword,
  copyToClipboard,
  handleCreateUser,
  isMutating,
  createFieldErrors,
  setCreateFieldErrors,
}: Props) {
  const formik = useFormik({
    initialValues: {
      name: createForm.name,
      email: createForm.email,
      phone: createForm.phone,
      idCardNumber: createForm.idCardNumber,
      address: createForm.address,
      dateOfBirth: createForm.dateOfBirth,
      gender: createForm.gender,
      password: createForm.password,
    },
    validationSchema: createUserSchema,
    enableReinitialize: true,
    onSubmit: () => handleCreateUser(),
  });
  const errorFor = (field: keyof typeof formik.values) =>
    createFieldErrors[field] ||
    (formik.touched[field] || formik.submitCount > 0
      ? formik.errors[field]
      : undefined);
  const updateField = (field: keyof typeof formik.values, value: string) => {
    formik.setFieldValue(field, value);
    setCreateFieldErrors((current) => ({ ...current, [field]: "" }));
    setCreateForm({ ...createForm, [field]: value });
  };

  return (
    <AdminUserDialog
      open={isCreateModalOpen}
      busy={isMutating}
      onClose={() => setIsCreateModalOpen(false)}
      className="max-w-lg max-h-[90vh] overflow-y-auto text-xs"
    >
      {isCreateModalOpen && (
        <div className="text-xs space-y-4">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-indigo-600" />
              Thêm người dùng mới
            </h3>
          </div>

          <form
            onSubmit={formik.handleSubmit}
            noValidate
            className="space-y-3.5"
          >
            <div>
              <label className="font-bold text-slate-700 block mb-1">
                Họ và tên <span className="text-rose-600">*</span>:
              </label>
              <input
                type="text"
                required
                placeholder="Ví dụ: Lê Văn Khoa"
                name="name"
                value={formik.values.name}
                onChange={(event) => updateField("name", event.target.value)}
                onBlur={formik.handleBlur}
                aria-invalid={Boolean(errorFor("name"))}
                aria-describedby={
                  errorFor("name") ? "create-name-error" : undefined
                }
                className={`w-full rounded-lg border p-2.5 outline-none text-slate-900 focus:ring-2 ${errorFor("name") ? "border-danger focus:ring-danger/30" : "border-slate-300 focus:border-indigo-600"}`}
              />
              <AdminUserFieldError
                id="create-name-error"
                message={errorFor("name")}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Email <span className="text-rose-600">*</span>:
                </label>
                <input
                  type="email"
                  required
                  placeholder="email@example.com"
                  name="email"
                  value={formik.values.email}
                  onChange={(event) => updateField("email", event.target.value)}
                  onBlur={formik.handleBlur}
                  aria-invalid={Boolean(errorFor("email"))}
                  aria-describedby={
                    errorFor("email") ? "create-email-error" : undefined
                  }
                  className={`w-full rounded-lg border p-2.5 outline-none text-slate-900 focus:ring-2 ${errorFor("email") ? "border-danger focus:ring-danger/30" : "border-slate-300 focus:border-indigo-600"}`}
                />
                <AdminUserFieldError
                  id="create-email-error"
                  message={errorFor("email")}
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Số điện thoại:
                </label>
                <input
                  type="tel"
                  placeholder="0908 123 456"
                  name="phone"
                  value={formik.values.phone}
                  onChange={(event) => updateField("phone", event.target.value)}
                  onBlur={formik.handleBlur}
                  aria-invalid={Boolean(errorFor("phone"))}
                  aria-describedby={
                    errorFor("phone") ? "create-phone-error" : undefined
                  }
                  className={`w-full rounded-lg border p-2.5 outline-none text-slate-900 focus:ring-2 ${errorFor("phone") ? "border-danger focus:ring-danger/30" : "border-slate-300 focus:border-indigo-600"}`}
                />
                <AdminUserFieldError
                  id="create-phone-error"
                  message={errorFor("phone")}
                />
              </div>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">
                Số thẻ CCCD <span className="text-rose-600">*</span>:
              </label>
              <input
                type="text"
                placeholder="079198••••••"
                value={createForm.idCardNumber}
                onChange={(e) => updateField("idCardNumber", e.target.value)}
                aria-invalid={Boolean(errorFor("idCardNumber"))}
                aria-describedby={
                  errorFor("idCardNumber") ? "create-id-error" : undefined
                }
                className={`w-full rounded-lg border p-2.5 outline-none text-slate-900 focus:ring-2 ${errorFor("idCardNumber") ? "border-danger focus:ring-danger/30" : "border-slate-300 focus:border-indigo-600"}`}
              />
              <AdminUserFieldError
                id="create-id-error"
                message={errorFor("idCardNumber")}
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">
                Địa chỉ / Tỉnh thành <span className="text-rose-600">*</span>:
              </label>
              <input
                type="text"
                required
                placeholder="Quận 1, TP. Hồ Chí Minh"
                value={createForm.address}
                onChange={(e) => updateField("address", e.target.value)}
                aria-invalid={Boolean(errorFor("address"))}
                aria-describedby={
                  errorFor("address") ? "create-address-error" : undefined
                }
                className={`w-full rounded-lg border p-2.5 outline-none text-slate-900 focus:ring-2 ${errorFor("address") ? "border-danger focus:ring-danger/30" : "border-slate-300 focus:border-indigo-600"}`}
              />
              <AdminUserFieldError
                id="create-address-error"
                message={errorFor("address")}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Ngày sinh <span className="text-rose-600">*</span>:
                </label>
                <input
                  type="date"
                  required
                  value={createForm.dateOfBirth}
                  onChange={(e) => updateField("dateOfBirth", e.target.value)}
                  aria-invalid={Boolean(errorFor("dateOfBirth"))}
                  aria-describedby={
                    errorFor("dateOfBirth") ? "create-dob-error" : undefined
                  }
                  className={`w-full rounded-lg border p-2.5 outline-none text-slate-900 focus:ring-2 ${errorFor("dateOfBirth") ? "border-danger focus:ring-danger/30" : "border-slate-300 focus:border-indigo-600"}`}
                />
                <AdminUserFieldError
                  id="create-dob-error"
                  message={errorFor("dateOfBirth")}
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Giới tính <span className="text-rose-600">*</span>:
                </label>
                <select
                  value={createForm.gender}
                  onChange={(e) => updateField("gender", e.target.value)}
                  className="w-full border border-slate-300 rounded-lg p-2.5 outline-none focus:border-indigo-600 bg-white text-slate-900"
                >
                  <option value="UNSPECIFIED">Chưa xác định</option>
                  <option value="MALE">Nam</option>
                  <option value="FEMALE">Nữ</option>
                  <option value="OTHER">Khác</option>
                </select>
              </div>
            </div>

            <CreateUserPasswordField
              value={formik.values.password}
              copied={copiedPassword}
              error={errorFor("password")}
              onChange={(value) => updateField("password", value)}
              onBlur={() => formik.setFieldTouched("password", true)}
              onGenerate={() =>
                updateField("password", generateRandomPassword())
              }
              onCopy={() => copyToClipboard(formik.values.password)}
            />

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                disabled={isMutating}
                className="px-3 py-2 rounded-lg bg-slate-100 text-slate-700 font-semibold hover:bg-slate-200 cursor-pointer disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={isMutating}
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer disabled:opacity-50"
              >
                {isMutating ? "Đang xử lý..." : "Tạo người dùng"}
              </button>
            </div>
          </form>
        </div>
      )}
    </AdminUserDialog>
  );
}
