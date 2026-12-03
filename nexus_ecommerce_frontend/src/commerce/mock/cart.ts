import type { Cart, CartLine } from "../../types/commerceType";

type MockLine = Omit<CartLine, "livePrice" | "sellable" | "unavailableReason"> &
  Partial<Pick<CartLine, "livePrice" | "sellable" | "unavailableReason">>;

/** Mặc định: còn bán, giá không đổi so với lúc thêm vào giỏ. */
function line(input: MockLine): CartLine {
  return {
    livePrice: input.unitPrice,
    sellable: true,
    unavailableReason: null,
    ...input,
  };
}

// Giỏ hàng mẫu, đủ các trường hợp để thử giao diện:
//  - nhiều gian hàng khác nhau, mỗi gian hàng là một nhóm riêng
//  - sản phẩm không giảm giá, sản phẩm còn rất ít hàng
//  - số lượng trong giỏ vượt tồn kho, và sản phẩm đã hết hàng
//  - sản phẩm chưa có số liệu tồn kho (availableStock = null)
//  - giá đã giảm và giá đã tăng so với lúc thêm vào giỏ
//  - sản phẩm đã ngừng bán và phiên bản không còn được bán
export function buildMockCart(): Cart {
  return {
    id: "mock-cart",
    lines: [
      line({
        id: "line-1",
        skuId: "sku-binh-gom-cat",
        productName: "Bình gốm thủ công Bát Tràng",
        variantLabel: "Men rạn, cao 24cm",
        imageUrl:
          "https://images.unsplash.com/photo-1578749556568-bc2c40e68b61?auto=format&fit=crop&w=400&q=80",
        unitPrice: 420_000,
        originalPrice: 520_000,
        quantity: 2,
        availableStock: 12,
        seller: { id: "seller-gom", name: "Gốm An" },
        warehouse: { id: "wh-hn", name: "Kho Hà Nội" },
      }),
      line({
        id: "line-2",
        skuId: "sku-am-tra-set",
        productName: "Bộ ấm trà men ngọc",
        variantLabel: "6 chén",
        imageUrl:
          "https://images.unsplash.com/photo-1572119865084-43c285814d63?auto=format&fit=crop&w=400&q=80",
        unitPrice: 890_000,
        originalPrice: 890_000,
        quantity: 1,
        availableStock: 4,
        seller: { id: "seller-gom", name: "Gốm An" },
        warehouse: { id: "wh-hn", name: "Kho Hà Nội" },
      }),
      // Giá đã giảm kể từ khi thêm vào giỏ.
      line({
        id: "line-3",
        skuId: "sku-khay-go",
        productName: "Khay gỗ óc chó khắc tay",
        variantLabel: "40 × 25cm",
        imageUrl:
          "https://images.unsplash.com/photo-1600121848594-d8644e57abab?auto=format&fit=crop&w=400&q=80",
        unitPrice: 650_000,
        originalPrice: 650_000,
        livePrice: 520_000,
        quantity: 1,
        availableStock: 9,
        seller: { id: "seller-moc", name: "Mộc Daily" },
        warehouse: { id: "wh-dn", name: "Kho Đà Nẵng" },
      }),
      // Giá đã tăng kể từ khi thêm vào giỏ.
      line({
        id: "line-4",
        skuId: "sku-den-tre",
        productName: "Đèn ngủ nan tre",
        variantLabel: "Ánh vàng ấm",
        unitPrice: 320_000,
        originalPrice: 320_000,
        livePrice: 385_000,
        quantity: 2,
        availableStock: 3,
        seller: { id: "seller-moc", name: "Mộc Daily" },
        warehouse: { id: "wh-dn", name: "Kho Đà Nẵng" },
      }),
      // Số lượng trong giỏ vượt tồn kho.
      line({
        id: "line-5",
        skuId: "sku-gio-coi",
        productName: "Giỏ cói đan tay",
        variantLabel: "Size L",
        imageUrl:
          "https://images.unsplash.com/photo-1595341888016-a392ef81b7de?auto=format&fit=crop&w=400&q=80",
        unitPrice: 250_000,
        originalPrice: 300_000,
        quantity: 5,
        availableStock: 2,
        seller: { id: "seller-coi", name: "Cói Việt" },
        warehouse: { id: "wh-hcm", name: "Kho TP.HCM" },
      }),
      // Hết hàng.
      line({
        id: "line-6",
        skuId: "sku-den-dau",
        productName: "Đèn dầu cổ phong cách châu Âu",
        imageUrl:
          "https://images.unsplash.com/photo-1507473885765-e6ed057f782c?auto=format&fit=crop&w=400&q=80",
        unitPrice: 890_000,
        originalPrice: 890_000,
        quantity: 1,
        availableStock: 0,
        seller: { id: "seller-coi", name: "Cói Việt" },
        warehouse: { id: "wh-hcm", name: "Kho TP.HCM" },
      }),
      // Chưa có số liệu tồn kho.
      line({
        id: "line-7",
        skuId: "sku-khan-lanh",
        productName: "Khăn lanh dệt tay",
        variantLabel: "Xám tro",
        imageUrl:
          "https://images.unsplash.com/photo-1521572163474-6864f9cf17ab?auto=format&fit=crop&w=400&q=80",
        unitPrice: 240_000,
        originalPrice: 240_000,
        quantity: 2,
        availableStock: null,
        seller: { id: "seller-lanh", name: "Lanh Mộc" },
        warehouse: { id: "wh-hue", name: "Kho Huế" },
      }),
      // Người bán đã ngừng bán sản phẩm.
      line({
        id: "line-8",
        skuId: "sku-tranh-son",
        productName: "Tranh sơn mài phong cảnh",
        variantLabel: "60 × 40cm",
        imageUrl:
          "https://images.unsplash.com/photo-1549490349-8643362247b5?auto=format&fit=crop&w=400&q=80",
        unitPrice: 2_400_000,
        originalPrice: 2_400_000,
        livePrice: null,
        quantity: 1,
        availableStock: null,
        sellable: false,
        unavailableReason: "PRODUCT_NOT_ACTIVE",
        seller: { id: "seller-lanh", name: "Lanh Mộc" },
        warehouse: { id: "wh-hue", name: "Kho Huế" },
      }),
      // Phiên bản này không còn được bán.
      line({
        id: "line-9",
        skuId: "sku-non-la",
        productName: "Nón lá quai lụa",
        variantLabel: "Quai đỏ",
        imageUrl:
          "https://images.unsplash.com/photo-1523779917675-b6ed3a42a561?auto=format&fit=crop&w=400&q=80",
        unitPrice: 180_000,
        originalPrice: 180_000,
        livePrice: null,
        quantity: 1,
        availableStock: null,
        sellable: false,
        unavailableReason: "SKU_INACTIVE",
        seller: { id: "seller-lanh", name: "Lanh Mộc" },
        warehouse: { id: "wh-hue", name: "Kho Huế" },
      }),
    ],
  };
}
