import React, { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { getAuction, listAuctionBids, placeBid } from "../api/auctionApi";
import { getProductById, type Product } from "../api/productApi";
import { AuctionTabs } from "../components/auction/AuctionTabs";
import { AuctionDepositDialog } from "../components/auction/AuctionDepositDialog";
import { useAuctionDeposit } from "../hooks/useAuctionDeposit";
import { AuctionLivePanel } from "../components/auction/AuctionLivePanel";
import { AuctionProductSummary } from "../components/auction/AuctionProductSummary";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { Button } from "../components/ui/button";
import { money } from "../data/demoMarketplace";
import type { Auction, AuctionBid } from "../types/auctionType";
import { formatBid, getBidErrorMessage } from "../utils/auctionBidFormat";
import type { AuctionTab } from "../types/commerceType";
import type { ToastVariant } from "../components/Toast";

export const AuctionDetailView: React.FC<{
  auctionId: string;
  isLoggedIn: boolean;
  onBack: () => void;
  onGoToLogin: () => void;
  onOpenReputation: (sellerName: string) => void;
  onShowToast: (message: string, variant?: ToastVariant) => void;
  currentUser?: { id: string; fullName?: string } | null;
}> = ({
  auctionId,
  isLoggedIn,
  onBack,
  onGoToLogin,
  onOpenReputation,
  onShowToast,
  currentUser,
}) => {
  const [auction, setAuction] = useState<Auction | null>(null);
  const [product, setProduct] = useState<Product>();
  const [bids, setBids] = useState<AuctionBid[]>([]);
  const [loading, setLoading] = useState(true);
  const [requestError, setRequestError] = useState("");
  const [secondsRefresh, setSecondsRefresh] = useState(0);
  const [bidAmount, setBidAmount] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [bidBusy, setBidBusy] = useState(false);
  const [bidError, setBidError] = useState("");
  const [depositOpen, setDepositOpen] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() =>
    crypto.randomUUID(),
  );
  const [now, setNow] = useState(() => Date.now());
  const [tab, setTab] = useState<AuctionTab>("appraisal");
  const deposit = useAuctionDeposit(
    auction?.id,
    auction?.startingPrice ?? 0,
    isLoggedIn,
  );

  useEffect(() => {
    setLoading(true);
    Promise.all([getAuction(auctionId), listAuctionBids(auctionId)])
      .then(([auctionResponse, bidsResponse]) => {
        setAuction(auctionResponse);
        setBids(bidsResponse.data);
        setBidAmount(
          String(
            auctionResponse.currentHighestBid + auctionResponse.bidIncrement,
          ),
        );
        setRequestError("");
        return getProductById(auctionResponse.productId)
          .then((productResponse) => {
            setProduct(productResponse);
          })
          .catch(() => {
            setProduct(undefined);
          });
      })
      .catch(() => setRequestError("Không thể tải thông tin phiên đấu giá."))
      .finally(() => setLoading(false));
  }, [auctionId]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSecondsRefresh((value) => value + 1);
      setNow(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (loading) {
    return (
      <main className="min-h-screen bg-page p-8 text-sm text-muted">
        Đang tải phiên đấu giá...
      </main>
    );
  }
  if (requestError || !auction) {
    return (
      <main className="min-h-screen bg-page p-8">
        <p className="text-sm text-rose-700">
          {requestError || "Không tìm thấy phiên đấu giá."}
        </p>
        <Button onClick={onBack} variant="outline" className="mt-4">
          Quay lại
        </Button>
      </main>
    );
  }

  const auctionVariant = product?.variants.find(
    (variant) => variant.id === auction.skuId,
  );
  const auctionSkuLabel =
    auctionVariant?.sku || auctionVariant?.label || "Không xác định";
  const currentBid = auction.currentHighestBid;
  const minimumBid = currentBid + auction.bidIncrement;
  const parsedBid = Number(bidAmount);
  const secondsLeft = Math.max(
    0,
    Math.floor((Date.parse(auction.endAt) - now) / 1000),
  );
  const canBid = auction.status === "ACTIVE" && secondsLeft > 0;
  const validBid = Number.isFinite(parsedBid) && parsedBid >= minimumBid;
  void secondsRefresh;

  const requestBid = () => {
    if (!isLoggedIn) {
      onShowToast("Bạn cần đăng nhập để trả giá.", "info");
      onGoToLogin();
      return;
    }
    if (!canBid) {
      onShowToast("Phiên đấu giá không còn nhận lượt trả giá.", "error");
      return;
    }
    if (!validBid) {
      onShowToast(`Giá trả phải tối thiểu ${money(minimumBid)}.`, "error");
      return;
    }
    setBidError("");
    setIdempotencyKey(crypto.randomUUID());
    setConfirmOpen(true);
  };

  const requestDeposit = () => {
    if (!isLoggedIn) {
      onShowToast("Bạn cần đăng nhập để đặt cọc.", "info");
      onGoToLogin();
      return;
    }
    setDepositOpen(true);
  };

  const handleDeposited = () => {
    setDepositOpen(false);
    onShowToast("Đã xác nhận đặt cọc tham gia phiên đấu giá.", "success");
  };

  const confirmBid = () => {
    const payload = { amount: String(parsedBid) };
    setBidBusy(true);
    placeBid(auction.id, payload, idempotencyKey)
      .then((bid) => {
        setAuction((current) =>
          current ? { ...current, currentHighestBid: parsedBid } : current,
        );
        if (bid) setBids((current) => [bid, ...current]);
        setBidAmount(String(parsedBid + auction.bidIncrement));
        setConfirmOpen(false);
        onShowToast("Đã ghi nhận lượt trả giá.", "success");
      })
      .catch((error: unknown) => {
        setBidError(getBidErrorMessage(error));
      })
      .finally(() => setBidBusy(false));
  };

  return (
    <main className="min-h-screen bg-page px-4 py-8 md:px-8">
      <div className="mx-auto max-w-7xl space-y-6">
        <Button
          onClick={onBack}
          variant="ghost"
          className="px-0 text-text-secondary hover:text-primary"
        >
          <ArrowLeft size={16} /> Quay lại sảnh đấu giá
        </Button>
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <AuctionProductSummary
            product={product}
            skuLabel={auctionSkuLabel}
            sellerId={auction.sellerId}
            onOpenReputation={() =>
              onOpenReputation(product?.seller || "Người bán")
            }
          />
          <AuctionLivePanel
            auction={auction}
            bidCount={bids.length}
            now={now}
            minimumBid={minimumBid}
            bidAmount={bidAmount}
            validBid={validBid}
            canBid={canBid}
            isLoggedIn={isLoggedIn}
            deposit={deposit}
            onRequireLogin={() => {
              onShowToast(
                "Bạn cần đăng nhập để tham gia phiên đấu giá.",
                "info",
              );
              onGoToLogin();
            }}
            onRequestDeposit={requestDeposit}
            onBidAmountChange={setBidAmount}
            onRequestBid={requestBid}
          />
        </div>
        <AuctionTabs
          tab={tab}
          setTab={setTab}
          auction={auction}
          bids={bids.map((bid) => formatBid(bid, currentUser))}
          money={money}
          onOpenReputation={onOpenReputation}
        />
        <AuctionDepositDialog
          open={depositOpen}
          state={deposit}
          onDeposited={handleDeposited}
          onCancel={() => setDepositOpen(false)}
        />
        <ConfirmDialog
          open={confirmOpen}
          title="Xác nhận trả giá?"
          description={`Bạn đang trả ${money(parsedBid)} cho phiên đấu giá này.`}
          confirmLabel="Xác nhận trả giá"
          busy={bidBusy}
          errorMessage={bidError}
          onConfirm={confirmBid}
          onCancel={() => setConfirmOpen(false)}
        />
      </div>
    </main>
  );
};
