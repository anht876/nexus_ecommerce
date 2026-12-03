import React, { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "../ui/button";
import { formatNumber } from "../../lib/format";

interface QuantityStepperProps {
  value: number;
  /** Số lượng tối đa được phép (tồn kho khả dụng). */
  max: number;
  disabled?: boolean;
  productName: string;
  /** Gọi khi người dùng chọn số lượng mới, đã được giới hạn trong [1, max]. */
  onChange: (quantity: number) => void;
  /** Gọi khi số người dùng nhập vượt quá tối đa và bị đưa về mức tối đa. */
  onClamped: (max: number) => void;
}

export const QuantityStepper: React.FC<QuantityStepperProps> = ({
  value,
  max,
  disabled = false,
  productName,
  onChange,
  onClamped,
}) => {
  const [text, setText] = useState(formatNumber(value));
  useEffect(() => setText(formatNumber(value)), [value]);

  const effectiveMax = Math.max(max, 0);
  const canDecrease = !disabled && value > 1;
  const canIncrease = !disabled && value < effectiveMax;

  const commit = () => {
    const parsed = Number.parseInt(text, 10);
    if (!Number.isFinite(parsed) || parsed < 1) {
      setText(formatNumber(value));
      return;
    }
    const next = Math.min(parsed, effectiveMax);
    setText(formatNumber(next));
    // Đổi số lượng trước, báo "đã đưa về mức tối đa" sau: nếu đảo ngược, thao tác đổi số lượng
    // sẽ xóa luôn thông báo vừa hiện.
    if (next !== value) onChange(next);
    if (parsed > effectiveMax) onClamped(effectiveMax);
  };

  return (
    <div
      className="inline-flex items-center gap-1"
      role="group"
      aria-label={`Số lượng ${productName}`}
    >
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-8"
        disabled={!canDecrease}
        aria-label={`Giảm số lượng ${productName}`}
        onClick={() => onChange(value - 1)}
      >
        <Minus />
      </Button>
      <input
        type="text"
        inputMode="numeric"
        value={text}
        disabled={disabled || effectiveMax === 0}
        aria-label={`Nhập số lượng ${productName}`}
        onChange={(event) =>
          setText(event.target.value.replace(/\D/g, "").slice(0, 4))
        }
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
        }}
        className="h-8 w-12 rounded-md border border-border bg-white text-center text-sm font-semibold text-heading outline-none focus:border-primary disabled:bg-surface disabled:text-subtle"
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-8"
        disabled={!canIncrease}
        aria-label={`Tăng số lượng ${productName}`}
        title={
          value >= effectiveMax && effectiveMax > 0
            ? "Đã đạt số lượng tối đa trong kho"
            : undefined
        }
        onClick={() => onChange(value + 1)}
      >
        <Plus />
      </Button>
    </div>
  );
};
