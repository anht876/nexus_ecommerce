import type {
  ProfileGender,
  UpdateProfileInput,
  UserProfile,
} from "../../types/authType";

export const genderLabels: Record<ProfileGender, string> = {
  MALE: "Nam",
  FEMALE: "Nữ",
  OTHER: "Khác",
  UNSPECIFIED: "Chưa xác định",
};

export const emptyProfileForm: UpdateProfileInput = {
  fullName: "",
  email: "",
  gender: "UNSPECIFIED",
  address: "",
  dateOfBirth: "",
};

export function dateOnly(value: string): string {
  return value.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || "";
}

export function isValidDateOnly(value: string): boolean {
  const parts = value.split("-").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isInteger(part))) {
    return false;
  }
  const [year, month, day] = parts;
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

export function todayDateOnly(): string {
  const today = new Date();
  return [
    today.getFullYear(),
    String(today.getMonth() + 1).padStart(2, "0"),
    String(today.getDate()).padStart(2, "0"),
  ].join("-");
}

export function toProfileForm(profile: UserProfile): UpdateProfileInput {
  return {
    fullName: profile.fullName || "",
    email: profile.email || "",
    gender: profile.gender || "UNSPECIFIED",
    address: profile.address || "",
    dateOfBirth: dateOnly(profile.dateOfBirth),
  };
}

export function validateProfile(form: UpdateProfileInput): string {
  if (form.fullName.trim().length < 2 || form.fullName.trim().length > 200) {
    return "Họ tên phải có từ 2 đến 200 ký tự.";
  }
  if (
    !/^\S+@\S+\.\S+$/.test(form.email.trim()) ||
    form.email.trim().length > 320
  ) {
    return "Vui lòng nhập email hợp lệ.";
  }
  if (!isValidDateOnly(form.dateOfBirth)) {
    return "Vui lòng nhập ngày sinh hợp lệ.";
  }
  if (form.dateOfBirth > todayDateOnly()) {
    return "Ngày sinh không được ở tương lai.";
  }
  if (!form.address.trim() || form.address.trim().length > 1000) {
    return "Địa chỉ là bắt buộc và tối đa 1.000 ký tự.";
  }
  return "";
}

export function profileFormsMatch(
  left: UpdateProfileInput,
  right: UpdateProfileInput,
): boolean {
  return (
    left.fullName.trim() === right.fullName.trim() &&
    left.email.trim() === right.email.trim() &&
    left.gender === right.gender &&
    left.address.trim() === right.address.trim() &&
    dateOnly(left.dateOfBirth) === dateOnly(right.dateOfBirth)
  );
}

export function validatePassword(
  password: string,
  confirmation: string,
): string {
  if (
    password.length < 8 ||
    !/[a-z]/.test(password) ||
    !/[A-Z]/.test(password) ||
    !/\d/.test(password)
  ) {
    return "Mật khẩu cần tối thiểu 8 ký tự, gồm chữ hoa, chữ thường và chữ số.";
  }
  if (password !== confirmation) {
    return "Mật khẩu xác nhận không khớp.";
  }
  return "";
}

export function maskIdentityNumber(value?: string): string {
  if (!value) return "Chưa cập nhật";
  const compact = value.replace(/\s/g, "");
  return compact.length <= 4
    ? `•••• ${compact}`
    : `•••• •••• ${compact.slice(-4)}`;
}
