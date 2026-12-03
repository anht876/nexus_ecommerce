import React from "react";
import type { AdminRolesState } from "../../../hooks/useAdminRoles";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import {
  AlertCircle,
  Key,
  Layers,
  Lock,
  Search,
  Server,
  ShieldCheck,
  Users,
} from "lucide-react";

const modules = [
  {
    id: "users",
    title: "Quản lý Người dùng & Định danh",
    icon: Users,
    desc: "Hồ sơ người dùng, xác minh KYC CCCD và điểm uy tín SRS",
  },
  {
    id: "roles",
    title: "Phân quyền & Vai trò (RBAC)",
    icon: ShieldCheck,
    desc: "Cấu hình ma trận đặc quyền và gán quyền nhân viên",
  },
  {
    id: "catalog",
    title: "Kiểm duyệt Hàng hóa & Kho bãi",
    icon: Layers,
    desc: "Duyệt đăng sản phẩm, kho WH_001 và gỡ bỏ hàng nhái",
  },
  {
    id: "auctions",
    title: "Phiên Đấu giá & Anti-Sniping",
    icon: Key,
    desc: "Giám sát đấu giá, hủy bước giá nghi vấn và gia hạn 5 phút",
  },
  {
    id: "finance",
    title: "Tài chính & Ví Ký quỹ Escrow",
    icon: Lock,
    desc: "Quản lý giữ tiền 3 ngày, phí sàn 5%/8% và duyệt rút tiền",
  },
  {
    id: "disputes",
    title: "Trọng tài Tranh chấp & Đổi trả",
    icon: AlertCircle,
    desc: "Xem chứng cứ và ban hành phán quyết hoàn tiền tối cao",
  },
  {
    id: "system",
    title: "Cấu hình Hệ thống & Audit Log",
    icon: Server,
    desc: "Nhật ký bất biến, cấu hình hạn mức SLA 48h và xuất báo cáo",
  },
] as const;

type Props = Pick<
  AdminRolesState,
  | "allPermissions"
  | "selectedRole"
  | "isSystemRole"
  | "searchPermQuery"
  | "setSearchPermQuery"
  | "handleTogglePermission"
  | "handleToggleModulePerms"
>;

export function PermissionSelector({
  allPermissions,
  selectedRole,
  isSystemRole,
  searchPermQuery,
  setSearchPermQuery,
  handleTogglePermission,
  handleToggleModulePerms,
}: Props) {
  return (
    <div className="p-4 sm:p-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <Input
            type="text"
            placeholder="Lọc tên hoặc mã quyền"
            value={searchPermQuery}
            onChange={(event) => setSearchPermQuery(event.target.value)}
            className="pl-9 text-xs"
          />
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span>Trạng thái:</span>
          <span className="font-bold text-slate-900">
            Đã kích hoạt {selectedRole.permissions.length} trên tổng số{" "}
            {allPermissions.length} quyền
          </span>
        </div>
      </div>

      <div className="space-y-6">
        {modules.map((mod) => {
          const modulePerms = allPermissions.filter(
            (permission) =>
              permission.module === mod.id &&
              (!searchPermQuery ||
                permission.name
                  .toLowerCase()
                  .includes(searchPermQuery.toLowerCase()) ||
                permission.key
                  .toLowerCase()
                  .includes(searchPermQuery.toLowerCase()) ||
                permission.description
                  .toLowerCase()
                  .includes(searchPermQuery.toLowerCase())),
          );

          if (modulePerms.length === 0) return null;

          const activeCount = modulePerms.filter((permission) =>
            selectedRole.permissions.includes(permission.key),
          ).length;
          const isAllActive = activeCount === modulePerms.length;
          const Icon = mod.icon;

          return (
            <div
              key={mod.id}
              className="rounded-xl border border-slate-200 overflow-hidden"
            >
              <div className="p-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <span className="font-bold text-xs text-slate-900 block">
                      {mod.title}
                    </span>
                    <span className="text-[11px] text-slate-500 block">
                      {mod.desc}
                    </span>
                  </div>
                </div>

                {!isSystemRole && (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        handleToggleModulePerms(mod.id, !isAllActive)
                      }
                    >
                      {isAllActive ? "Bỏ chọn toàn bộ" : "Bật toàn bộ"}
                    </Button>
                  </div>
                )}
              </div>

              <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-3 bg-white">
                {modulePerms.map((perm) => {
                  const isGranted = selectedRole.permissions.includes(perm.key);
                  const isRootRole = isSystemRole;

                  return (
                    <div
                      key={perm.key}
                      onClick={() =>
                        !isRootRole && handleTogglePermission(perm.key)
                      }
                      className={`p-3 rounded-xl border transition-all flex items-start gap-3 select-none ${
                        isGranted
                          ? "bg-indigo-50/50 border-indigo-200"
                          : "bg-slate-50/40 border-slate-200 hover:border-slate-300"
                      } ${isRootRole ? "cursor-default" : "cursor-pointer"}`}
                    >
                      <label className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
                        <input
                          type="checkbox"
                          checked={isGranted}
                          disabled={isRootRole}
                          onChange={() =>
                            !isRootRole && handleTogglePermission(perm.key)
                          }
                          className="size-4 accent-indigo-600"
                        />
                        <span className="sr-only">{perm.name}</span>
                      </label>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs text-slate-900">
                            {perm.name}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-100 text-slate-600">
                            {perm.key}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                          {perm.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
