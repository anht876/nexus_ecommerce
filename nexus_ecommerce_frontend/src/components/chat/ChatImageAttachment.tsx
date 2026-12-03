import { useEffect, useState } from "react";
import { Download, ImagePlus, Loader2 } from "lucide-react";
import { getChatAttachmentBlob } from "../../api/chatApi";

interface ChatImageAttachmentProps {
  conversationId: string;
  messageId: string;
  attachmentId: string;
  fileName: string;
}

export function ChatImageAttachment({
  conversationId,
  messageId,
  attachmentId,
  fileName,
}: ChatImageAttachmentProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    getChatAttachmentBlob(conversationId, messageId, attachmentId)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setImageUrl(objectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      });

    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachmentId, conversationId, messageId]);

  if (failed) {
    return (
      <span className="flex items-center gap-2 text-xs opacity-80">
        <ImagePlus className="h-4 w-4" aria-hidden="true" />
        Không thể hiển thị ảnh
      </span>
    );
  }

  if (!imageUrl) {
    return (
      <span className="flex items-center gap-2 text-xs opacity-80">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        Đang tải ảnh...
      </span>
    );
  }

  return (
    <a
      href={imageUrl}
      download={fileName}
      className="group relative block overflow-hidden rounded-lg"
      aria-label={`Tải ảnh ${fileName}`}
    >
      <img
        src={imageUrl}
        alt={fileName}
        className="max-h-72 max-w-full rounded-lg object-contain"
        loading="lazy"
      />
      <span className="absolute bottom-2 right-2 rounded-full bg-black/60 p-1.5 text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
        <Download className="h-4 w-4" aria-hidden="true" />
      </span>
    </a>
  );
}
