import { useEffect, useState } from "react";
import { AlertTriangle, ShieldCheck, SlidersHorizontal } from "lucide-react";
import {
  applyUserPenalty,
  adjustUserReputation,
} from "../../../api/supportApi";
import type { ApplyPenaltyInput } from "../../../types/adminReputationType";
import type { AdminUser } from "../../../types/adminType";
import { Button } from "../../ui/button";
import { Input } from "../../ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../ui/dialog";

export type ReputationAction = "penalty" | "adjustment";

type Props = {
  user: AdminUser | null;
  action: ReputationAction | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onUpdated: () => void;
};

const defaultPenalty: ApplyPenaltyInput = {
  penaltyType: "ADMIN_REVIEW",
  reason: "",
  scoreDelta: -5,
  restrictedActions: [],
};

export function AdminReputationActionDialog({
  user,
  action,
  onClose,
  onSuccess,
  onError,
  onUpdated,
}: Props) {
  const [penalty, setPenalty] = useState(defaultPenalty);
  const [delta, setDelta] = useState("5");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!action) return;
    setPenalty(defaultPenalty);
    setDelta("5");
    setReason("");
  }, [action]);

  if (!user || !action) return null;

  const isPenalty = action === "penalty";
  const title = isPenalty ? "Áp dụng xử lý uy tín" : "Điều chỉnh điểm uy tín";
  const description = isPenalty
    ? `Áp dụng hình thức xử lý cho ${user.fullName || user.email}.`
    : `Ghi nhận điều chỉnh điểm cho ${user.fullName || user.email}.`;

  const submit = () => {
    if (!reason.trim() || reason.trim().length < 5) {
      onError("Lý do cần có ít nhất 5 ký tự.");
      return;
    }

    setBusy(true);
    const request = isPenalty
      ? applyUserPenalty(user.id, {
          ...penalty,
          reason: reason.trim(),
        })
      : adjustUserReputation(user.id, {
          delta: Number(delta),
          reason: reason.trim(),
        });

    request
      .then(() => {
        onSuccess(
          isPenalty ? "Đã áp dụng xử lý uy tín." : "Đã điều chỉnh điểm uy tín.",
        );
        onUpdated();
        onClose();
      })
      .catch((error: { status?: number }) => {
        if (error.status === 401 || error.status === 403) {
          onError("Bạn không được cấp quyền thực hiện thao tác này.");
        } else {
          onError("Không thể cập nhật uy tín. Vui lòng thử lại.");
        }
      })
      .finally(() => setBusy(false));
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="!bg-white !text-slate-900">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isPenalty ? <AlertTriangle /> : <SlidersHorizontal />}
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {isPenalty && (
            <label className="block space-y-1.5 text-sm font-medium">
              Loại xử lý <span className="text-rose-600">*</span>
              <Input
                value={penalty.penaltyType}
                onChange={(event) =>
                  setPenalty((current) => ({
                    ...current,
                    penaltyType: event.target.value,
                  }))
                }
                placeholder="ADMIN_REVIEW"
              />
            </label>
          )}

          <label className="block space-y-1.5 text-sm font-medium">
            {isPenalty ? "Điểm trừ" : "Mức điều chỉnh"}{" "}
            <span className="text-rose-600">*</span>
            <Input
              type="number"
              min={-100}
              max={100}
              value={isPenalty ? penalty.scoreDelta : delta}
              onChange={(event) => {
                if (isPenalty) {
                  setPenalty((current) => ({
                    ...current,
                    scoreDelta: Number(event.target.value),
                  }));
                } else {
                  setDelta(event.target.value);
                }
              }}
            />
          </label>

          <label className="block space-y-1.5 text-sm font-medium">
            Lý do <span className="text-rose-600">*</span>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={4}
              maxLength={2000}
              className="w-full rounded-md border border-border bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30"
              placeholder="Nhập lý do xử lý..."
            />
          </label>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Hủy
          </Button>
          <Button onClick={submit} disabled={busy}>
            <ShieldCheck />
            {busy ? "Đang lưu..." : "Xác nhận"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
