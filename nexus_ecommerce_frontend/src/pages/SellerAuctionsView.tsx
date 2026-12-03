import { useEffect, useMemo, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "../components/ui/dialog";
import {
  cancelAuction,
  createAuction,
  listSellerAuctions,
  updateAuction,
} from "../api/auctionApi";
import { SellerAuctionForm } from "../components/seller/SellerAuctionForm";
import { SellerAuctionTable } from "../components/seller/SellerAuctionTable";
import { SellerAuctionDetailDrawer } from "../components/seller/SellerAuctionDetailDrawer";
import { SellerAuctionFilters } from "../components/seller/SellerAuctionFilters";
import { SellerAuctionSummaryStrip } from "../components/seller/SellerAuctionSummaryStrip";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { useToast } from "../components/ToastProvider";
import { getSellerProduct, listSellerProducts } from "../api/sellerProductApi";
import type {
  Auction,
  AuctionSortOption,
  AuctionStatusFilter,
  CreateAuctionRequest,
  UpdateAuctionRequest,
} from "../types/auctionType";
import type { ApiError } from "../types/apiType";
import type { SellerProduct } from "../types/sellerProductType";
import { getFriendlyErrorMessage } from "../utils/apiErrorHelpers";

type Props = { sellerId: string };

type AuctionApiError = Error & {
  code?: string;
};

function getAuctionErrorMessage(error: unknown): string {
  const apiError = error as AuctionApiError | undefined;

  if (
    apiError?.code === "ACTIVE_AUCTION_EXISTS" ||
    apiError?.message === "An auction already exists for this SKU."
  ) {
    return "SKU này đã có phiên đấu giá đang chờ hoặc đang diễn ra.";
  }

  return "Không thể lưu phiên đấu giá. Vui lòng thử lại.";
}

export function SellerAuctionsView({ sellerId }: Props) {
  const { success, error: showError } = useToast();
  const [auctions, setAuctions] = useState<Auction[]>([]);
  const [products, setProducts] = useState<SellerProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Auction | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Auction | null>(null);
  const [detailTarget, setDetailTarget] = useState<Auction | null>(null);
  const [statusFilter, setStatusFilter] = useState<AuctionStatusFilter>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortOption, setSortOption] = useState<AuctionSortOption>("NEWEST");
  const [busy, setBusy] = useState(false);

  const load = () => {
    setLoading(true);
    Promise.all([
      listSellerAuctions(sellerId),
      listSellerProducts({ status: "ACTIVE", limit: 100 }),
    ])
      .then(([auctionResult, productResult]) => {
        setAuctions(auctionResult.data);
        setProducts(productResult.items);
        return Promise.all(
          productResult.items.map((product) =>
            getSellerProduct(product.id).catch(() => product),
          ),
        );
      })
      .then((detailedProducts) => setProducts(detailedProducts))
      .catch((reason: Error) => {
        showError(
          getFriendlyErrorMessage(
            reason,
            "Không thể tải danh sách phiên đấu giá. Vui lòng thử lại.",
          ),
        );
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [sellerId]);

  const filteredAuctions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return [...auctions]
      .filter((auction) =>
        statusFilter === "ALL" ? true : auction.status === statusFilter,
      )
      .filter((auction) =>
        query
          ? `${auction.id} ${auction.productId} ${auction.skuId ?? ""}`
              .toLowerCase()
              .includes(query)
          : true,
      )
      .sort((left, right) => {
        if (sortOption === "START_SOONEST") {
          return Date.parse(left.startAt) - Date.parse(right.startAt);
        }
        if (sortOption === "END_SOONEST") {
          return Date.parse(left.endAt) - Date.parse(right.endAt);
        }
        return Date.parse(right.startAt) - Date.parse(left.startAt);
      });
  }, [auctions, searchQuery, sortOption, statusFilter]);

  const closeForm = () => {
    setFormOpen(false);
    setEditing(null);
  };

  const formTitle = editing ? "Chỉnh sửa phiên đấu giá" : "Tạo phiên đấu giá";
  const formDescription = editing
    ? "Cập nhật thông tin phiên trước khi lưu thay đổi."
    : "Hoàn thiện thông tin phiên đấu giá trước khi tạo.";

  const submit = (payload: CreateAuctionRequest) => {
    setBusy(true);
    const request = editing
      ? updateAuction(editing.id, payload as UpdateAuctionRequest)
      : createAuction(payload);
    request
      .then(() => {
        success(
          editing ? "Đã cập nhật phiên đấu giá." : "Đã tạo phiên đấu giá.",
        );
        closeForm();
        load();
      })
      .catch((reason: unknown) => {
        showError(
          editing
            ? "Không thể cập nhật phiên đấu giá. Vui lòng thử lại."
            : getAuctionErrorMessage(reason),
        );
      })
      .finally(() => setBusy(false));
  };

  const cancel = () => {
    if (!cancelTarget) return;
    setBusy(true);
    cancelAuction(cancelTarget.id)
      .then(() => {
        success("Đã hủy phiên đấu giá.");
        setCancelTarget(null);
        load();
      })
      .catch((reason: unknown) => {
        const apiError = reason as ApiError;
        if (apiError.status === 409) {
          setCancelTarget(null);
          showError(
            "Trạng thái phiên đã thay đổi nên không thể hủy. Danh sách sẽ được cập nhật.",
          );
          load();
          return;
        }
        showError(
          getFriendlyErrorMessage(
            reason,
            "Không thể hủy phiên đấu giá. Vui lòng thử lại.",
          ),
        );
      })
      .finally(() => setBusy(false));
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-600">
            Seller Center / Đấu giá
          </p>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            Quản lý phiên đấu giá
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Tạo và theo dõi các phiên đấu giá cho sản phẩm của shop.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
          className="rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-700"
        >
          Tạo phiên đấu giá
        </button>
      </header>
      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          if (!open && !busy) closeForm();
        }}
      >
        <DialogContent
          showCloseButton={!busy}
          className="max-h-[calc(100vh-2rem)] max-w-2xl gap-0 overflow-hidden rounded-2xl border-slate-200 bg-white p-0 text-slate-900 opacity-100"
        >
          <DialogHeader className="border-b border-slate-200 bg-white px-6 py-5 pr-14 text-left text-slate-900">
            <DialogTitle className="text-xl font-bold text-slate-900">
              {formTitle}
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm text-slate-500">
              {formDescription}
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[calc(100vh-10rem)] overflow-y-auto bg-white p-6 text-slate-900">
            <SellerAuctionForm
              products={products}
              auction={editing}
              busy={busy}
              onCancel={closeForm}
              onSubmit={submit}
            />
          </div>
        </DialogContent>
      </Dialog>
      <SellerAuctionSummaryStrip
        auctions={auctions}
        activeFilter={statusFilter}
        onSelectFilter={setStatusFilter}
      />
      <SellerAuctionFilters
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
        sortOption={sortOption}
        onSortChange={setSortOption}
      />
      <SellerAuctionTable
        auctions={filteredAuctions}
        products={products}
        loading={loading}
        onRefresh={load}
        onViewDetail={setDetailTarget}
        onEdit={(auction) => {
          setEditing(auction);
          setFormOpen(true);
        }}
        onCancel={setCancelTarget}
      />
      <SellerAuctionDetailDrawer
        auction={detailTarget}
        products={products}
        onClose={() => setDetailTarget(null)}
        onEdit={(auction) => {
          setDetailTarget(null);
          setEditing(auction);
          setFormOpen(true);
        }}
        onCancel={(auction) => {
          setDetailTarget(null);
          setCancelTarget(auction);
        }}
      />
      <ConfirmDialog
        open={cancelTarget !== null}
        title="Hủy phiên đấu giá?"
        description="Phiên đã hủy sẽ không tiếp tục nhận lượt trả giá."
        confirmLabel="Hủy phiên"
        busy={busy}
        onConfirm={cancel}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
