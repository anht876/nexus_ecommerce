import React, { useState } from "react";
import { RefreshCw, Users } from "lucide-react";
import type { AdminUser } from "../../../types/adminType";
import { useSupportUsers } from "../../../hooks/useSupportUsers";
import { hasPrivilege } from "../../../utils/tokenUtils";
import { Button } from "../../ui/button";
import { SupportCard, SupportSectionHeader } from "../SupportShell";
import { SupportPagination } from "../SupportPagination";
import { SupportStateBlock } from "../SupportStateBlock";
import { SupportUserFilters } from "./SupportUserFilters";
import { SupportUserTable } from "./SupportUserTable";
import { SupportUserDetailModal } from "./SupportUserDetailModal";
import { SupportUserEditModal } from "./SupportUserEditModal";
import { SupportUserStatusModal } from "./SupportUserStatusModal";

type SupportUsersViewProps = {
  onInspectReputation: (userId: string) => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
};

export function SupportUsersView({
  onInspectReputation,
  onSuccess,
  onError,
}: SupportUsersViewProps) {
  const {
    query,
    items,
    total,
    totalPages,
    loading,
    error,
    patchQuery,
    resetFilters,
    reload,
    replaceItem,
  } = useSupportUsers();

  const [detailUser, setDetailUser] = useState<AdminUser | null>(null);
  const [editUser, setEditUser] = useState<AdminUser | null>(null);
  const [statusUser, setStatusUser] = useState<AdminUser | null>(null);

  const canEdit = hasPrivilege("USER.UPDATE");
  const canViewReputation = hasPrivilege("USER.REPUTATION.VIEW");

  const handleSaved = (updated: AdminUser) => {
    replaceItem(updated);
    setDetailUser((current) =>
      current && current.id === updated.id ? updated : current,
    );
  };

  return (
    <>
      <SupportSectionHeader
        icon={Users}
        title="Danh sách người dùng"
        description="Tra cứu tài khoản người mua và người bán, xem chi tiết liên hệ, cập nhật thông tin và điều chỉnh trạng thái theo quyền được cấp."
        actions={
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={reload}
            disabled={loading}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Làm mới
          </Button>
        }
      />

      <SupportUserFilters
        query={query}
        onChange={patchQuery}
        onReset={resetFilters}
      />

      <SupportCard>
        {loading && <SupportStateBlock state="loading" />}

        {!loading && error && (
          <SupportStateBlock
            state="error"
            description={error}
            onRetry={reload}
          />
        )}

        {!loading && !error && items.length === 0 && (
          <SupportStateBlock
            state="empty"
            title="Không tìm thấy người dùng"
            description="Hãy thử từ khóa khác hoặc bỏ bớt điều kiện lọc."
          />
        )}

        {!loading && !error && items.length > 0 && (
          <>
            <SupportUserTable
              items={items}
              canEdit={canEdit}
              canViewReputation={canViewReputation}
              onOpenDetail={setDetailUser}
              onOpenEdit={setEditUser}
              onOpenStatus={setStatusUser}
              onOpenReputation={(user) => onInspectReputation(user.id)}
            />
            <SupportPagination
              page={query.page}
              totalPages={totalPages}
              total={total}
              limit={query.limit}
              onPageChange={(page) => patchQuery({ page })}
              onLimitChange={(limit) => patchQuery({ limit })}
            />
          </>
        )}
      </SupportCard>

      {detailUser && (
        <SupportUserDetailModal
          user={detailUser}
          canEdit={canEdit}
          canViewReputation={canViewReputation}
          onClose={() => setDetailUser(null)}
          onEdit={(user) => {
            setDetailUser(null);
            setEditUser(user);
          }}
          onViewReputation={(user) => {
            setDetailUser(null);
            onInspectReputation(user.id);
          }}
        />
      )}

      {editUser && (
        <SupportUserEditModal
          user={editUser}
          onClose={() => setEditUser(null)}
          onSaved={handleSaved}
          onSuccess={onSuccess}
          onError={onError}
        />
      )}

      {statusUser && (
        <SupportUserStatusModal
          user={statusUser}
          onClose={() => setStatusUser(null)}
          onSaved={handleSaved}
          onSuccess={onSuccess}
          onError={onError}
        />
      )}
    </>
  );
}
