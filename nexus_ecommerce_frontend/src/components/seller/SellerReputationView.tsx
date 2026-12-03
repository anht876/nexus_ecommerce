import { useCallback, useEffect, useState } from "react";
import { Award, RefreshCw, Star, TrendingUp } from "lucide-react";
import {
  getReputationBadges,
  getUserRatings,
  getUserReputation,
} from "../../api/reputationApi";
import type {
  ReputationBadges,
  ReputationRatings,
  ReputationSummary,
} from "../../types/authType";
import { formatSellerDate } from "../../utils/sellerCenterFormat";
import { SellerPageState } from "./SellerPageState";

export function SellerReputationView({ userId }: { userId: string }) {
  const [page, setPage] = useState(1);
  const [summary, setSummary] = useState<ReputationSummary | null>(null);
  const [ratings, setRatings] = useState<ReputationRatings | null>(null);
  const [badges, setBadges] = useState<ReputationBadges | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [refresh, setRefresh] = useState(0);

  const retry = useCallback(() => setRefresh((value) => value + 1), []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      getUserReputation(userId),
      getUserRatings(userId, page, 5),
      getReputationBadges(userId),
    ])
      .then(([nextSummary, nextRatings, nextBadges]) => {
        if (!active) return;
        setSummary(nextSummary);
        setRatings(nextRatings);
        setBadges(nextBadges);
      })
      .catch((reason) => {
        if (active) setError(reason);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, page, refresh]);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
            Seller Center / Tài khoản
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-950">
            Uy tín người bán
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Theo dõi điểm uy tín, đánh giá và mức độ tin cậy của shop.
          </p>
        </div>
        <button
          type="button"
          onClick={retry}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50"
        >
          <RefreshCw size={16} />
          Làm mới
        </button>
      </header>

      <SellerPageState loading={loading} error={error} retry={retry}>
        {summary && ratings && (
          <>
            <section className="grid gap-4 md:grid-cols-3">
              <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-center gap-2 text-sm text-slate-500">
                  <TrendingUp className="h-4 w-4 text-emerald-600" />
                  Điểm uy tín
                </div>
                <p className="mt-3 text-3xl font-bold text-slate-950">
                  {summary.score}
                </p>
              </article>
              <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-center gap-2 text-sm text-slate-500">
                  <Award className="h-4 w-4 text-amber-500" />
                  Trust level
                </div>
                <p className="mt-3 text-2xl font-bold text-slate-950">
                  {summary.trustLevel}
                </p>
              </article>
              <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
                <div className="flex items-center gap-2 text-sm text-slate-500">
                  <Star className="h-4 w-4 text-amber-500" />
                  Đánh giá
                </div>
                <p className="mt-3 text-3xl font-bold text-slate-950">
                  {ratings.averageScore ?? "—"}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {ratings.pagination.total} đánh giá
                </p>
              </article>
            </section>

            <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {[
                { label: "Giao dịch", value: summary.transactionSummary.total },
                {
                  label: "Thành công",
                  value: summary.transactionSummary.successful,
                },
                { label: "Thất bại", value: summary.transactionSummary.failed },
                {
                  label: "Đấu giá thành công",
                  value: summary.transactionSummary.successfulAuctions,
                },
                {
                  label: "Đấu giá thất bại",
                  value: summary.transactionSummary.failedAuctions,
                },
              ].map((item) => (
                <article
                  key={item.label}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                >
                  <p className="text-xs text-slate-500">{item.label}</p>
                  <p className="mt-2 text-xl font-bold text-slate-950">
                    {item.value}
                  </p>
                </article>
              ))}
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-slate-950">
                    Đánh giá từ người dùng
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    Những phản hồi sau giao dịch với shop.
                  </p>
                </div>
                <span className="text-xs text-slate-500">
                  Trang {ratings.pagination.page} · {ratings.pagination.total}{" "}
                  đánh giá
                </span>
              </div>
              {ratings.items.length ? (
                <div className="mt-4 divide-y divide-slate-100">
                  {ratings.items.map((item) => (
                    <article
                      key={item.id}
                      className="py-4 first:pt-0 last:pb-0"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium text-slate-900">
                          {item.rater_name}
                        </p>
                        <time className="text-xs text-slate-500">
                          {formatSellerDate(item.submitted_at)}
                        </time>
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-sm">
                        <span className="font-semibold text-amber-600">
                          ★ {item.score}/5
                        </span>
                        <span className="text-xs text-slate-400">
                          {item.transaction_type}
                        </span>
                      </div>
                      {item.comment && (
                        <p className="mt-2 text-sm leading-6 text-slate-600">
                          {item.comment}
                        </p>
                      )}
                    </article>
                  ))}
                </div>
              ) : (
                <p className="py-10 text-center text-sm text-slate-500">
                  Chưa có đánh giá.
                </p>
              )}
              <div className="mt-5 flex items-center justify-end gap-3 text-sm text-slate-600">
                <button
                  type="button"
                  disabled={page <= 1}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40"
                  onClick={() => setPage((value) => value - 1)}
                >
                  Trước
                </button>
                <button
                  type="button"
                  disabled={
                    page * ratings.pagination.limit >= ratings.pagination.total
                  }
                  className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40"
                  onClick={() => setPage((value) => value + 1)}
                >
                  Sau
                </button>
              </div>
            </section>

            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex items-center gap-2">
                <Award className="h-4 w-4 text-amber-500" />
                <h2 className="font-semibold text-slate-950">Huy hiệu</h2>
              </div>
              {badges?.configured && badges.items.length ? (
                <div className="mt-4 grid gap-3 md:grid-cols-2">
                  {badges.items.map((badge) => (
                    <article
                      key={badge.code}
                      className="rounded-lg border border-slate-200 bg-slate-50 p-4"
                    >
                      <p className="font-medium text-slate-900">{badge.name}</p>
                      <p className="mt-1 text-sm text-slate-500">
                        {badge.description}
                      </p>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-500">
                  Chưa có huy hiệu được thiết lập.
                </p>
              )}
            </section>

            <p className="text-xs text-slate-500">
              Cập nhật gần nhất: {formatSellerDate(summary.updatedAt)}
            </p>
          </>
        )}
      </SellerPageState>
    </div>
  );
}
