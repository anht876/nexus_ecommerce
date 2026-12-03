import { Check, Copy } from "lucide-react";
import { AdminUserFieldError } from "./AdminUserFieldError";

type Props = {
  value: string;
  copied: boolean;
  error?: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  onGenerate: () => void;
  onCopy: () => void;
};

export function CreateUserPasswordField({
  value,
  copied,
  error,
  onChange,
  onBlur,
  onGenerate,
  onCopy,
}: Props) {
  return (
    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
      <div className="flex items-center justify-between">
        <label className="font-bold text-slate-800">Mật khẩu khởi tạo:</label>
        <button
          type="button"
          onClick={onGenerate}
          className="text-[11px] font-bold text-indigo-600 hover:underline"
        >
          Tạo mật khẩu ngẫu nhiên
        </button>
      </div>
      <div className="relative">
        <input
          type="text"
          name="password"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? "create-password-error" : undefined}
          className={`w-full rounded-lg border p-2.5 pr-20 font-mono text-slate-900 focus:ring-2 ${error ? "border-danger focus:ring-danger/30" : "border-slate-300"}`}
          onBlur={onBlur}
        />
        <button
          type="button"
          onClick={onCopy}
          className="absolute right-2 top-2 px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold flex items-center gap-1"
        >
          {copied ? (
            <Check className="w-3 h-3 text-emerald-600" />
          ) : (
            <Copy className="w-3 h-3" />
          )}
          <span>{copied ? "Đã chép" : "Sao chép"}</span>
        </button>
      </div>
      <AdminUserFieldError id="create-password-error" message={error} />
    </div>
  );
}
