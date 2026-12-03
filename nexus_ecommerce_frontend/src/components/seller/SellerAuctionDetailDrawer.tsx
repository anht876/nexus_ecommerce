import { Pencil, X, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import {
  inviteAuctionUsers,
  listAuctionBids,
  removeAuctionInvitation,
} from "../../api/auctionApi";
import { useToast } from "../ToastProvider";
import type { AuctionBid } from "../../types/auctionType";
import { Button } from "../ui/button";
import { formatNumber } from "../../lib/format";
import type { Auction } from "../../types/auctionType";
import type { SellerProduct } from "../../types/sellerProductType";
import { AuctionStatusBadge } from "./AuctionStatusBadge";
import { errorText } from "../../utils/sellerCenterFormat";

type Props = {
  auction: Auction | null;
  products: SellerProduct[];
  onClose: () => void;
  onEdit: (auction: Auction) => void;
  onCancel: (auction: Auction) => void;
};

const formatPrice = (value: number) => `${formatNumber(value)} VNĐ`;

const formatDate = (value: string) =>
  new Date(value).toLocaleString("vi-VN", {
    dateStyle: "full",
    timeStyle: "short",
  });

export function SellerAuctionDetailDrawer({
  auction,
  products,
  onClose,
  onEdit,
  onCancel,
}: Props) {
  const { success, error: showError } = useToast();
  const [inviteId, setInviteId] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  const [invited, setInvited] = useState<string[]>([]);
  const [bids, setBids] = useState<AuctionBid[]>([]);
  const [bidPage, setBidPage] = useState(1);
  const [bidLoading, setBidLoading] = useState(false);
  const [bidError, setBidError] = useState("");
  const [bidRefresh, setBidRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    if (!auction) return;
    setBidLoading(true);
    setBidError("");
    listAuctionBids(auction.id, bidPage, 20)
      .then((result) => {
        if (active) setBids(result.data);
      })
      .catch((error: Error) => {
        if (active) setBidError(errorText(error));
      })
      .finally(() => {
        if (active) setBidLoading(false);
      });
    return () => {
      active = false;
    };
  }, [auction?.id, bidPage, bidRefresh]);
  if (!auction) return null;
  const invite = async () => {
    const ids = [
      ...new Set(
        inviteId
          .split(/[\n,;]+/)
          .map((id) => id.trim())
          .filter(Boolean),
      ),
    ];
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!ids.length || !auction) return;
    if (ids.some((id) => !uuidPattern.test(id))) {
      showError(
        "Mã tài khoản người được mời không hợp lệ. Vui lòng kiểm tra lại.",
      );
      return;
    }
    setInviteBusy(true);
    try {
      await inviteAuctionUsers(auction.id, ids);
      setInvited((current) => [...new Set([...current, ...ids])]);
      setInviteId("");
      success("Đã gửi lời mời.");
    } catch (reason) {
      showError(errorText(reason));
    } finally {
      setInviteBusy(false);
    }
  };
  const removeInvite = async (id: string) => {
    if (!auction) return;
    setInviteBusy(true);
    try {
      await removeAuctionInvitation(auction.id, id);
      setInvited((current) => current.filter((item) => item !== id));
      success("Đã xóa lời mời.");
    } catch (reason) {
      showError(errorText(reason));
    } finally {
      setInviteBusy(false);
    }
  };
  const product = products.find((item) => item.id === auction.productId);
  const skuCode = product?.skus?.find(
    (sku) => sku.id === auction.skuId,
  )?.skuCode;
  const editable =
    (auction.status === "DRAFT" || auction.status === "SCHEDULED") &&
    new Date(auction.startAt) > new Date();
  const cancellable =
    ["DRAFT", "SCHEDULED"].includes(auction.status) &&
    new Date(auction.startAt) > new Date();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      role="dialog"
      aria-modal="true"
    >
      <button
        type="button"
        className="absolute inset-0 cursor-default"
        aria-label="Đóng chi tiết"
        onClick={onClose}
      />
      <aside className="relative z-10 max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-7">
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-5">
          <div>
            <h2 className="text-xl font-bold text-slate-900">
              Chi tiết phiên đấu giá
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 py-6">
          <AuctionStatusBadge status={auction.status} />
          <div className="space-y-5">
            <div className="flex items-start gap-4">
              <div className="size-20 shrink-0 overflow-hidden rounded-xl bg-slate-100">
                {product?.images?.[0]?.url ? (
                  <img
                    src={product.images[0].url}
                    alt={product.name}
                    className="size-full object-cover"
                  />
                ) : null}
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-slate-900">
                  {product?.name ?? auction.productId}
                </h3>
                <p className="mt-1 text-sm text-slate-500">
                  SKU: {skuCode ?? "Đang cập nhật"}
                </p>
                <span className="mt-2 inline-flex rounded-md bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-600">
                  {auction.status === "DRAFT" ? "Bản nháp" : auction.status}
                </span>
              </div>
            </div>
            <p className="text-sm text-slate-600">
              Hình thức:{" "}
              {auction.visibility === "RESTRICTED" ? "Riêng tư" : "Công khai"}
            </p>
            {auction.visibility === "RESTRICTED" && (
              <section className="space-y-3 rounded-xl border border-slate-200 p-4">
                <h3 className="font-semibold text-slate-900">
                  Quản lý lời mời
                </h3>
                <div className="flex gap-2">
                  <textarea
                    value={inviteId}
                    onChange={(event) => setInviteId(event.target.value)}
                    placeholder="Nhập mã tài khoản, mỗi dòng một người"
                    className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm"
                  />
                  <Button
                    onClick={() => void invite()}
                    disabled={inviteBusy || !inviteId.trim()}
                  >
                    {inviteBusy ? "Đang xử lý…" : "Mời"}
                  </Button>
                </div>
                {invited.length ? (
                  invited.map((id) => (
                    <div
                      key={id}
                      className="flex items-center justify-between text-sm"
                    >
                      <span>{id}</span>
                      <button
                        className="text-rose-600"
                        disabled={inviteBusy}
                        onClick={() => void removeInvite(id)}
                      >
                        Xóa lời mời
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="text-xs text-slate-500">
                    Thêm người được mời ở phía trên để hiển thị danh sách tại
                    đây.
                  </p>
                )}
              </section>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Giá hiện tại</p>
                <p className="mt-1 text-lg font-semibold text-slate-900">
                  {formatPrice(auction.currentHighestBid)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Lịch sử trả giá</p>
                <p className="mt-1 text-lg font-semibold text-slate-900">
                  {bidLoading ? "Đang tải…" : "Lịch sử trả giá"}
                </p>
              </div>
            </div>
            <section className="rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-slate-900">
                  Lịch sử trả giá
                </h3>
                <span className="text-xs text-slate-500">
                  Trang {bidPage} · Danh sách trả giá
                </span>
              </div>
              {bidLoading ? (
                <p className="py-3 text-sm text-slate-500">
                  Đang tải lịch sử trả giá…
                </p>
              ) : bidError ? (
                <div role="alert" className="py-3 text-sm text-rose-700">
                  <p>{bidError}</p>
                  <button
                    onClick={() => setBidRefresh((value) => value + 1)}
                    className="mt-2 underline"
                  >
                    Thử lại
                  </button>
                </div>
              ) : bids.length ? (
                <div className="mt-2 divide-y">
                  {bids.map((bid) => (
                    <div
                      key={bid.id}
                      className="flex justify-between gap-3 py-2 text-sm"
                    >
                      <span>
                        {bid.bidderAlias || `Người mua ${bid.bidderId}`}
                      </span>
                      <span className="text-right">
                        {formatPrice(bid.amount)}
                        <br />
                        <small className="text-slate-500">
                          {formatDate(bid.placedAt)}
                        </small>
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="py-3 text-sm text-slate-500">
                  {bidPage > 1
                    ? "Không còn lượt trả giá ở trang này."
                    : "Chưa có lượt trả giá."}
                </p>
              )}
              <div className="mt-3 flex justify-end gap-2">
                <button
                  disabled={bidPage <= 1 || bidLoading}
                  onClick={() => setBidPage((current) => current - 1)}
                  className="rounded border px-3 py-1 text-xs disabled:opacity-40"
                >
                  Trang trước
                </button>
                <button
                  disabled={bids.length < 20 || bidLoading}
                  onClick={() => setBidPage((current) => current + 1)}
                  className="rounded border px-3 py-1 text-xs disabled:opacity-40"
                >
                  Tải trang tiếp
                </button>
              </div>
            </section>
            {auction.winnerId && (
              <p className="text-sm text-slate-600">
                Người thắng: {auction.winnerId}
              </p>
            )}
            {auction.finalPrice !== null &&
              auction.finalPrice !== undefined && (
                <p className="text-sm text-slate-600">
                  Giá cuối: {formatPrice(auction.finalPrice)}
                </p>
              )}
            {auction.settledAt && (
              <p className="text-sm text-slate-600">
                Thanh toán lúc: {formatDate(auction.settledAt)}
              </p>
            )}
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <div className="flex justify-between border-b border-slate-200 px-4 py-3 text-sm">
                <span className="text-slate-500">Giá khởi điểm</span>
                <span className="font-semibold text-slate-900">
                  {formatPrice(auction.startingPrice)}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-200 px-4 py-3 text-sm">
                <span className="text-slate-500">Bước giá</span>
                <span className="font-semibold text-slate-900">
                  {formatPrice(auction.bidIncrement)}
                </span>
              </div>
              <div className="flex justify-between border-b border-slate-200 px-4 py-3 text-sm">
                <span className="text-slate-500">Thời gian bắt đầu</span>
                <span className="font-mono text-xs font-semibold text-slate-900">
                  {formatDate(auction.startAt)}
                </span>
              </div>
              <div className="flex justify-between px-4 py-3 text-sm">
                <span className="text-slate-500">Thời gian kết thúc</span>
                <span className="font-mono text-xs font-semibold text-slate-900">
                  {formatDate(auction.endAt)}
                </span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-5">
          {cancellable ? (
            <Button
              variant="outline"
              onClick={() => {
                onClose();
                onCancel(auction);
              }}
            >
              <XCircle /> Hủy phiên
            </Button>
          ) : null}
          {editable ? (
            <Button
              onClick={() => {
                onClose();
                onEdit(auction);
              }}
            >
              <Pencil /> Sửa phiên
            </Button>
          ) : null}
          <Button variant="outline" onClick={onClose}>
            Đóng
          </Button>
        </div>
      </aside>
    </div>
  );
}
