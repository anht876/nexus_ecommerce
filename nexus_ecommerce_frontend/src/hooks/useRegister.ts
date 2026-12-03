import React, { useState } from "react";
import { useToast } from "../components/ToastProvider";
import { register } from "../api/authApi";
import type { AuthView } from "../types/appType";
import type { RegisterInput } from "../types/authType";

type RegisterSuccess = (data: { email: string; fullName: string }) => void;

export function useRegister(
  onNavigate: (view: AuthView) => void,
  onRegisterSuccess?: RegisterSuccess,
) {
  const [showPass, setShowPass] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [idNumber, setIdNumber] = useState("");
  const [gender, setGender] = useState("");
  const [dob, setDob] = useState("");
  const [address, setAddress] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { error: showError } = useToast();

  const handleSubmit = () => {
    const payload: RegisterInput = {
      email: email.trim(),
      phone: phone.replace(/\s+/g, ""),
      fullName: fullName.trim(),
      identityNumber: idNumber.trim(),
      gender: gender === "Nam" ? "MALE" : gender === "Nữ" ? "FEMALE" : "OTHER",
      address: address.trim(),
      dateOfBirth: dob,
      password,
    };

    setIsSubmitting(true);
    register(payload)
      .then((result) => {
        onRegisterSuccess?.({
          email: result.user.email,
          fullName: result.user.fullName || fullName,
        });
        onNavigate("login");
      })
      .catch(() => {
        showError("Không thể tạo tài khoản. Vui lòng kiểm tra lại thông tin.");
      })
      .finally(() => setIsSubmitting(false));
  };

  return {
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
  };
}

export type RegisterState = ReturnType<typeof useRegister>;
