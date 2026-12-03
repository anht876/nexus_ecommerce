const IMAGE_BASE = "https://images.unsplash.com/";
const IMAGE_PARAMS = "?auto=format&fit=crop&w=900&q=85";

const PRODUCT_IMAGES = {
  audio: `${IMAGE_BASE}photo-1505740420928-5e560c06d30e${IMAGE_PARAMS}`,
  phone: `${IMAGE_BASE}photo-1511707171634-5f897ff02aa9${IMAGE_PARAMS}`,
  laptop: `${IMAGE_BASE}photo-1496181133206-80ce9b88a853${IMAGE_PARAMS}`,
  camera: `${IMAGE_BASE}photo-1516035069371-29a1b244cc32${IMAGE_PARAMS}`,
  watch: `${IMAGE_BASE}photo-1524805444758-089113d48a6d${IMAGE_PARAMS}`,
  ceramics: `${IMAGE_BASE}photo-1574944985070-8f3ebc6b79d2${IMAGE_PARAMS}`,
  clothing: `${IMAGE_BASE}photo-1521572163474-6864f9cf17ab${IMAGE_PARAMS}`,
  shoes: `${IMAGE_BASE}photo-1542291026-7eec264c27ff${IMAGE_PARAMS}`,
  bag: `${IMAGE_BASE}photo-1553062407-98eeb64c6a62${IMAGE_PARAMS}`,
  lamp: `${IMAGE_BASE}photo-1507473885765-e6ed057f782c${IMAGE_PARAMS}`,
  default: `${IMAGE_BASE}photo-1441986300917-64674bd600d8${IMAGE_PARAMS}`,
} as const;

const IMAGE_MATCHERS: Array<[string[], keyof typeof PRODUCT_IMAGES]> = [
  [["tai nghe", "headphone", "audio", "loa"], "audio"],
  [["điện thoại", "smartphone", "iphone", "samsung", "phone"], "phone"],
  [["laptop", "máy tính", "macbook", "notebook"], "laptop"],
  [["máy ảnh", "camera", "sony alpha", "nikon", "canon"], "camera"],
  [["đồng hồ", "watch"], "watch"],
  [["gốm", "ấm trà", "bình", "ceramic"], "ceramics"],
  [["áo", "quần", "khăn", "thời trang", "clothing"], "clothing"],
  [["giày", "sneaker", "shoes"], "shoes"],
  [["túi", "balo", "bag"], "bag"],
  [["đèn", "lamp"], "lamp"],
];

function searchText(...values: Array<string | null | undefined>): string {
  return values.filter(Boolean).join(" ").toLocaleLowerCase("vi");
}

export function productImageFallback(
  ...values: Array<string | null | undefined>
): string {
  const text = searchText(...values);
  const match = IMAGE_MATCHERS.find(([words]) =>
    words.some((word) => text.includes(word)),
  );
  return PRODUCT_IMAGES[match?.[1] ?? "default"];
}

export function ensureProductImages(
  images: string[],
  ...values: Array<string | null | undefined>
): string[] {
  return images.length > 0 ? images : [productImageFallback(...values)];
}
