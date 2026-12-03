/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Chuyển đổi chuỗi tiếng Việt có dấu thành slug URL thân thiện
 * Ví dụ: "Điện thoại thông minh" => "dien-thoai-thong-minh"
 */
export function slugifyVietnamese(text: string): string {
  if (!text) return "";

  let slug = text.toLowerCase().trim();

  // Đổi ký tự có dấu thành không dấu
  slug = slug
    .replace(/[áàảãạâấầẩẫậăắằẳẵặ]/g, "a")
    .replace(/[éèẻẽẹêếềểễệ]/g, "e")
    .replace(/[íìỉĩị]/g, "i")
    .replace(/[óòỏõọôốồổỗộơớờởỡợ]/g, "o")
    .replace(/[úùủũụưứừửữự]/g, "u")
    .replace(/[ýỳỷỹỵ]/g, "y")
    .replace(/đ/g, "d");

  // Xóa các ký tự đặc biệt, chỉ giữ chữ thường, số, khoảng trắng và gạch ngang
  slug = slug.replace(/[^a-z0-9\s-]/g, "");

  // Đổi khoảng trắng thành gạch ngang
  slug = slug.replace(/[\s_]+/g, "-");

  // Thu gọn nhiều dấu gạch ngang liên tiếp
  slug = slug.replace(/-+/g, "-");

  // Cắt gạch ngang ở đầu và cuối
  slug = slug.replace(/^-+|-+$/g, "");

  return slug;
}

/**
 * Kiểm tra slug có hợp lệ theo chuẩn regex không (chỉ chữ thường, số và gạch ngang)
 */
export function isValidSlug(slug: string): boolean {
  if (!slug) return false;
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug);
}

/**
 * Format ngày hiển thị chuẩn Việt Nam (vd: 01/03/2026)
 */
export function formatVietnameseDateTime(dateStr: string): string {
  try {
    const date = new Date(dateStr);
    return new Intl.DateTimeFormat("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    }).format(date);
  } catch {
    return dateStr;
  }
}
