import type { ReactNode } from "react";
import { Dialog, DialogContent } from "../../ui/dialog";

type Props = {
  open: boolean;
  busy?: boolean;
  showCloseButton?: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
};

export function AdminUserDialog({
  open,
  busy = false,
  showCloseButton = true,
  onClose,
  children,
  className,
}: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => !nextOpen && !busy && onClose()}
    >
      <DialogContent
        className={`!bg-white !text-slate-900 ${className || ""}`}
        showCloseButton={showCloseButton && !busy}
        onInteractOutside={(event) => busy && event.preventDefault()}
        onEscapeKeyDown={(event) => busy && event.preventDefault()}
      >
        {children}
      </DialogContent>
    </Dialog>
  );
}
