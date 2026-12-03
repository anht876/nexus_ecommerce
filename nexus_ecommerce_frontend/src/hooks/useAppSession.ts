import { useState } from "react";
import { logout } from "../api/authApi";
import {
  clearCartOnLogout,
  mergeGuestCartIntoUser,
  reloadCart,
} from "../store/cartStore";
import {
  getStoredUser,
  hasStoredSession,
  isSupportOnlyStaff,
} from "../store/authStorage";
import type { StoredUser, UserProfile } from "../types/authType";
import type { PasswordResetState } from "../types/appType";
import type { AppNavigationRef, ToastHandler } from "./useAppNavigation";

type Props = {
  navigation: AppNavigationRef;
  onShowToast: ToastHandler;
};

export function useAppSession({ navigation, onShowToast }: Props) {
  const [isLoggedIn, setIsLoggedIn] = useState(() => hasStoredSession());
  const [currentUser, setCurrentUser] = useState<StoredUser | null>(() =>
    getStoredUser(),
  );
  const [emailForReset, setEmailForReset] = useState("");
  const [passwordReset, setPasswordReset] = useState<PasswordResetState>({
    email: "",
    resetToken: "",
  });
  const [developmentResetToken, setDevelopmentResetToken] = useState("");
  const [successInfo, setSuccessInfo] = useState({
    message: "Thao tác thành công!",
    subMessage: "Tài khoản Nexus của bạn đã sẵn sàng.",
  });
  const showToast: ToastHandler = (message, variant = "info") => {
    onShowToast(message, variant);
  };

  const handleLoginSuccess = (email: string) => {
    const user = getStoredUser();
    setCurrentUser(user);
    setIsLoggedIn(true);

    if (user?.roles?.includes("ADMIN")) {
      navigation.clearPendingRedirect();
      showToast("Đăng nhập thành công!", "success");
      navigation.navigateTo("admin-users");
      return;
    }

    if (isSupportOnlyStaff()) {
      navigation.clearPendingRedirect();
      showToast("Đăng nhập thành công!", "success");
      navigation.navigateTo("support-users");
      return;
    }

    mergeGuestCartIntoUser()
      .then(() => reloadCart())
      .then(() => {
        showToast("Đăng nhập thành công!", "success");
        setSuccessInfo({
          message: "Đăng nhập thành công!",
          subMessage: `Chào mừng bạn trở lại, ${email}. Bạn đã sẵn sàng mua sắm và đấu giá trên Nexus.`,
        });
        const destination = navigation.getPendingRedirect();
        const pendingDirectBuy = navigation.getPendingDirectBuy();
        navigation.clearPendingRedirect();
        navigation.navigateTo(
          destination === "checkout"
            ? "checkout"
            : destination === "cart"
              ? "cart"
              : "home",
          undefined,
          undefined,
          undefined,
          destination === "checkout" ? pendingDirectBuy : undefined,
        );
      })
      .catch(() => {
        showToast(
          "Đăng nhập thành công, nhưng chưa thể cập nhật giỏ hàng.",
          "info",
        );
        navigation.navigateTo("cart");
      });
  };

  const handleRegisterSuccess = (data: { email: string; fullName: string }) => {
    setSuccessInfo({
      message: "Đăng ký tài khoản thành công!",
      subMessage: `Tài khoản ${data.email} đã được tạo. Vui lòng đăng nhập để tiếp tục.`,
    });
  };

  const handleProfileUpdated = (profile: UserProfile) => {
    setCurrentUser({
      id: profile.id,
      email: profile.email,
      fullName: profile.fullName,
      roles: profile.roles,
    });
  };

  const handleLogout = () => {
    logout()
      .catch(() => undefined)
      .finally(() => {
        clearCartOnLogout();
        setCurrentUser(null);
        setIsLoggedIn(false);
        navigation.navigateTo("home");
      });
  };

  const handleResetSuccess = () => {
    setSuccessInfo({
      message: "Đặt lại mật khẩu thành công!",
      subMessage:
        "Mật khẩu mới của bạn đã được cập nhật an toàn. Vui lòng đăng nhập với mật khẩu mới.",
    });
  };

  return {
    isLoggedIn,
    currentUser,
    emailForReset,
    setEmailForReset,
    passwordReset,
    developmentResetToken,
    setDevelopmentResetToken,
    successInfo,
    showToast,
    handleLoginSuccess,
    handleRegisterSuccess,
    handleProfileUpdated,
    handleLogout,
    handleResetSuccess,
    setPasswordReset,
  };
}
