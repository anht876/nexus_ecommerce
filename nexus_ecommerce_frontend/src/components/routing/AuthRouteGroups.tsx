import React from "react";
import type { AuthView, ProfileTab } from "../../types/appType";

const ForgotPasswordView = React.lazy(() =>
  import("../../pages/ForgotPasswordView").then(({ ForgotPasswordView }) => ({
    default: ForgotPasswordView,
  })),
);
const LoginView = React.lazy(() =>
  import("../../pages/LoginView").then(({ LoginView }) => ({
    default: LoginView,
  })),
);
const RegisterView = React.lazy(() =>
  import("../../pages/RegisterView").then(({ RegisterView }) => ({
    default: RegisterView,
  })),
);
const ResetPasswordView = React.lazy(() =>
  import("../../pages/ResetPasswordView").then(({ ResetPasswordView }) => ({
    default: ResetPasswordView,
  })),
);
const SuccessView = React.lazy(() =>
  import("../../pages/SuccessView").then(({ SuccessView }) => ({
    default: SuccessView,
  })),
);
const VerifyCodeView = React.lazy(() =>
  import("../../pages/VerifyCodeView").then(({ VerifyCodeView }) => ({
    default: VerifyCodeView,
  })),
);

type Navigate = (view: AuthView, tab?: ProfileTab) => void;

type Props = {
  currentView: AuthView;
  navigateTo: Navigate;
  onLoginSuccess: (email: string) => void;
  onRegisterSuccess: (data: { email: string; fullName: string }) => void;
  emailForReset: string;
  onSetEmailForReset: (email: string) => void;
  developmentResetToken: string;
  onSetDevelopmentResetToken: (token: string) => void;
  onVerified: (resetToken: string) => void;
  passwordReset: { email: string; resetToken: string };
  onResetSuccess: () => void;
  successInfo: { message: string; subMessage: string };
};

export function AuthRouteGroups({
  currentView,
  navigateTo,
  onLoginSuccess,
  onRegisterSuccess,
  emailForReset,
  onSetEmailForReset,
  developmentResetToken,
  onSetDevelopmentResetToken,
  onVerified,
  passwordReset,
  onResetSuccess,
  successInfo,
}: Props) {
  return (
    <React.Suspense fallback={<div className="min-h-screen bg-white" />}>
      <>
        {currentView === "login" && (
          <LoginView onNavigate={navigateTo} onLoginSuccess={onLoginSuccess} />
        )}
        {currentView === "register" && (
          <RegisterView
            onNavigate={navigateTo}
            onRegisterSuccess={onRegisterSuccess}
          />
        )}
        {currentView === "forgot-password" && (
          <ForgotPasswordView
            onNavigate={navigateTo}
            email={emailForReset}
            setEmail={onSetEmailForReset}
            onResetTokenReceived={onSetDevelopmentResetToken}
          />
        )}
        {currentView === "verify-code" && (
          <VerifyCodeView
            onNavigate={navigateTo}
            email={emailForReset}
            developmentResetToken={developmentResetToken}
            onVerified={onVerified}
          />
        )}
        {currentView === "reset-password" && (
          <ResetPasswordView
            onNavigate={navigateTo}
            email={passwordReset.email}
            resetToken={passwordReset.resetToken}
            onResetSuccess={onResetSuccess}
          />
        )}
        {currentView === "success" && (
          <SuccessView
            onNavigate={navigateTo}
            message={successInfo.message}
            subMessage={successInfo.subMessage}
          />
        )}
      </>
    </React.Suspense>
  );
}
