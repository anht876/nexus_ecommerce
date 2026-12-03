import React from "react";
import { useFormik } from "formik";
import type { AdminUsersState } from "../../../hooks/useAdminUsers";
import { Edit } from "lucide-react";
import { Button } from "../../ui/button";
import { AdminUserDialog } from "./AdminUserDialog";
import { editUserSchema } from "../../../utils/validationSchemas";
import { AdminUserFieldError } from "./AdminUserFieldError";

type Props = Pick<
  AdminUsersState,
  | "editingUser"
  | "setEditingUser"
  | "editForm"
  | "setEditForm"
  | "handleUpdateUser"
  | "isMutating"
  | "editFieldErrors"
  | "setEditFieldErrors"
>;

export function EditUserModal({
  editingUser,
  setEditingUser,
  editForm,
  setEditForm,
  handleUpdateUser,
  isMutating,
  editFieldErrors,
  setEditFieldErrors,
}: Props) {
  const formik = useFormik({
    initialValues: {
      name: editForm.name,
      email: editForm.email,
    },
    validationSchema: editUserSchema,
    enableReinitialize: true,
    onSubmit: () => handleUpdateUser(),
  });
  const errorFor = (field: keyof typeof formik.values) =>
    editFieldErrors[field] ||
    (formik.touched[field] || formik.submitCount > 0
      ? formik.errors[field]
      : undefined);
  const updateField = (field: keyof typeof formik.values, value: string) => {
    formik.setFieldValue(field, value);
    setEditFieldErrors((current) => ({ ...current, [field]: "" }));
    setEditForm({ ...editForm, [field]: value });
  };

  return (
    <AdminUserDialog
      open={Boolean(editingUser)}
      busy={isMutating}
      onClose={() => setEditingUser(null)}
      className="max-w-lg max-h-screen overflow-y-auto bg-white p-0 text-xs"
    >
      {editingUser && (
        <div className="space-y-4 rounded-2xl bg-white p-6 text-xs">
          <div className="border-b border-slate-100 pb-3">
            <h3 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
              <Edit className="w-5 h-5 text-indigo-600" />
              Cập nhật thông tin người dùng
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
                name="name"
                value={formik.values.name}
                onChange={(event) => updateField("name", event.target.value)}
                onBlur={formik.handleBlur}
                aria-invalid={Boolean(errorFor("name"))}
                aria-describedby={
                  errorFor("name") ? "edit-name-error" : undefined
                }
                className={`w-full rounded-lg border p-2.5 outline-none text-slate-900 focus:ring-2 ${errorFor("name") ? "border-danger focus:ring-danger/30" : "border-slate-300 focus:border-indigo-600"}`}
              />
              <AdminUserFieldError
                id="edit-name-error"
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
                  name="email"
                  value={formik.values.email}
                  onChange={(event) => updateField("email", event.target.value)}
                  onBlur={formik.handleBlur}
                  aria-invalid={Boolean(errorFor("email"))}
                  aria-describedby={
                    errorFor("email") ? "edit-email-error" : undefined
                  }
                  className={`w-full rounded-lg border p-2.5 outline-none text-slate-900 focus:ring-2 ${errorFor("email") ? "border-danger focus:ring-danger/30" : "border-slate-300 focus:border-indigo-600"}`}
                />
                <AdminUserFieldError
                  id="edit-email-error"
                  message={errorFor("email")}
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Số điện thoại:
                </label>
                <input
                  type="tel"
                  value={editForm.phone}
                  readOnly
                  className="w-full cursor-not-allowed rounded-lg border border-slate-300 bg-slate-100 p-2.5 text-slate-500 outline-none"
                />
              </div>
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">
                Số thẻ CCCD:
              </label>
              <input
                type="text"
                value={editForm.idCardNumber}
                readOnly
                className="w-full cursor-not-allowed rounded-lg border border-slate-300 bg-slate-100 p-2.5 text-slate-500 outline-none"
              />
            </div>

            <div>
              <label className="font-bold text-slate-700 block mb-1">
                Địa chỉ cư trú:
              </label>
              <input
                type="text"
                required
                value={editForm.address}
                onChange={(e) => {
                  setEditFieldErrors((current) => ({
                    ...current,
                    address: "",
                  }));
                  setEditForm({ ...editForm, address: e.target.value });
                }}
                aria-invalid={Boolean(editFieldErrors.address)}
                aria-describedby={
                  editFieldErrors.address ? "edit-address-error" : undefined
                }
                className={`w-full rounded-lg border p-2.5 outline-none text-slate-900 focus:ring-2 ${editFieldErrors.address ? "border-danger focus:ring-danger/30" : "border-slate-300 focus:border-indigo-600"}`}
              />
              <AdminUserFieldError
                id="edit-address-error"
                message={editFieldErrors.address}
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
                  value={editForm.dateOfBirth}
                  onChange={(e) => {
                    setEditFieldErrors((current) => ({
                      ...current,
                      dateOfBirth: "",
                    }));
                    setEditForm({ ...editForm, dateOfBirth: e.target.value });
                  }}
                  aria-invalid={Boolean(editFieldErrors.dateOfBirth)}
                  aria-describedby={
                    editFieldErrors.dateOfBirth ? "edit-dob-error" : undefined
                  }
                  className={`w-full rounded-lg border p-2.5 outline-none text-slate-900 focus:ring-2 ${editFieldErrors.dateOfBirth ? "border-danger focus:ring-danger/30" : "border-slate-300 focus:border-indigo-600"}`}
                />
                <AdminUserFieldError
                  id="edit-dob-error"
                  message={editFieldErrors.dateOfBirth}
                />
              </div>
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Giới tính <span className="text-rose-600">*</span>:
                </label>
                <select
                  value={editForm.gender}
                  onChange={(e) =>
                    setEditForm({ ...editForm, gender: e.target.value })
                  }
                  className="w-full border border-slate-300 rounded-lg p-2.5 outline-none focus:border-indigo-600 bg-white text-slate-900"
                >
                  <option value="UNSPECIFIED">Chưa xác định</option>
                  <option value="MALE">Nam</option>
                  <option value="FEMALE">Nữ</option>
                  <option value="OTHER">Khác</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditingUser(null)}
                disabled={isMutating}
              >
                Hủy
              </Button>
              <Button type="submit" disabled={isMutating}>
                {isMutating ? "Đang xử lý..." : "Lưu thay đổi"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </AdminUserDialog>
  );
}
