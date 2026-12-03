import React, { useEffect, useMemo, useState } from "react";
import { useToast } from "../components/ToastProvider";
import { changeMyPassword } from "../api/accountApi";
import { getMyProfile, updateMyProfile } from "../api/profileApi";
import { getUserRatings, getUserReputation } from "../api/reputationApi";
import { hasStoredSession } from "../store/authStorage";
import type {
  ReputationRatings,
  ReputationSummary,
  StoredUser,
  UpdateProfileInput,
  UserProfile,
} from "../types/authType";
import { ProfileContentPanel } from "../components/profile/ProfileContentPanel";
import { ProfileIntro } from "../components/profile/ProfileIntro";
import { ProfileSidebar } from "../components/profile/ProfileSidebar";
import {
  dateOnly,
  emptyProfileForm,
  genderLabels,
  profileFormsMatch,
  toProfileForm,
  todayDateOnly,
  validatePassword,
  validateProfile,
  maskIdentityNumber,
} from "../components/profile/profileUtils";
import { HomeHeader } from "../components/HomeHeader";
import type { AuthView, ProfileTab } from "../types/appType";
import type { SellerUpgradeNotification } from "../types/realtimeType";
import { getFriendlyErrorMessage } from "../utils/apiErrorHelpers";

type ProfileViewProps = {
  initialTab?: ProfileTab;
  onNavigate: (
    view: AuthView,
    tab?: ProfileTab,
    itemId?: string,
    sellerName?: string,
  ) => void;
  onProfileUpdated: (profile: UserProfile) => void;
  onLogout: () => void;
  notifications?: SellerUpgradeNotification[];
  onMarkNotificationRead?: (notificationId: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onRemoveNotification?: (notificationId: string) => void;
  onSelectNotification?: (notification: SellerUpgradeNotification) => void;
};

type ProfileForm = UpdateProfileInput;

export const ProfileView: React.FC<ProfileViewProps> = ({
  initialTab = "info",
  onNavigate,
  onProfileUpdated,
  onLogout,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onRemoveNotification,
  onSelectNotification,
}) => {
  const [tab, setTab] = useState<ProfileTab>(initialTab);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [form, setForm] = useState<ProfileForm>(emptyProfileForm);
  const [editing, setEditing] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { success, error: showError } = useToast();
  const [reputation, setReputation] = useState<ReputationSummary | null>(null);
  const [ratings, setRatings] = useState<ReputationRatings | null>(null);
  const [ratingsPage, setRatingsPage] = useState(1);
  const [reputationLoading, setReputationLoading] = useState(false);
  const [reputationError, setReputationError] = useState(false);
  const [reputationReloadKey, setReputationReloadKey] = useState(0);
  const [hasSellerAccess, setHasSellerAccess] = useState(false);

  const loadProfile = async () => {
    setLoading(true);
    try {
      if (!hasStoredSession()) {
        onNavigate("login");
        return;
      }
      const result = await getMyProfile();
      setProfile(result);
      setForm(toProfileForm(result));
    } catch {
      showError("Không thể tải thông tin tài khoản. Vui lòng thử lại sau.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProfile();
  }, []);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (tab !== "reputation" || !profile) return;
    let cancelled = false;
    setReputationLoading(true);
    setReputationError(false);
    Promise.all([
      getUserReputation(profile.id),
      getUserRatings(profile.id, ratingsPage, 5),
    ])
      .then(([summary, result]) => {
        if (cancelled) return;
        setReputation(summary);
        setRatings(result);
      })
      .catch(() => {
        if (!cancelled) setReputationError(true);
      })
      .finally(() => {
        if (!cancelled) setReputationLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, profile, ratingsPage, reputationReloadKey]);

  const initials = useMemo(() => {
    const name = profile?.fullName || profile?.email || "TK";
    return (
      name
        .split(/\s+/)
        .filter(Boolean)
        .slice(-2)
        .map((part) => part[0]?.toUpperCase())
        .join("") || "TK"
    );
  }, [profile]);

  const submitProfile = async (event: React.FormEvent) => {
    event.preventDefault();
    const validationError = validateProfile(form);
    if (validationError) {
      showError(validationError);
      return;
    }
    if (profile && profileFormsMatch(form, toProfileForm(profile))) {
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      const result = await updateMyProfile({
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        gender: form.gender,
        address: form.address.trim(),
        dateOfBirth: dateOnly(form.dateOfBirth),
      });
      setProfile(result);
      setForm(toProfileForm(result));
      setEditing(false);
      onProfileUpdated(result);
      success("Thông tin tài khoản đã được cập nhật.");
    } catch (error) {
      showError(
        getFriendlyErrorMessage(
          error,
          "Không thể cập nhật thông tin. Vui lòng thử lại sau.",
        ),
      );
    } finally {
      setSaving(false);
    }
  };

  const submitPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    const validationError = validatePassword(password, confirmation);
    if (validationError) {
      showError(validationError);
      return;
    }
    setSaving(true);
    try {
      await changeMyPassword(password);
      setPassword("");
      setConfirmation("");
      success("Đổi mật khẩu thành công.");
    } catch (error) {
      showError("Không thể đổi mật khẩu. Vui lòng thử lại sau.");
    } finally {
      setSaving(false);
    }
  };

  const updateField = (field: keyof ProfileForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const headerUser: StoredUser | null = profile
    ? { id: profile.id, email: profile.email, fullName: profile.fullName }
    : null;

  return (
    <div className="min-h-screen bg-page pb-16 font-sans">
      <HomeHeader
        isLoggedIn={Boolean(profile)}
        user={headerUser}
        onGoToHome={() => onNavigate("home")}
        onGoToLogin={() => onNavigate("login")}
        onGoToRegister={() => onNavigate("register")}
        onOpenProducts={() => onNavigate("products")}
        onOpenAuctions={() => onNavigate("auctions")}
        onOpenOrders={() => onNavigate("orders")}
        onGoToPromotions={() => onNavigate("promotions")}
        onGoToCart={() => onNavigate("cart")}
        initialTab="none"
        hasSellerAccess={hasSellerAccess}
        onGoToSellerProducts={() => onNavigate("seller-products")}
        onGoToProfile={(nextTab = "info") => {
          setTab(nextTab);
        }}
        onGoToAdmin={() => onNavigate("admin-users")}
        onLogout={onLogout}
        notifications={notifications}
        onMarkNotificationRead={onMarkNotificationRead}
        onMarkAllNotificationsRead={onMarkAllNotificationsRead}
        onRemoveNotification={onRemoveNotification}
        onSelectNotification={onSelectNotification}
      />
      <main className="max-w-[1400px] mx-auto px-4 md:px-8 pt-6">
        <ProfileIntro tab={tab} />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <ProfileSidebar
            profile={profile}
            initials={initials}
            tab={tab}
            maskIdentityNumber={maskIdentityNumber}
            onTabChange={(nextTab) => {
              setTab(nextTab);
              if (nextTab === "reputation") setRatingsPage(1);
            }}
          />
          <ProfileContentPanel
            tab={tab}
            profile={profile}
            form={form}
            editing={editing}
            saving={saving}
            loading={loading}
            password={password}
            confirmation={confirmation}
            showPassword={showPassword}
            reputation={reputation}
            ratings={ratings}
            ratingsPage={ratingsPage}
            reputationLoading={reputationLoading}
            reputationError={reputationError}
            genderLabels={genderLabels}
            today={todayDateOnly()}
            onReloadProfile={() => void loadProfile()}
            onChange={updateField}
            onEdit={() => setEditing(true)}
            onCancel={() => {
              setForm(toProfileForm(profile!));
              setEditing(false);
            }}
            onSubmitProfile={submitProfile}
            onPasswordChange={setPassword}
            onConfirmationChange={setConfirmation}
            onTogglePassword={() => setShowPassword((value) => !value)}
            onSubmitPassword={submitPassword}
            onRetryReputation={() => {
              setReputation(null);
              setRatings(null);
              setReputationReloadKey((current) => current + 1);
            }}
            onPreviousRatings={() =>
              setRatingsPage((current) => Math.max(1, current - 1))
            }
            onNextRatings={() => setRatingsPage((current) => current + 1)}
            onNotice={(type, text) =>
              type === "success" ? success(text) : showError(text)
            }
            onSellerAccessChange={setHasSellerAccess}
          />
        </div>
      </main>
    </div>
  );
};
