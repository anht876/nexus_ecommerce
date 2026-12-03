import * as Yup from "yup";

const vietnamesePhone = /^(0|\+84)(3|5|7|8|9)\d{8}$/;

export const loginSchema = Yup.object({
  email: Yup.string()
    .trim()
    .email("Email không hợp lệ.")
    .required("Vui lòng nhập email."),
  password: Yup.string().required("Vui lòng nhập mật khẩu."),
});

export const registerSchema = Yup.object({
  fullName: Yup.string().trim().required("Vui lòng nhập họ tên."),
  email: Yup.string()
    .trim()
    .email("Email không hợp lệ.")
    .required("Vui lòng nhập email."),
  password: Yup.string()
    .min(8, "Mật khẩu phải có ít nhất 8 ký tự.")
    .required("Vui lòng nhập mật khẩu."),
  confirmPassword: Yup.string()
    .oneOf([Yup.ref("password")], "Mật khẩu xác nhận không khớp.")
    .required("Vui lòng xác nhận mật khẩu."),
  phone: Yup.string()
    .transform((value) => {
      const normalized = value.replace(/\s+/g, "");
      return normalized || undefined;
    })
    .matches(vietnamesePhone, "Số điện thoại không hợp lệ.")
    .notRequired(),
});

const userFields = {
  name: Yup.string().trim().required("Vui lòng nhập họ tên."),
  email: Yup.string()
    .trim()
    .email("Email không hợp lệ.")
    .required("Vui lòng nhập email."),
  phone: Yup.string()
    .transform((value) => {
      const normalized = value.replace(/\s+/g, "");
      return normalized || undefined;
    })
    .matches(vietnamesePhone, "Số điện thoại không hợp lệ.")
    .notRequired(),
};

export const createUserSchema = Yup.object({
  ...userFields,
  idCardNumber: Yup.string().trim().required("Vui lòng nhập số CCCD."),
  address: Yup.string().trim().required("Vui lòng nhập địa chỉ."),
  dateOfBirth: Yup.string()
    .required("Vui lòng chọn ngày sinh.")
    .test("past-or-today", "Ngày sinh không hợp lệ.", (value) => {
      if (!value) return false;
      return value <= new Date().toISOString().slice(0, 10);
    }),
  password: Yup.string().required("Vui lòng tạo mật khẩu."),
});

export const editUserSchema = Yup.object({
  name: userFields.name,
  email: userFields.email,
  phone: userFields.phone,
});

export const checkoutAddressSchema = Yup.object({
  recipientName: Yup.string().trim().required("Vui lòng nhập tên người nhận."),
  phone: Yup.string()
    .transform((value) => value.replace(/\s+/g, ""))
    .matches(vietnamesePhone, "Số điện thoại không hợp lệ.")
    .required("Vui lòng nhập số điện thoại."),
  addressLine1: Yup.string().trim().required("Vui lòng nhập địa chỉ."),
  addressLine2: Yup.string().trim(),
  district: Yup.string().trim().required("Vui lòng nhập quận hoặc huyện."),
  city: Yup.string().trim().required("Vui lòng nhập tỉnh hoặc thành phố."),
  postalCode: Yup.string().trim(),
  countryCode: Yup.string().trim(),
});
