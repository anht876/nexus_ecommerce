import React from "react";
import type {
  ReputationRatings,
  ReputationSummary,
  UserProfile,
  UpdateProfileInput,
} from "../../types/authType";
import { Button } from "../ui/button";
import { WalletPanel } from "./WalletPanel";
import { ProfileAccountPanel } from "./ProfileAccountPanel";
import { ProfileFormPanel } from "./ProfileFormPanel";
import { PasswordPanel } from "./PasswordPanel";
import { ReputationPanel } from "./ReputationPanel";
import { SellerUpgradePanel } from "./SellerUpgradePanel";
import type { ProfileTab } from "../../types/appType";

type ProfileForm = UpdateProfileInput;
type NoticeHandler = (type: "success" | "error", text: string) => void;

type ProfileContentPanelProps = {
  tab: ProfileTab;
  profile: UserProfile | null;
  form: ProfileForm;
  editing: boolean;
  saving: boolean;
  loading: boolean;
  password: string;
  confirmation: string;
  showPassword: boolean;
  reputation: ReputationSummary | null;
  ratings: ReputationRatings | null;
  ratingsPage: number;
  reputationLoading: boolean;
  reputationError: boolean;
  genderLabels: Record<string, string>;
  today: string;
  onReloadProfile: () => void;
  onChange: (field: keyof ProfileForm, value: string) => void;
  onEdit: () => void;
  onCancel: () => void;
  onSubmitProfile: (event: React.FormEvent) => void;
  onPasswordChange: (value: string) => void;
  onConfirmationChange: (value: string) => void;
  onTogglePassword: () => void;
  onSubmitPassword: (event: React.FormEvent) => void;
  onRetryReputation: () => void;
  onPreviousRatings: () => void;
  onNextRatings: () => void;
  onNotice: NoticeHandler;
  onSellerAccessChange?: (approved: boolean) => void;
};

export function ProfileContentPanel({
  tab,
  profile,
  form,
  editing,
  saving,
  loading,
  password,
  confirmation,
  showPassword,
  reputation,
  ratings,
  ratingsPage,
  reputationLoading,
  reputationError,
  genderLabels,
  today,
  onReloadProfile,
  onChange,
  onEdit,
  onCancel,
  onSubmitProfile,
  onPasswordChange,
  onConfirmationChange,
  onTogglePassword,
  onSubmitPassword,
  onRetryReputation,
  onPreviousRatings,
  onNextRatings,
  onNotice,
  onSellerAccessChange,
}: ProfileContentPanelProps) {
  return (
    <section className="lg:col-span-8 bg-white rounded-2xl border border-border p-5 md:p-6 shadow-sm">
      {loading ? (
        <div className="py-20 text-center text-xs text-muted">
          Đang tải thông tin tài khoản...
        </div>
      ) : !profile ? (
        <div className="py-12 text-center">
          <p className="text-sm font-bold text-heading mb-3">
            Không thể tải hồ sơ
          </p>
          <Button
            type="button"
            onClick={onReloadProfile}
            className="h-auto px-4 py-2 rounded-lg text-xs"
          >
            Thử lại
          </Button>
        </div>
      ) : tab === "info" ? (
        <ProfileFormPanel
          profile={profile}
          form={form}
          editing={editing}
          saving={saving}
          genderLabels={genderLabels}
          today={today}
          onChange={onChange}
          onEdit={onEdit}
          onCancel={onCancel}
          onSubmit={onSubmitProfile}
        />
      ) : tab === "reputation" ? (
        <ReputationPanel
          summary={reputation}
          ratings={ratings}
          loading={reputationLoading}
          error={reputationError}
          page={ratingsPage}
          onRetry={onRetryReputation}
          onPrevious={onPreviousRatings}
          onNext={onNextRatings}
        />
      ) : tab === "wallet" ? (
        <WalletPanel />
      ) : tab === "account" ? (
        <ProfileAccountPanel onNotice={onNotice} />
      ) : tab === "seller-registration" ? (
        <SellerUpgradePanel
          onNotice={onNotice}
          onSellerAccessChange={onSellerAccessChange}
        />
      ) : (
        <PasswordPanel
          password={password}
          confirmation={confirmation}
          showPassword={showPassword}
          saving={saving}
          onPasswordChange={onPasswordChange}
          onConfirmationChange={onConfirmationChange}
          onToggleVisibility={onTogglePassword}
          onSubmit={onSubmitPassword}
        />
      )}
    </section>
  );
}
