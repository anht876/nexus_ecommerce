/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Category } from "../types/categoryType";

/**
 * Mock data 16 danh mục phẳng cho sàn thương mại điện tử Nexus (MVP).
 * - Hoàn toàn không có quan hệ cha/con (`parentId: null`, `depth: 0`).
 * - Danh mục nhiều sản phẩm: Điện tử (1.285 SP), Thời trang (840 SP), Điện thoại (650 SP).
 * - Danh mục ít sản phẩm: Đồ thủ công mỹ nghệ (5 SP), Nhạc cụ (12 SP).
 * - Danh mục chưa có sản phẩm (`productCount = 0`): Phụ kiện cũ thanh lý, Trang sức thử nghiệm (cho phép xóa).
 * - Slug gần giống nhau: `dien-tu` vs `dien-thoai`, `thoi-trang` vs `thoi-trang-the-thao`.
 * - Đầy đủ các mốc ngày cập nhật khác nhau để test sắp xếp.
 */
export const INITIAL_MOCK_CATEGORIES: Category[] = [
  {
    id: "cat-01",
    name: "Điện tử",
    slug: "dien-tu",
    description:
      "Các thiết bị điện tử gia dụng, điện máy và linh kiện công nghệ cao.",
    parentId: null,
    depth: 0,
    sortOrder: 1,
    productCount: 1285,
    isDeleted: false,
    createdAt: "2026-01-05T08:00:00Z",
    updatedAt: "2026-03-01T10:15:00Z",
  },
  {
    id: "cat-02",
    name: "Điện thoại",
    slug: "dien-thoai",
    description:
      "Điện thoại thông minh, điện thoại bàn phím và phụ kiện sạc cáp chính hãng.",
    parentId: null,
    depth: 0,
    sortOrder: 2,
    productCount: 650,
    isDeleted: false,
    createdAt: "2026-01-06T09:30:00Z",
    updatedAt: "2026-03-04T14:20:00Z",
  },
  {
    id: "cat-03",
    name: "Máy tính xách tay",
    slug: "may-tinh-xach-tay",
    description:
      "Laptop văn phòng, đồ họa chuyên nghiệp và gaming hiệu năng cao.",
    parentId: null,
    depth: 0,
    sortOrder: 3,
    productCount: 340,
    isDeleted: false,
    createdAt: "2026-01-07T11:00:00Z",
    updatedAt: "2026-02-28T09:00:00Z",
  },
  {
    id: "cat-04",
    name: "Thời trang",
    slug: "thoi-trang",
    description:
      "Trang phục nam, nữ, đầm váy dạo phố và phụ kiện may mặc thời thượng.",
    parentId: null,
    depth: 0,
    sortOrder: 4,
    productCount: 840,
    isDeleted: false,
    createdAt: "2026-01-08T07:15:00Z",
    updatedAt: "2026-03-07T16:30:00Z",
  },
  {
    id: "cat-05",
    name: "Thời trang thể thao",
    slug: "thoi-trang-the-thao",
    description:
      "Đồ tập gym, áo bóng đá, giày chạy bộ và trang phục dã ngoại co giãn.",
    parentId: null,
    depth: 0,
    sortOrder: 5,
    productCount: 195,
    isDeleted: false,
    createdAt: "2026-01-09T10:00:00Z",
    updatedAt: "2026-02-25T11:45:00Z",
  },
  {
    id: "cat-06",
    name: "Nhà cửa & đời sống",
    slug: "nha-cua-doi-song",
    description:
      "Nội thất, đồ gia dụng nhà bếp, phòng ngủ và vật dụng trang trí không gian sống.",
    parentId: null,
    depth: 0,
    sortOrder: 6,
    productCount: 520,
    isDeleted: false,
    createdAt: "2026-01-10T08:20:00Z",
    updatedAt: "2026-03-06T15:10:00Z",
  },
  {
    id: "cat-07",
    name: "Thiết bị âm thanh",
    slug: "thiet-bi-am-thanh",
    description:
      "Tai nghe Bluetooth, loa di động, micro và thiết bị khuếch đại âm thanh.",
    parentId: null,
    depth: 0,
    sortOrder: 7,
    productCount: 168,
    isDeleted: false,
    createdAt: "2026-01-12T13:40:00Z",
    updatedAt: "2026-03-03T10:00:00Z",
  },
  {
    id: "cat-08",
    name: "Đồng hồ & Trang sức",
    slug: "dong-ho-trang-suc",
    description:
      "Đồng hồ đeo tay thời trang, trang sức bạc, vàng và phụ kiện đá quý.",
    parentId: null,
    depth: 0,
    sortOrder: 8,
    productCount: 88,
    isDeleted: false,
    createdAt: "2026-01-14T14:15:00Z",
    updatedAt: "2026-02-20T17:00:00Z",
  },
  {
    id: "cat-09",
    name: "Mỹ phẩm & Làm đẹp",
    slug: "my-pham-lam-dep",
    description:
      "Sản phẩm chăm sóc da mặt, son môi, đồ trang điểm và nước hoa chính hãng.",
    parentId: null,
    depth: 0,
    sortOrder: 9,
    productCount: 410,
    isDeleted: false,
    createdAt: "2026-01-15T09:00:00Z",
    updatedAt: "2026-03-05T12:00:00Z",
  },
  {
    id: "cat-10",
    name: "Sách & Văn phòng phẩm",
    slug: "sach-van-phong-pham",
    description:
      "Sách văn học, kỹ năng, sách thiếu nhi, sổ tay và dụng cụ học tập.",
    parentId: null,
    depth: 0,
    sortOrder: 10,
    productCount: 230,
    isDeleted: false,
    createdAt: "2026-01-16T15:30:00Z",
    updatedAt: "2026-02-18T08:30:00Z",
  },
  {
    id: "cat-11",
    name: "Đồ chơi & Mẹ bé",
    slug: "do-choi-me-be",
    description:
      "Đồ chơi trí tuệ, quần áo trẻ sơ sinh, xe đẩy và tã sữa cao cấp.",
    parentId: null,
    depth: 0,
    sortOrder: 11,
    productCount: 175,
    isDeleted: false,
    createdAt: "2026-01-18T10:45:00Z",
    updatedAt: "2026-02-22T14:20:00Z",
  },
  {
    id: "cat-12",
    name: "Nhạc cụ & Phụ kiện",
    slug: "nhac-cu-phu-kien",
    description:
      "Đàn guitar, đàn piano điện, ukulele và phụ kiện dây đàn cao cấp.",
    parentId: null,
    depth: 0,
    sortOrder: 12,
    productCount: 12, // Ít sản phẩm
    isDeleted: false,
    createdAt: "2026-01-20T11:00:00Z",
    updatedAt: "2026-01-28T16:00:00Z",
  },
  {
    id: "cat-13",
    name: "Đồ thủ công mỹ nghệ",
    slug: "do-thu-cong-my-nghe",
    description: "Sản phẩm mây tre đan, gốm sứ truyền thống và tranh thêu tay.",
    parentId: null,
    depth: 0,
    sortOrder: 13,
    productCount: 5, // Rất ít sản phẩm
    isDeleted: false,
    createdAt: "2026-01-22T08:00:00Z",
    updatedAt: "2026-01-30T10:30:00Z",
  },
  {
    id: "cat-14",
    name: "Phụ kiện cũ thanh lý",
    slug: "phu-kien-cu-thanh-ly",
    description:
      "Kho danh mục thanh lý hàng cũ thử nghiệm, hiện không còn kinh doanh sản phẩm nào.",
    parentId: null,
    depth: 0,
    sortOrder: 14,
    productCount: 0, // 0 sản phẩm => Cho phép xóa thành công!
    isDeleted: false,
    createdAt: "2026-01-15T09:00:00Z",
    updatedAt: "2026-01-15T09:00:00Z",
  },
  {
    id: "cat-15",
    name: "Trang sức thử nghiệm",
    slug: "trang-suc-thu-nghiem",
    description:
      "Danh mục khảo sát nhu cầu phụ kiện titan, chưa kích hoạt sản phẩm bán lẻ.",
    parentId: null,
    depth: 0,
    sortOrder: 15,
    productCount: 0, // 0 sản phẩm => Cho phép xóa thành công!
    isDeleted: false,
    createdAt: "2026-01-25T14:00:00Z",
    updatedAt: "2026-01-25T14:00:00Z",
  },
  {
    id: "cat-16",
    name: "Bách hóa online",
    slug: "bach-hoa-online",
    description:
      "Thực phẩm khô, bánh kẹo nhập khẩu, đồ uống và gia vị nấu nướng tiện lợi.",
    parentId: null,
    depth: 0,
    sortOrder: 16,
    productCount: 310,
    isDeleted: false,
    createdAt: "2026-01-28T09:20:00Z",
    updatedAt: "2026-03-02T13:10:00Z",
  },
];
