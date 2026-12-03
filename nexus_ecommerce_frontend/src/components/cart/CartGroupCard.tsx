import React from "react";
import { Store, Warehouse } from "lucide-react";
import { CartCheckbox } from "./CartCheckbox";
import { CartLineRow } from "./CartLineRow";
import { isPurchasable } from "../../commerce/cartMath";
import { formatNumber } from "../../lib/format";
import type { CartGroup } from "../../types/commerceType";

interface CartGroupCardProps {
  group: CartGroup;
  selected: ReadonlySet<string>;
  pending: ReadonlySet<string>;
  notices: Readonly<Record<string, string>>;
  onToggleLine: (lineId: string, on: boolean) => void;
  onToggleGroup: (lineIds: string[], on: boolean) => void;
  onQuantityChange: (lineId: string, quantity: number) => void;
  onClamped: (lineId: string, max: number) => void;
  onRemove: (lineId: string) => void;
  onShowDetail: (lineId: string) => void;
}

export const CartGroupCard: React.FC<CartGroupCardProps> = ({
  group,
  selected,
  pending,
  notices,
  onToggleLine,
  onToggleGroup,
  onQuantityChange,
  onClamped,
  onRemove,
  onShowDetail,
}) => {
  const purchasableIds = group.lines
    .filter(isPurchasable)
    .map((line) => line.id);
  const selectedCount = purchasableIds.filter((id) => selected.has(id)).length;
  const allSelected =
    purchasableIds.length > 0 && selectedCount === purchasableIds.length;

  return (
    <section
      className="rounded-2xl border border-border bg-white shadow-xs"
      aria-label={`Sản phẩm của ${group.seller.name}`}
      data-testid="cart-group"
      data-group-key={group.key}
    >
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-3">
        <CartCheckbox
          checked={allSelected}
          indeterminate={selectedCount > 0 && !allSelected}
          disabled={purchasableIds.length === 0}
          label={`Chọn tất cả sản phẩm của ${group.seller.name}`}
          onChange={(on) => onToggleGroup(purchasableIds, on)}
        />
        <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-heading">
          <Store className="size-4 text-primary" aria-hidden="true" />
          {group.seller.name}
        </h2>
        <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-text-secondary">
          {formatNumber(group.lines.length)} sản phẩm
        </span>
        {group.warehouse && (
          <p className="flex items-center gap-1.5 text-xs text-text-secondary">
            <Warehouse className="size-4 text-muted" aria-hidden="true" />
            Kho xuất hàng:{" "}
            <span className="font-semibold">{group.warehouse.name}</span>
          </p>
        )}
        <p className="text-[11px] text-muted sm:ml-auto">
          Phí vận chuyển tính riêng cho mỗi gian hàng
        </p>
      </header>

      <ul className="divide-y divide-border px-4">
        {group.lines.map((line) => (
          <CartLineRow
            key={line.id}
            line={line}
            selected={selected.has(line.id)}
            pending={pending.has(line.id)}
            notice={notices[line.id]}
            onToggle={(on) => onToggleLine(line.id, on)}
            onQuantityChange={(quantity) => onQuantityChange(line.id, quantity)}
            onClamped={(max) => onClamped(line.id, max)}
            onRemove={() => onRemove(line.id)}
            onShowDetail={() => onShowDetail(line.id)}
          />
        ))}
      </ul>
    </section>
  );
};
