import React, { useEffect, useMemo, useState } from "react";
import { RefreshCw, UserCog } from "lucide-react";
import { listAdminPrivileges, listAdminRoles } from "../../../api/adminApi";
import { getMyProfile } from "../../../api/profileApi";
import type { AdminPrivilege, AdminRole } from "../../../types/adminType";
import type { UserProfile } from "../../../types/authType";
import { formatDateTime } from "../../../lib/format";
import { describeApiError } from "../../../utils/supportMessages";
import { getGrantedPrivileges } from "../../../utils/tokenUtils";
import { Button } from "../../ui/button";
import { AccountStatusBadge, RoleBadge } from "../SupportBadges";
import { getInitials } from "../supportNav";
import {
  SupportCard,
  SupportField,
  SupportSectionHeader,
} from "../SupportShell";
import { SupportStateBlock } from "../SupportStateBlock";
import { PrivilegeGroupList } from "./PrivilegeGroupList";
import { SupportProfileForm } from "./SupportProfileForm";

type SupportProfileViewProps = {
  onProfileUpdated: (profile: UserProfile) => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
};

function resolvePrivileges(profile: UserProfile, roles: AdminRole[]): string[] {
  const fromToken = getGrantedPrivileges();
  if (fromToken.length > 0) return fromToken;

  const owned = new Set<string>();
  for (const code of profile.roles || []) {
    const role = roles.find((entry) => entry.code === code);
    for (const privilege of role?.privileges || []) {
      owned.add(privilege);
    }
  }
  return Array.from(owned);
}

export function SupportProfileView({
  onProfileUpdated,
  onSuccess,
  onError,
}: SupportProfileViewProps) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [roles, setRoles] = useState<AdminRole[]>([]);
  const [privileges, setPrivileges] = useState<AdminPrivilege[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    getMyProfile()
      .then((result) => {
        if (!active) return;
        setProfile(result);
        return Promise.all([listAdminRoles(), listAdminPrivileges()])
          .then(([roleResult, privilegeResult]) => {
            if (!active) return;
            setRoles(roleResult.items || []);
            setPrivileges(privilegeResult.items || []);
          })
          .catch(() => {
            if (!active) return;
            setRoles([]);
            setPrivileges([]);
          });
      })
      .catch((requestError) => {
        if (!active) return;
        setProfile(null);
        setError(
          describeApiError(
            requestError,
            "Không tải được thông tin cá nhân. Vui lòng thử lại.",
          ),
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [reloadToken]);

  const privilegeDescriptions = useMemo(() => {
    const map: Record<string, string> = {};
    for (const privilege of privileges) {
      map[privilege.code] = privilege.description;
    }
    return map;
  }, [privileges]);

  const handleSaved = (updated: UserProfile) => {
    setProfile(updated);
    onProfileUpdated(updated);
  };

  return (
    <>
      <SupportSectionHeader
        icon={UserCog}
        title="Thông tin của tôi"
        description="Xem và cập nhật thông tin cá nhân của bạn, đồng thời tra cứu vai trò và quyền hạn đang được cấp."
        actions={
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={() => setReloadToken((token) => token + 1)}
            disabled={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Làm mới
          </Button>
        }
      />

      {loading && (
        <SupportCard>
          <SupportStateBlock state="loading" />
        </SupportCard>
      )}

      {!loading && error && (
        <SupportCard>
          <SupportStateBlock
            state="error"
            description={error}
            onRetry={() => setReloadToken((token) => token + 1)}
          />
        </SupportCard>
      )}

      {!loading && !error && profile && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-500 to-sky-700 text-lg font-extrabold text-white">
              {getInitials(profile.fullName, profile.email)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-extrabold text-slate-900">
                {profile.fullName}
              </p>
              <p className="truncate text-xs text-slate-500">{profile.email}</p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {(profile.roles?.length ? profile.roles : ["USER"]).map(
                  (role) => (
                    <RoleBadge key={role} role={role} />
                  ),
                )}
                <AccountStatusBadge status={profile.status} />
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-4 border-t border-slate-100 pt-3 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
              <SupportField
                label="Đăng nhập gần nhất"
                value={formatDateTime(profile.lastLoginAt)}
              />
              <SupportField
                label="Ngày tham gia"
                value={formatDateTime(profile.createdAt)}
              />
            </dl>
          </div>

          <SupportCard
            title="Cập nhật thông tin cá nhân"
            description="Thay đổi sẽ áp dụng ngay sau khi lưu"
          >
            <SupportProfileForm
              profile={profile}
              onSaved={handleSaved}
              onSuccess={onSuccess}
              onError={onError}
            />
          </SupportCard>

          <SupportCard
            title="Vai trò & quyền hạn được cấp"
            description="Chỉ xem, do quản trị viên phân quyền"
          >
            <PrivilegeGroupList
              codes={resolvePrivileges(profile, roles)}
              descriptions={privilegeDescriptions}
              emptyTitle="Chưa xác định được quyền hạn"
              emptyDescription="Hãy đăng nhập lại để hệ thống cập nhật quyền hạn mới nhất."
            />
          </SupportCard>
        </div>
      )}
    </>
  );
}
