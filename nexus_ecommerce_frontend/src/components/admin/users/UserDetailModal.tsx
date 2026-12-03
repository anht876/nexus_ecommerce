import { useState } from "react";
import type { AdminUsersState } from "../../../hooks/useAdminUsers";
import { formatDateOnly } from "../../../lib/format";
import { Button } from "../../ui/button";
import { DialogTitle, DialogDescription } from "../../ui/dialog";
import { Tooltip, TooltipContent, TooltipTrigger } from "../../ui/tooltip";
import { Copy, Edit, Eye, EyeOff, Key, Shield } from "lucide-react";
import { AdminUserDialog } from "./AdminUserDialog";

type Props = Pick<
  AdminUsersState,
  | "detailUser"
  | "setDetailUser"
  | "detailUserId"
  | "detailLoading"
  | "detailError"
  | "loadUserDetail"
  | "openPasswordModal"
  | "openRoleModal"
  | "openUserEdit"
  | "canChangeUserRole"
  | "getRoleBadge"
  | "getStatusBadge"
>;

function maskIdentity(value?: string) {
  if (!value) return "Chưa cung cấp";
  if (value.length < 7) return "*".repeat(value.length);
  return `${value.slice(0, 3)}${"*".repeat(value.length - 6)}${value.slice(-3)}`;
}

function shortId(value: string) {
  return `...${value.slice(-4)}`;
}

function DetailSkeleton() {
  return (
    <div className="space-y-4 p-6" aria-label="Đang tải thông tin">
      <div className="h-20 animate-pulse rounded-xl bg-surface" />
      <div className="h-40 animate-pulse rounded-xl bg-surface" />
      <div className="h-20 animate-pulse rounded-xl bg-surface" />
    </div>
  );
}

export function UserDetailModal({
  detailUser,
  setDetailUser,
  detailUserId,
  detailLoading,
  detailError,
  loadUserDetail,
  openPasswordModal,
  openRoleModal,
  openUserEdit,
  canChangeUserRole,
  getRoleBadge,
  getStatusBadge,
}: Props) {
  const [showIdentity, setShowIdentity] = useState(false);
  const [copied, setCopied] = useState(false);
  const user = detailUser;
  const role = user ? getRoleBadge(user.role) : null;
  const status = user ? getStatusBadge(user.status) : null;

  const copyId = () => {
    if (!user || !navigator.clipboard) return;
    navigator.clipboard
      .writeText(user.id)
      .then(() => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      })
      .catch(() => setCopied(false));
  };

  return (
    <AdminUserDialog
      open={Boolean(user || detailLoading || detailError)}
      onClose={() => {
        if (!detailLoading) {
          setDetailUser(null);
          setShowIdentity(false);
        }
      }}
      showCloseButton={false}
      className="max-w-xl max-h-screen overflow-hidden p-0"
    >
      {detailLoading && <DetailSkeleton />}
      {!detailLoading && detailError && (
        <div className="space-y-4 p-6">
          <DialogTitle>Không thể tải thông tin</DialogTitle>
          <DialogDescription>{detailError}</DialogDescription>
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              onClick={() => detailUserId && loadUserDetail(detailUserId)}
            >
              Thử lại
            </Button>
            <Button variant="ghost" onClick={() => setDetailUser(null)}>
              Đóng
            </Button>
          </div>
        </div>
      )}
      {!detailLoading && !detailError && user && (
        <div className="flex max-h-screen flex-col overflow-hidden rounded-2xl bg-white">
          <div className="flex items-center gap-3 bg-slate-900 p-5 text-white">
            <img
              src={
                user.avatar ||
                "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=160&q=80"
              }
              alt={user.name}
              className="size-12 rounded-full border border-indigo-300 object-cover"
            />
            <div className="min-w-0 flex-1">
              <DialogTitle className="truncate text-white">
                {user.name}
              </DialogTitle>
              <DialogDescription className="truncate text-slate-300">
                {user.email} • {user.phone}
              </DialogDescription>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="text-slate-200 hover:bg-slate-800 hover:text-white"
              onClick={copyId}
              aria-label="Sao chép mã định danh"
            >
              <Copy />
              {copied ? "Đã sao chép" : shortId(user.id)}
            </Button>
          </div>

          <div className="space-y-5 overflow-y-auto p-6">
            <div className="grid grid-cols-2 gap-3 rounded-xl border border-border bg-surface p-4 text-sm">
              <div>
                <span className="text-xs text-slate-500">Vai trò</span>
                <p className="font-semibold text-primary">{role?.label}</p>
              </div>
              <div>
                <span className="text-xs text-slate-500">Trạng thái</span>
                <p className="flex items-center gap-2 font-semibold text-heading">
                  <span className={`size-2 rounded-full ${status?.dot}`} />
                  {status?.label}
                </p>
              </div>
            </div>

            <section>
              <h3 className="mb-2 text-sm font-bold text-heading">
                Thông tin cá nhân & địa chỉ
              </h3>
              <div className="grid grid-cols-2 gap-4 rounded-xl border border-border p-4 text-sm">
                <DetailValue label="Họ và tên" value={user.name} />
                <DetailValue label="Email" value={user.email} />
                <DetailValue label="Số điện thoại" value={user.phone} />
                <div>
                  <span className="text-xs text-slate-500">Số CCCD</span>
                  <div className="flex items-center gap-2 font-semibold text-heading">
                    <span>
                      {showIdentity
                        ? user.idCardNumber || "Chưa cung cấp"
                        : maskIdentity(user.idCardNumber)}
                    </span>
                    {user.idCardNumber && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-7"
                            onClick={() => setShowIdentity((value) => !value)}
                            aria-label={
                              showIdentity ? "Ẩn số CCCD" : "Hiện số CCCD"
                            }
                          >
                            {showIdentity ? <EyeOff /> : <Eye />}
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {showIdentity ? "Ẩn số CCCD" : "Hiện số CCCD"}
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                </div>
                <DetailValue
                  label="Ngày sinh"
                  value={formatDateOnly(user.dateOfBirth) || "Chưa cập nhật"}
                />
                <DetailValue
                  label="Giới tính"
                  value={
                    user.gender === "MALE"
                      ? "Nam"
                      : user.gender === "FEMALE"
                        ? "Nữ"
                        : user.gender === "OTHER"
                          ? "Khác"
                          : "Chưa xác định"
                  }
                />
                <div className="col-span-2">
                  <DetailValue
                    label="Địa chỉ"
                    value={user.address || "Chưa cập nhật"}
                  />
                </div>
              </div>
            </section>

            <section>
              <h3 className="mb-2 text-sm font-bold text-heading">
                Hoạt động tài khoản
              </h3>
              <div className="space-y-2 rounded-xl border border-border bg-surface p-4 text-sm">
                <DetailValue
                  label="Lần đăng nhập gần nhất"
                  value={user.lastActive || "Chưa cập nhật"}
                />
                <DetailValue
                  label="Địa chỉ IP gần nhất"
                  value={user.lastLoginIp || "Chưa cập nhật"}
                />
              </div>
            </section>

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => openUserEdit(user)}>
                <Edit />
                Sửa thông tin
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  openPasswordModal(user);
                }}
              >
                <Key />
                Đổi mật khẩu
              </Button>
              {canChangeUserRole(user) && (
                <Button variant="outline" onClick={() => openRoleModal(user)}>
                  <Shield />
                  Đổi vai trò
                </Button>
              )}
            </div>
          </div>
          <div className="flex justify-end border-t border-border bg-surface p-4">
            <Button
              variant="outline"
              onClick={() => {
                setDetailUser(null);
                setShowIdentity(false);
              }}
            >
              Đóng
            </Button>
          </div>
        </div>
      )}
    </AdminUserDialog>
  );
}

function DetailValue({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-xs text-slate-500">{label}</span>
      <p className="font-semibold text-heading">{value}</p>
    </div>
  );
}
