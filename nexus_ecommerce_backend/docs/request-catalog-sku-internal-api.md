# Yêu cầu triển khai Endpoint: GET /internal/skus/:skuId (Catalog Service)

> **Người gửi:** Commerce Service Team  
> **Người nhận:** Catalog Service Team  
> **Mục đích:** Đồng bộ dữ liệu SKU để phục vụ tính năng Giỏ hàng (Cart) và Thanh toán (Checkout).

---

## 1. Lý do cần endpoint này

Hiện tại, khi người dùng thực hiện:
- Thêm sản phẩm vào giỏ (`POST /api/v1/carts/items`)
- Cập nhật số lượng giỏ hàng (`PATCH /api/v1/carts/items/:itemId`)
- Báo giá thanh toán (Checkout Quote)

Commerce Service bắt buộc phải gọi sang Catalog Service để **xác thực SKU còn tồn tại, đang hoạt động (`ACTIVE`), lấy giá niêm yết và số lượng hàng tồn khả dụng**.

Do phía Catalog Service chưa có endpoint `GET /internal/skus/:skuId`, Commerce Service nhận về `404 Not Found` khiến toàn bộ luồng thêm giỏ hàng / checkout bị gián đoạn.

---

## 2. Đặc tả kỹ thuật (Contract Specification)

### 2.1 Đường dẫn & Method
- **Method:** `GET`
- **Path:** `/internal/skus/:skuId` (hoặc `http://<catalog-host>:<port>/internal/skus/:skuId`)
- **Headers:** Không yêu cầu token công khai của user, đây là API nội bộ giữa các service (nếu Catalog cần service auth qua Gateway internal proxy, vui lòng phản hồi để cấu hình `X-Calling-Service`).

---

### 2.2 Response khi thành công (HTTP 200 OK)

Phản hồi bắt buộc bọc trong object envelope `data`:

```json
{
  "data": {
    "skuId": "sku-abc-123",
    "status": "ACTIVE",
    "unitPriceAmount": "125000",
    "currencyCode": "VND",
    "availableStock": 50,
    "productSnapshot": {
      "productId": "prod-123",
      "shopId": "shop-456",
      "name": "Áo Thun Nam Cotton",
      "skuAttributes": {
        "color": "Đen",
        "size": "L"
      }
    }
  }
}
```

#### Quy tắc kiểm tra dữ liệu của Commerce (Validation Rules):
| Trường | Kiểu dữ liệu | Bắt buộc | Quy tắc chi tiết |
|---|---|:---:|---|
| `skuId` | `string` | **Có** | Khớp chính xác với `:skuId` trên URL. |
| `status` | `string` | **Có** | Giá trị là `"ACTIVE"` hoặc `"INACTIVE"`. Chỉ SKU `"ACTIVE"` mới được cho vào giỏ. |
| `unitPriceAmount` | `string` | **Có** | Chuỗi số nguyên không âm biểu thị số tiền VND (ví dụ `"125000"`, không để dạng float hay số nguyên JavaScript để tránh tràn số `BIGINT`, tối đa `9223372036854775807`). |
| `currencyCode` | `string` | **Có** | Cố định là `"VND"`. |
| `availableStock` | `number` | *Tùy chọn* | Số nguyên an toàn không âm (`>= 0`). Dùng để kiểm tra khách không mua quá tồn kho. |
| `productSnapshot` | `object` | **Có** | Dữ liệu dạng JSON object (không phải Array). Tối thiểu nên có `shopId` và thông tin cơ bản của sản phẩm để lưu vết giỏ hàng. |

---

### 2.3 Phản hồi khi có lỗi

- **Không tìm thấy SKU (HTTP 404):**
  ```json
  {
    "error": {
      "code": "SKU_NOT_FOUND",
      "message": "SKU not found with id: sku-abc-123"
    }
  }
  ```

- **SKU đã bị ẩn / ngừng kinh doanh:**
  - Có thể trả HTTP 200 với `"status": "INACTIVE"`, Commerce Service sẽ tự từ chối đưa vào giỏ hàng với thông báo thân thiện.

---

## 3. Đoạn mã client phía Commerce đang tiêu thụ

Trích từ [`apps/commerce-service/src/cart/catalog-sku.client.ts`](file:///c:/Project_Nexus/nexus_ecommerce_backend/apps/commerce-service/src/cart/catalog-sku.client.ts):

```typescript
const response = await fetch(`${this.baseUrl}/internal/skus/${encodeURIComponent(skuId)}`, {
  signal: AbortSignal.timeout(this.timeoutMs),
});
```

Rất mong Catalog Service Team hỗ trợ triển khai endpoint này sớm để hai service có thể tích hợp mượt mà. Xin cảm ơn!

