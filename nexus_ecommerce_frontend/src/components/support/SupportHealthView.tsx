import React, { useEffect, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Database,
  RefreshCw,
  Server,
  XCircle,
} from "lucide-react";
import { getIdentityHealth } from "../../api/supportApi";
import type { IdentityHealth } from "../../types/supportType";
import { formatDateTime } from "../../lib/format";
import { describeApiError } from "../../utils/supportMessages";
import { Button } from "../ui/button";
import { SupportCard, SupportSectionHeader } from "./SupportShell";
import { SupportStateBlock } from "./SupportStateBlock";

type HealthTileProps = {
  icon: typeof Server;
  label: string;
  description: string;
  state: string | null;
};

function HealthTile({
  icon: Icon,
  label,
  description,
  state,
}: HealthTileProps) {
  const isUp = state === "UP";
  return (
    <div
      className={`rounded-xl border p-4 ${
        isUp ? "border-emerald-200 bg-emerald-50" : "border-rose-200 bg-rose-50"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Icon
            className={`mt-0.5 h-4 w-4 shrink-0 ${
              isUp ? "text-emerald-600" : "text-rose-600"
            }`}
          />
          <div>
            <p className="text-xs font-extrabold text-slate-900">{label}</p>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-600">
              {description}
            </p>
          </div>
        </div>
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold ${
            isUp
              ? "bg-emerald-100 text-emerald-700"
              : "bg-rose-100 text-rose-700"
          }`}
        >
          {isUp ? (
            <CheckCircle2 className="h-3 w-3" />
          ) : (
            <XCircle className="h-3 w-3" />
          )}
          {isUp ? "Bình thường" : "Gián đoạn"}
        </span>
      </div>
    </div>
  );
}

export function SupportHealthView() {
  const [health, setHealth] = useState<IdentityHealth | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    getIdentityHealth()
      .then((result) => {
        if (!active) return;
        setHealth(result);
        setCheckedAt(result.checkedAt || new Date().toISOString());
      })
      .catch((requestError) => {
        if (!active) return;
        setHealth(null);
        setCheckedAt(new Date().toISOString());
        setError(
          describeApiError(
            requestError,
            "Không kiểm tra được tình trạng hệ thống. Vui lòng thử lại.",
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

  const retry = () => setReloadToken((token) => token + 1);

  return (
    <>
      <SupportSectionHeader
        icon={Activity}
        title="Tình trạng hệ thống"
        description="Kiểm tra dịch vụ tài khoản và kết nối dữ liệu để biết hệ thống có đang hoạt động bình thường hay không."
        actions={
          <Button
            variant="outline"
            size="sm"
            className="text-xs"
            onClick={retry}
            disabled={loading}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            />
            Kiểm tra lại
          </Button>
        }
      />

      <SupportCard
        title="Kết quả kiểm tra"
        description={
          checkedAt
            ? `Kiểm tra lúc ${formatDateTime(checkedAt)}`
            : "Chưa thực hiện kiểm tra"
        }
      >
        {loading && <SupportStateBlock state="loading" compact />}

        {!loading && error && (
          <div className="space-y-4 p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <HealthTile
                icon={Server}
                label="Dịch vụ tài khoản"
                description="Xử lý đăng nhập, hồ sơ và phân quyền người dùng."
                state={null}
              />
              <HealthTile
                icon={Database}
                label="Kết nối dữ liệu"
                description="Nơi lưu trữ thông tin tài khoản và lịch sử thao tác."
                state={null}
              />
            </div>
            <SupportStateBlock
              state="error"
              title="Hệ thống đang không phản hồi"
              description={error}
              onRetry={retry}
              compact
            />
          </div>
        )}

        {!loading && !error && health && (
          <div className="space-y-4 p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <HealthTile
                icon={Server}
                label="Dịch vụ tài khoản"
                description="Xử lý đăng nhập, hồ sơ và phân quyền người dùng."
                state={health.status}
              />
              <HealthTile
                icon={Database}
                label="Kết nối dữ liệu"
                description="Nơi lưu trữ thông tin tài khoản và lịch sử thao tác."
                state={health.database}
              />
            </div>

            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <dl className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Thời điểm kiểm tra
                  </dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {formatDateTime(health.checkedAt) || "Chưa có"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Tổng quan
                  </dt>
                  <dd className="mt-0.5 font-semibold text-slate-900">
                    {health.status === "UP" && health.database === "UP"
                      ? "Toàn bộ dịch vụ hoạt động bình thường"
                      : "Có thành phần đang gián đoạn"}
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}
      </SupportCard>
    </>
  );
}
