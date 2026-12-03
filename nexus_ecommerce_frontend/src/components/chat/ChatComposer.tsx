import { useRef } from "react";
import { Loader2, Paperclip, Send, Smile } from "lucide-react";
import { Button } from "../ui/button";

type ChatComposerProps = {
  draft: string;
  files: File[];
  isSending: boolean;
  uploadPercent: number | null;
  isEmojiOpen: boolean;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  onFilesChange: (files: File[]) => void;
  onToggleEmoji: () => void;
  onSelectEmoji: (emoji: string) => void;
};

export function ChatComposer({
  draft,
  files,
  isSending,
  uploadPercent,
  isEmojiOpen,
  onDraftChange,
  onSubmit,
  onFilesChange,
  onToggleEmoji,
  onSelectEmoji,
}: ChatComposerProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  return (
    <div className="border-t border-border bg-white p-3 sm:p-4">
      {files.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {files.map((file) => (
            <span
              key={`${file.name}-${file.size}`}
              className="rounded-full bg-primary-soft px-3 py-1 text-xs text-primary"
            >
              {file.name}
            </span>
          ))}
          <Button variant="ghost" size="sm" onClick={() => onFilesChange([])}>
            Bỏ chọn
          </Button>
        </div>
      )}
      {uploadPercent !== null && (
        <p className="mb-2 text-xs text-muted">Đang gửi tệp {uploadPercent}%</p>
      )}
      <div className="flex items-end gap-2">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="rounded-lg p-2 text-muted hover:bg-surface hover:text-primary"
          aria-label="Đính kèm tệp"
        >
          <Paperclip className="h-5 w-5" />
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.pdf,.docx,.xlsx,.pptx,.txt,.csv"
            className="hidden"
            onChange={(event) =>
              onFilesChange(Array.from(event.target.files || []).slice(0, 5))
            }
          />
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={onToggleEmoji}
            className="rounded-lg p-2 text-muted hover:bg-surface hover:text-primary"
            aria-label="Thêm biểu tượng"
            aria-expanded={isEmojiOpen}
          >
            <Smile className="h-5 w-5" />
          </button>
          {isEmojiOpen && (
            <div className="absolute bottom-12 left-0 z-10 flex gap-1 rounded-lg border border-border bg-white p-2 shadow-lg">
              {["😊", "👍", "❤️", "🎉", "📦", "✨"].map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => onSelectEmoji(emoji)}
                  className="rounded p-1 text-lg hover:bg-surface"
                  aria-label={`Thêm ${emoji}`}
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>
        <textarea
          value={draft}
          onChange={(event) => onDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              onSubmit();
            }
          }}
          rows={1}
          placeholder="Viết tin nhắn..."
          className="max-h-28 min-h-10 flex-1 resize-none rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-text outline-none focus:border-primary"
        />
        <Button
          size="icon"
          onClick={onSubmit}
          disabled={isSending || (!draft.trim() && !files.length)}
          aria-label="Gửi tin nhắn"
        >
          {isSending ? <Loader2 className="animate-spin" /> : <Send />}
        </Button>
      </div>
    </div>
  );
}
