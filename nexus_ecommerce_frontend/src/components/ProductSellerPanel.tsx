import { ShieldCheck } from "lucide-react";
import { Button } from "./ui/button";

type ProductSellerPanelProps = {
  seller: string;
  sellerId: string;
  productId: string;
  onOpenChat: (sellerId: string, productId: string) => void;
  onOpenReputation: (sellerName: string) => void;
};

export function ProductSellerPanel({
  seller,
  sellerId,
  productId,
  onOpenChat,
  onOpenReputation,
}: ProductSellerPanelProps) {
  return (
    <section className="border-t border-border pt-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="grid h-14 w-14 place-items-center rounded-2xl bg-indigo-50 text-lg font-black text-primary">
            {seller.slice(0, 2).toUpperCase()}
          </div>
          <div>
            <p className="text-xs text-muted">Người bán</p>
            <h2 className="font-extrabold text-heading">{seller}</h2>
            <p className="mt-1 flex items-center gap-1 text-xs text-emerald-700">
              <ShieldCheck size={14} /> Thông tin lấy từ dữ liệu sản phẩm
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => onOpenChat(sellerId, productId)}>
            Nhắn cho người bán
          </Button>
          <Button variant="outline" onClick={() => onOpenReputation(seller)}>
            <ShieldCheck />
            Xem hồ sơ uy tín
          </Button>
        </div>
      </div>
      <p className="mt-4 text-xs leading-5 text-muted">
        Người bán và tồn kho được hiển thị khi dữ liệu tương ứng có sẵn.
      </p>
    </section>
  );
}
