import React from "react";
import type { AdminRolesState } from "../../../hooks/useAdminRoles";
import { Button } from "../../ui/button";
import { ShieldCheck } from "lucide-react";
import { PermissionSelector } from "./PermissionSelector";

type Props = Pick<
  AdminRolesState,
  | "selectedRole"
  | "activeTab"
  | "setActiveTab"
  | "allPermissions"
  | "isSystemRole"
  | "searchPermQuery"
  | "setSearchPermQuery"
  | "handleTogglePermission"
  | "handleToggleModulePerms"
  | "auditLogs"
>;

export function RoleEditor({
  selectedRole,
  activeTab,
  setActiveTab,
  allPermissions,
  isSystemRole,
  searchPermQuery,
  setSearchPermQuery,
  handleTogglePermission,
  handleToggleModulePerms,
  auditLogs,
}: Props) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
      <div className="p-4 sm:p-5 bg-slate-900 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="font-extrabold text-base text-white">
                {selectedRole.name}
              </h3>
              <span
                className={`text-[10px] px-2 py-0.5 rounded font-bold border ${selectedRole.badgeColor}`}
              >
                {selectedRole.roleKey}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">
              {selectedRole.description}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-slate-800 p-1 rounded-xl text-xs font-semibold">
          <Button
            variant={activeTab === "matrix" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("matrix")}
          >
            Ma trận đặc quyền ({selectedRole.permissions.length})
          </Button>
          <Button
            variant={activeTab === "members" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("members")}
          >
            Thành viên gán vai trò ({selectedRole.userCount})
          </Button>
          <Button
            variant={activeTab === "audit" ? "default" : "ghost"}
            size="sm"
            onClick={() => setActiveTab("audit")}
          >
            Lịch sử phân quyền (Audit Log)
          </Button>
        </div>
      </div>

      {activeTab === "matrix" && (
        <PermissionSelector
          allPermissions={allPermissions}
          selectedRole={selectedRole}
          isSystemRole={isSystemRole}
          searchPermQuery={searchPermQuery}
          setSearchPermQuery={setSearchPermQuery}
          handleTogglePermission={handleTogglePermission}
          handleToggleModulePerms={handleToggleModulePerms}
        />
      )}

      {activeTab === "members" && (
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <span className="font-bold text-xs text-slate-800">
              Danh sách cán bộ & người dùng được chỉ định vai trò [
              {selectedRole.name}]
            </span>
            <span className="text-xs text-slate-400">
              {selectedRole.userCount === null
                ? "Chưa có dữ liệu số người dùng"
                : `Tổng cộng ${selectedRole.userCount} tài khoản`}
            </span>
          </div>

          <div className="space-y-2">
            {selectedRole.assignedUsers &&
            selectedRole.assignedUsers.length > 0 ? (
              selectedRole.assignedUsers.map((email, idx) => (
                <div
                  key={idx}
                  className="p-3 bg-slate-50 rounded-xl border border-slate-200 flex items-center justify-between"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-indigo-600 text-white font-bold text-xs flex items-center justify-center">
                      {email.slice(0, 2).toUpperCase()}
                    </div>
                    <div>
                      <span className="font-bold text-xs text-slate-900 block">
                        {email}
                      </span>
                      <span className="text-[11px] text-slate-500 block">
                        Xác thực 2FA: Bắt buộc • Cán bộ cấp quyền
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                    Đang hoạt động
                  </span>
                </div>
              ))
            ) : (
              <div className="p-8 text-center text-slate-400 text-xs">
                Chưa có danh sách người dùng được gán cho vai trò này.
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === "audit" && (
        <div className="p-6 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100">
            <div>
              <span className="font-bold text-xs text-slate-800 block">
                Nhật ký kiểm toán biến động quyền hạn (Security Audit Trail)
              </span>
              <span className="text-[11px] text-slate-400">
                Dữ liệu được lưu trữ bất biến (Immutable) theo tiêu chuẩn bảo
                mật SRS §1.2
              </span>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 font-bold border border-indigo-200">
              Log lưu trữ 365 ngày
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase text-[10px] font-bold border-b border-slate-200">
                <tr>
                  <th className="py-2.5 px-3">Thời gian</th>
                  <th className="py-2.5 px-3">Người thực hiện</th>
                  <th className="py-2.5 px-3">Hành động</th>
                  <th className="py-2.5 px-3">Đối tượng</th>
                  <th className="py-2.5 px-3">Chi tiết thay đổi</th>
                  <th className="py-2.5 px-3">Địa chỉ IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 text-slate-500 font-mono text-[11px]">
                      {log.timestamp}
                    </td>
                    <td className="py-2.5 px-3 font-bold text-slate-900">
                      {log.actorName}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="text-[10px] px-2 py-0.5 rounded font-bold font-mono bg-indigo-50 text-indigo-700 border border-indigo-200">
                        {log.action}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-800 font-medium">
                      {log.target}
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      {log.details}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-400 text-[10px]">
                      {log.ipAddress}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
