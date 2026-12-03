import React, { useEffect, useRef } from "react";
import { cn } from "../../lib/utils";

interface CartCheckboxProps {
  checked: boolean;
  /** Trạng thái chọn một phần (dùng cho "Chọn tất cả" và ô chọn theo nhóm). */
  indeterminate?: boolean;
  disabled?: boolean;
  label: string;
  onChange: (checked: boolean) => void;
  className?: string;
}

export const CartCheckbox: React.FC<CartCheckboxProps> = ({
  checked,
  indeterminate = false,
  disabled = false,
  label,
  onChange,
  className,
}) => {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked;
  }, [indeterminate, checked]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      aria-label={label}
      aria-checked={indeterminate && !checked ? "mixed" : checked}
      onChange={(event) => onChange(event.target.checked)}
      className={cn(
        "size-4 shrink-0 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-40",
        className,
      )}
    />
  );
};
