import type { ApiError } from "../types/apiType";
import type { AuctionBid } from "../types/auctionType";

export const getBidErrorMessage = (error: unknown) => {
  const apiError = error as ApiError | undefined;

  if (
    apiError?.code === "ACTIVE_REPUTATION_PENALTY" ||
    apiError?.message === "An active reputation penalty restricts this action."
  ) {
    return "Tài khoản của bạn đang bị hạn chế do có hình phạt uy tín nên không thể trả giá.";
  }

  return "Không thể ghi nhận lượt trả giá. Vui lòng thử lại.";
};

export const formatBid = (
  bid: AuctionBid,
  currentUser?: { id: string; fullName?: string } | null,
) => ({
  name:
    currentUser?.id && bid.bidderId === currentUser.id
      ? currentUser.fullName || "Bạn"
      : bid.bidderAlias || "Người mua ẩn danh",
  amount: bid.amount,
  at: new Date(bid.placedAt).toLocaleString("vi-VN"),
});
