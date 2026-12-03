import { useState } from "react";
import { Package } from "lucide-react";

interface OrderImageProps {
  src: string;
  alt: string;
  className?: string;
}

export function OrderImage({
  src,
  alt,
  className = "h-16 w-16",
}: OrderImageProps) {
  const [hasError, setHasError] = useState(false);

  if (hasError || !src) {
    return (
      <div
        className={`flex shrink-0 items-center justify-center rounded-lg border border-border bg-surface-subtle text-text-muted ${className}`}
        aria-label={alt}
      >
        <Package className="h-5 w-5" />
      </div>
    );
  }

  return (
    <div
      className={`shrink-0 overflow-hidden rounded-lg border border-border bg-surface-subtle ${className}`}
    >
      <img
        src={src}
        alt={alt}
        referrerPolicy="no-referrer"
        onError={() => setHasError(true)}
        className="h-full w-full object-cover"
        loading="lazy"
      />
    </div>
  );
}
