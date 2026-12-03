import React from "react";
import { ShoppingBag } from "lucide-react";
import { Button } from "../ui/button";

export const CartLoadingSkeleton: React.FC = () => (
  <div
    className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]"
    aria-busy="true"
    aria-label="Đang tải giỏ hàng"
  >
    <div className="space-y-4">
      {[0, 1].map((key) => (
        <div
          key={key}
          className="h-48 animate-pulse rounded-2xl border border-border bg-surface"
        />
      ))}
    </div>
    <div className="h-64 animate-pulse rounded-2xl border border-border bg-surface" />
  </div>
);

export const CartEmptyState: React.FC<{ onGoToHome: () => void }> = ({
  onGoToHome,
}) => (
  <div
    className="rounded-2xl border border-border bg-white p-10 text-center space-y-4"
    data-testid="cart-empty"
  >
    <ShoppingBag className="mx-auto size-10 text-subtle" aria-hidden="true" />
    <div className="space-y-1">
      <p className="text-base font-extrabold text-heading">
        Giỏ hàng của bạn đang trống
      </p>
      <p className="text-sm text-text-secondary">
        Hãy khám phá sản phẩm và thêm vào giỏ để bắt đầu mua sắm.
      </p>
    </div>
    <Button type="button" onClick={onGoToHome}>
      Tiếp tục mua sắm
    </Button>
  </div>
);

export const CartErrorState: React.FC<{
  message: string;
  onRetry: () => void;
}> = ({ message, onRetry }) => (
  <div
    className="rounded-2xl border border-border bg-white p-8 text-center space-y-3"
    role="alert"
  >
    <p className="text-sm text-text-secondary">{message}</p>
    <Button type="button" variant="outline" onClick={onRetry}>
      Thử lại
    </Button>
  </div>
);
