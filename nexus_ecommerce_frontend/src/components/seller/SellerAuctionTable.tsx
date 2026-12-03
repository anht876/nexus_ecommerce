import { Eye, Pencil, RefreshCw, XCircle } from "lucide-react";
import { Button } from "../ui/button";
import type { Auction } from "../../types/auctionType";
import type { SellerProduct } from "../../types/sellerProductType";
import { AuctionStatusBadge } from "./AuctionStatusBadge";
import { formatNumber } from "../../lib/format";

const formatDate = (value: string) =>
  new Date(value).toLocaleString("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  });

const formatPrice = (value: number) => `${formatNumber(value)} VNĐ`;

type Props = {
  auctions: Auction[];
  products: SellerProduct[];
  loading: boolean;
  onRefresh: () => void;
  onViewDetail: (auction: Auction) => void;
  onEdit: (auction: Auction) => void;
  onCancel: (auction: Auction) => void;
};

export function SellerAuctionTable({
  auctions,
  products,
  loading,
  onRefresh,
  onViewDetail,
  onEdit,
  onCancel,
}: Props) {
  const productName = (auction: Auction) =>
    products.find((product) => product.id === auction.productId)?.name ??
    auction.productId;

  const skuCode = (auction: Auction) =>
    products
      .find((product) => product.id === auction.productId)
      ?.skus?.find((sku) => sku.id === auction.skuId)?.skuCode ??
    "Đang cập nhật";

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="font-bold text-slate-900">Phiên đấu giá của shop</h2>
          <p className="mt-1 text-xs text-slate-500">
            Theo dõi lịch và trạng thái các phiên đã tạo.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCw className={loading ? "animate-spin" : undefined} />
          Làm mới
        </Button>
      </div>

      {loading ? (
        <div className="space-y-3 p-5" aria-busy="true">
          {[1, 2, 3, 4].map((item) => (
            <div
              key={item}
              className="h-12 animate-pulse rounded-lg bg-slate-100"
            />
          ))}
        </div>
      ) : auctions.length === 0 ? (
        <div className="px-5 py-12 text-center text-sm text-slate-500">
          Chưa có phiên đấu giá nào.
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500">
                <tr>
                  <th className="px-4 py-3">Sản phẩm</th>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Thời gian</th>
                  <th className="px-4 py-3 text-right">Giá khởi điểm</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {auctions.map((auction) => {
                  const editable =
                    (auction.status === "DRAFT" ||
                      auction.status === "SCHEDULED") &&
                    new Date(auction.startAt) > new Date();
                  const cancellable = ["DRAFT", "SCHEDULED"].includes(
                    auction.status,
                  );

                  return (
                    <tr
                      key={auction.id}
                      className="align-top hover:bg-slate-50/70"
                    >
                      <td className="px-4 py-4">
                        <p className="max-w-[230px] truncate font-medium text-slate-900">
                          {productName(auction)}
                        </p>
                      </td>
                      <td className="px-4 py-4 text-xs text-slate-600">
                        {skuCode(auction)}
                      </td>
                      <td className="px-4 py-4">
                        <AuctionStatusBadge status={auction.status} />
                      </td>
                      <td className="px-4 py-4 text-xs text-slate-600">
                        <p>Bắt đầu: {formatDate(auction.startAt)}</p>
                        <p className="mt-1">
                          Kết thúc: {formatDate(auction.endAt)}
                        </p>
                      </td>
                      <td className="px-4 py-4 text-right text-xs font-semibold text-slate-900">
                        {formatPrice(auction.startingPrice)}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onViewDetail(auction)}
                          >
                            <Eye /> Xem
                          </Button>
                          {editable ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onEdit(auction)}
                            >
                              <Pencil /> Sửa
                            </Button>
                          ) : null}
                          {cancellable ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onCancel(auction)}
                            >
                              <XCircle /> Hủy
                            </Button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="divide-y divide-slate-200 md:hidden">
            {auctions.map((auction) => {
              const editable =
                (auction.status === "DRAFT" ||
                  auction.status === "SCHEDULED") &&
                new Date(auction.startAt) > new Date();
              const cancellable = ["DRAFT", "SCHEDULED"].includes(
                auction.status,
              );

              return (
                <article key={auction.id} className="space-y-3 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">
                        {productName(auction)}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        SKU: {skuCode(auction)}
                      </p>
                    </div>
                    <AuctionStatusBadge status={auction.status} />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                    <p className="rounded-lg bg-slate-50 p-2">
                      Bắt đầu
                      <br />
                      {formatDate(auction.startAt)}
                    </p>
                    <p className="rounded-lg bg-slate-50 p-2">
                      Kết thúc
                      <br />
                      {formatDate(auction.endAt)}
                    </p>
                    <p className="rounded-lg bg-slate-50 p-2">
                      Giá khởi điểm
                      <br />
                      {formatPrice(auction.startingPrice)}
                    </p>
                    <p className="rounded-lg bg-slate-50 p-2">
                      Bước giá
                      <br />
                      {formatPrice(auction.bidIncrement)}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => onViewDetail(auction)}
                    >
                      <Eye /> Xem
                    </Button>
                    {editable ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onEdit(auction)}
                      >
                        <Pencil /> Sửa
                      </Button>
                    ) : null}
                    {cancellable ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => onCancel(auction)}
                      >
                        <XCircle /> Hủy
                      </Button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
