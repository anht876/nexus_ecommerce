# Frontend Quality Audit

**Ngày:** 2026-12-01  
**Phạm vi:** `src/**/*.ts`, `src/**/*.tsx`; đối chiếu một phần với Commerce Buyer Orders backend.  
**Chế độ:** chỉ đọc; chưa sửa source, chưa chạy format/typecheck/build.  
**Ưu tiên:** P1 = ảnh hưởng luồng/dữ liệu hoặc bảo mật; P2 = rủi ro chất lượng/khả năng mở rộng; P3 = chuẩn hóa và bảo trì.

## 1. Kiến trúc và kích thước file

### P2 — 37 file vượt 250 dòng; 20 file vượt hard ceiling 300 dòng

- Vị trí: các file dưới `src/`; lớn nhất `src/pages/AdminInventoryView.tsx` (586 dòng), `src/pages/AdminDashboardView.tsx` (475), `src/api/productApi.ts` (386), `src/pages/AdminOrdersView.tsx` (384), `src/components/seller/SellerOrderDetailDrawer.tsx` (374), `src/components/seller/SellerAuctionDetailDrawer.tsx` (372), `src/pages/ProductDetailView.tsx` (370), `src/components/orders/OrderStatusTimeline.tsx` (363), `src/pages/SellerProductsView.tsx` (358).
- Vấn đề: vượt chuẩn repo (mục tiêu ≤200, hard ceiling 300); file lớn tăng chi phí review và làm khó lần theo luồng state/UI/API. Độ dài tự thân không chứng minh lỗi.
- Chuẩn hóa: chia theo trách nhiệm ở lần refactor riêng: orchestration/hook, component con, domain API và types riêng; giữ nguyên hành vi và regression check. Không tách file chỉ để đạt số dòng nếu trách nhiệm đã rõ.

### P2 — Buyer Orders gom orchestration, mutation và dialog state trong một view

- Vị trí: `src/pages/BuyerOrdersView.tsx:63-331` (312 dòng).
- Vấn đề: một component quản lý list/detail, fetch, mutation, bốn dialog và invoice; vượt hard ceiling, làm state transitions khó review.
- Chuẩn hóa: khi được duyệt refactor, tách luồng dữ liệu/mutation khỏi view và tách dialog nếu đem lại lợi ích; giữ API domain ở `src/api/buyerOrderApi.ts`.

### P2 — Marketplace route group tập trung nhiều route và callback

- Vị trí: `src/components/routing/MarketplaceRouteGroups.tsx` (331 dòng), lazy imports `:9-73`, wiring Buyer Orders khoảng `:251`.
- Vấn đề: route orchestration nắm nhiều callback, tạo coupling và diff lớn khi thay route.
- Chuẩn hóa: cân nhắc nhóm route theo miền hoặc chuyển wiring ra module nhỏ; giữ lazy loading.

## 2. Hợp đồng FE–BE, HTTP và fallback

### P2 — Buyer Orders chỉ tải trang đầu, tối đa 100 đơn rồi lọc/sắp xếp ở client

- Vị trí: `src/api/buyerOrderApi.ts:203-210`; lọc local tại `src/pages/BuyerOrderHistoryView.tsx:43-46, 93-110`.
- Vấn đề: request cố định `page: 1, limit: 100`; backend `apps/commerce-service/src/buyer/buyer-orders.service.ts:76-80, 132-139` phân trang và trả `meta`. Với hơn 100 đơn, lịch sử cũ không được tải nên filter/search không bao phủ toàn bộ dữ liệu.
- Chuẩn hóa: xác định UX/SRS cần phân trang hay infinite scroll; gửi page/filter/sort xuống API và dùng `meta`. Backend giới hạn `limit` tối đa 100, nên không chỉ tăng limit.

### P2 — Chi tiết đơn có thể bị ghi đè bởi response cũ

- Vị trí: `src/pages/BuyerOrdersView.tsx:98-112, 118-127`.
- Vấn đề: khi đổi nhanh `selectedOrderId`, request cũ không bị huỷ/kiểm tra ID trước `setSelectedOrder`; response chậm của đơn A có thể ghi đè khi đang xem đơn B.
- Chuẩn hóa: gắn request với order ID hiện hành hoặc dùng `AbortSignal`/sequence; chỉ cập nhật state nếu request còn mới nhất. Thêm regression test đổi đơn nhanh.

### P2 — Response types khai báo nhưng envelope unwrap bằng assertion

- Vị trí: `src/api/buyerOrderApi.ts:17-23, 174-183`; DTO ở `src/types/orderApiType.ts:28-39`.
- Vấn đề: generic unwrap ép payload thành `T`/`ApiEnvelope<T>` nhưng không xác thực shape lúc runtime. TypeScript không xác nhận response thật.
- Đối chiếu: `GET /orders` và `GET /orders/:orderId` khớp `apps/commerce-service/src/buyer/buyer-orders.controller.ts:30-55`; backend list trả `{ items, meta }` tại `buyer-orders.service.ts:132-140`, phù hợp FE list. Chưa xác minh mọi trường detail/payment/invoice.
- Chuẩn hóa: thống nhất envelope contract theo service; kiểm tra runtime tối thiểu cho trường bắt buộc ở boundary, không lặp validator khi đã có schema dùng chung.

### P2 — Giá trị không hợp lệ thành trạng thái hợp lệ mặc định

- Vị trí: `src/api/buyerOrderApi.ts:39-42, 63-92, 131-143, 146-170`; `src/api/auctionApi.ts:25-45, 52-56`.
- Vấn đề: amount lỗi thành `0`, status lỗi thành `PENDING_PAYMENT`/`UNPAID`, payload bất thường thành list rỗng. Có thể là normalization tương thích, nhưng cũng che schema drift/data lỗi và tạo trạng thái hiển thị sai.
- Chuẩn hóa: fallback chỉ cho trường không thiết yếu; với ID/status/amount quan trọng, phân biệt payload invalid và giá trị hợp lệ, phát lỗi có ngữ cảnh. Xác nhận enum contract trước khi đổi.

### P2 — Product list tạo detail request theo từng sản phẩm và fallback im lặng

- Vị trí: `src/api/productApi.ts:244-249, 251-276, 343-377`.
- Vấn đề: mỗi page gọi detail cho từng item để bù giá/ảnh/variants; lỗi detail bị bắt và giữ item list-only ở `:361-369`. Category lookup lỗi trả map rỗng ở `:256-274`. Giữ trang hoạt động nhưng tăng request/latency và có thể hiển thị dữ liệu thiếu không rõ lý do.
- Chuẩn hóa: ưu tiên list DTO/projection trả đủ trường; nếu chưa, đo tải/latency, dùng cache/concurrency phù hợp và giữ trạng thái lỗi enrichment riêng. Xác minh comment projection với backend trước khi đổi endpoint.

### P2 — Axios client có localhost fallback và nhiều client domain

- Vị trí: `src/api/axiosConfig.ts:5-12, 31-76`.
- Vấn đề: thiếu env tự gọi `localhost:3101`/`localhost:3000`; deploy thiếu config có thể gọi nhầm môi trường thay vì fail sớm. Có ba client identity/commerce/catalog trong khi project rule mô tả một client; có thể là chủ ý kiến trúc.
- Chuẩn hóa: xác định domain routing cho deployment; validate env lúc khởi tạo hoặc giới hạn fallback localhost ở dev. Cập nhật tài liệu/rule nếu ba client là chuẩn. Bearer/error interceptors đã tập trung.

### P3 — Mock mode không bao phủ Buyer Orders

- Vị trí: `src/api/buyerOrderApi.ts:203-306`; mock branches hiện có ở `checkoutApi.ts:31-57`, `commerceCartApi.ts`, `productApi.ts:306-341, 389-392`.
- Vấn đề: Buyer Orders gọi `commerceClient` trực tiếp, không đọc `VITE_COMMERCE_MODE`; bật mock không tự tạo list/detail/mutation order mock.
- Chuẩn hóa: ghi rõ module nào được mock; chỉ thêm mock Buyer Orders nếu demo cần luồng lịch sử/chi tiết offline. Mutation mock không được gây hiểu lầm rằng giao dịch thật đã được ghi nhận.

## 3. TypeScript, trùng lặp, dead code và giá trị cứng

### P2 — `any` ở product boundary và admin filter

- Vị trí: `src/api/productApi.ts:66-80` (`Record<string, any>`); `src/components/admin/AdminLayout.tsx:21-25` (`params?: any`); `src/components/admin/users/UserFilterBar.tsx:181-193` (`as any`).
- Vấn đề: mất kiểm tra kiểu khi normalize dữ liệu không tin cậy, callback và sort option.
- Chuẩn hóa: dùng `Record<string, unknown>` cùng narrow helper ở boundary; định nghĩa kiểu navigation params; giới hạn sort thành union `AdminUserSort` và kiểm tra giá trị select.

### P2 — Assertion unwrap lặp giữa API modules

- Vị trí: ví dụ `src/api/adminOrderApi.ts:25-28`, `adminReportApi.ts:31-34`, `categoryApi.ts:30-33`, `sellerOrderApi.ts:15-18`, `walletApi.ts:7-10`; thêm `auctionApi.ts`, `checkoutApi.ts`, `buyerOrderApi.ts`.
- Vấn đề: pattern `as T`/`as ApiEnvelope<T>` lặp, semantics response có thể khác giữa domain. Chưa đủ căn cứ gọi type declarations trùng hoặc sai.
- Chuẩn hóa: xác nhận contracts trước, sau đó thống nhất helper nếu semantics giống; giữ helper domain-specific nếu response khác nhau.

### P3 — Nav path literal cần `as AuthView`

- Vị trí: `src/components/admin/AdminLayout.tsx:66-123`.
- Vấn đề: assertion lặp làm mất kiểm tra compiler khi route đổi tên.
- Chuẩn hóa: khai báo nav config bằng `satisfies` với kiểu item `AuthView`, bỏ assertion nếu compiler suy luận được.

### P3 — Default auction/seller values hardcode trong navigation

- Vị trí: `src/hooks/useAppNavigation.ts:124-129`.
- Vấn đề: thiếu param tự chọn auction `"kanso-35"` và seller `"Nori Studio"`; có thể là demo default, nhưng route state chung có thể mở sai entity hoặc che param thiếu.
- Chuẩn hóa: xác nhận chủ đích demo; nếu không, dùng trạng thái rỗng/route hợp lệ. Nếu fixture demo, đặt default ở module fixture riêng.

### P3 — Dead code chưa xác minh đủ caller

- Kết quả: chưa xác nhận symbol/export không dùng; comment `Legacy mock mutation kept out of live flow` tại `src/pages/AdminInventoryView.tsx:157` cần tìm caller trước khi xóa.
- Chuẩn hóa: dùng `noUnusedLocals`/ESLint và tìm toàn bộ references; không xóa dựa trên comment hoặc grep một phần.

## 4. Effects, state, loading/error/empty và list keys

### P2 — Category error có thể trông như không có category

- Vị trí: `src/api/productApi.ts:256-274`; `src/pages/ProductsView.tsx` (catch đặt categories về `[]`).
- Vấn đề: lỗi lookup biến thành danh sách rỗng, không phân biệt “không có danh mục” với “không tải được”. Product list có error riêng, nhưng category filter mất tín hiệu.
- Chuẩn hóa: giữ category loading/error riêng, cho retry hoặc thông báo không chặn product list; nếu graceful degradation là chủ ý thì biểu hiện rõ.

### P3 — SellerOrderDetailDrawer swallow lỗi ghi sessionStorage, không phải lỗi API

- Vị trí: `src/components/seller/SellerOrderDetailDrawer.tsx:85-120, 121-152`.
- Vấn đề: `Promise.allSettled` giữ lỗi detail/payment/invoice riêng (tốt); catch rỗng ở `:133, :141` chỉ bỏ qua lỗi lưu cờ “đã đánh giá”. Nếu storage không ghi được, trạng thái không được nhớ giữa session; backend vẫn kiểm soát duplicate rating.
- Chuẩn hóa: giữ best-effort nếu phù hợp, thêm comment ngắn hoặc helper; không nhầm với lỗi mutation bị che.

### P3 — Index keys: chủ yếu ở skeleton/ảnh/timeline, rủi ro khác nhau

- Vị trí: `src/components/admin/categories/CategoryTable.tsx:52-55`, `src/pages/AuctionsView.tsx:211-213`; `src/components/admin/roles/RoleTable.tsx:35` dùng index cho skeleton cố định. `src/components/auction/AuctionTabs.tsx:36-40` tạo key từ name/time/index.
- Vấn đề: index key có thể làm reconciliation sai khi list dữ liệu reorder; skeleton cố định rủi ro thấp. Không phải mọi `map(index)` đều tạo React key lỗi.
- Chuẩn hóa: list dữ liệu dùng ID ổn định; với bid, ưu tiên ID server; skeleton cố định có thể giữ key hiện tại.

### P3 — Suspense fallback là màn hình trống

- Vị trí: `src/components/routing/MarketplaceRouteGroups.tsx:135`, `AuthRouteGroups.tsx:67`, `AppRouteGroups.tsx:44,67`.
- Vấn đề: lazy route hiện vùng trắng trong lúc chunk tải.
- Chuẩn hóa: dùng loading shell/skeleton chung có `role="status"` nếu thời gian tải ảnh hưởng UX; giữ đơn giản.

## 5. Hiệu năng, token và route/role checks

### P1 — Token nằm trong browser storage

- Vị trí: `src/store/authStorage.ts:8-10, 111-128`; token đọc/gắn tại `src/api/axiosConfig.ts:16-27, 39-45`; refresh flow tại `src/api/authApi.ts:102-125`.
- Vấn đề: script cùng origin có thể đọc access/refresh token; localStorage tồn tại lâu hơn. Đây là trade-off bảo mật, không phải bằng chứng có XSS trong source đã xem.
- Chuẩn hóa: giảm rủi ro XSS (CSP, HTML an toàn, dependency hygiene); đánh giá cookie `HttpOnly; Secure; SameSite` cùng backend và CSRF trước khi đổi. Không log token.

### P1 — Client role guard là UX, không phải authorization boundary

- Vị trí: `src/hooks/useAppNavigation.ts:42-103`; roles đọc từ browser storage tại `src/store/authStorage.ts:46-64, 78-107`.
- Vấn đề: local user state có thể bị sửa. UI guard không bảo vệ endpoint/data.
- Chuẩn hóa: giữ guard điều hướng; xác minh endpoint admin/support/seller kiểm tra token, role và ownership phía server. Không dựa vào `hasAdminAccess`/`hasSellerAccess` để bảo vệ API.

### P2 — Product detail enrichment nhân số request

- Vị trí: `src/api/productApi.ts:361-377`.
- Vấn đề: `Promise.all` gọi detail cho từng item trong page, làm tăng tải gateway và latency.
- Chuẩn hóa: sửa list DTO nếu có thể; nếu chưa thì đo tải, giữ cache/concurrency phù hợp trước khi tăng page size.

### P3 — `limit` là state nhưng page size có vẻ cố định

- Vị trí: `src/pages/ProductsView.tsx` (state khởi tạo `12`; chưa thấy cập nhật trong lần đọc).
- Vấn đề: nếu không có setter/caller thì state không cần thiết.
- Chuẩn hóa: xác minh mọi setter/reference; nếu bất biến, dùng hằng số.

---

## Kết luận và giới hạn

- Buyer Orders path và list response đã đối chiếu một phần với Nest controller/service; chưa xác minh mọi trường detail/payment/invoice hay toàn bộ API domains.
- Normalization có thể là quyết định tương thích có chủ đích; không xóa trước khi xác nhận service contract. `as T` tự thân chưa chứng minh runtime bug.
- Không đọc `.env`/secrets; không sửa source; không chạy typecheck/build vì audit chỉ đọc.
- Chờ duyệt báo cáo trước khi lập kế hoạch hoặc thực hiện refactor.

## Danh sách file trên 250 dòng

| Dòng | File                                                               |
| ---: | ------------------------------------------------------------------ |
|  586 | `src/pages/AdminInventoryView.tsx`                                 |
|  475 | `src/pages/AdminDashboardView.tsx`                                 |
|  386 | `src/api/productApi.ts`                                            |
|  384 | `src/pages/AdminOrdersView.tsx`                                    |
|  374 | `src/components/seller/SellerOrderDetailDrawer.tsx`                |
|  372 | `src/components/seller/SellerAuctionDetailDrawer.tsx`              |
|  370 | `src/pages/ProductDetailView.tsx`                                  |
|  363 | `src/components/orders/OrderStatusTimeline.tsx`                    |
|  358 | `src/pages/SellerProductsView.tsx`                                 |
|  357 | `src/components/admin/AdminLayout.tsx`                             |
|  336 | `src/utils/routeUtils.ts`                                          |
|  331 | `src/components/routing/MarketplaceRouteGroups.tsx`                |
|  329 | `src/api/sellerProductApi.ts`                                      |
|  329 | `src/pages/CheckoutView.tsx`                                       |
|  322 | `src/components/seller/SellerOrdersView.tsx`                       |
|  322 | `src/hooks/useAppNavigation.ts`                                    |
|  317 | `src/components/seller/SellerProductForm.tsx`                      |
|  317 | `src/components/HomeHeader.tsx`                                    |
|  312 | `src/pages/BuyerOrdersView.tsx`                                    |
|  306 | `src/hooks/useAdminUsers.ts`                                       |
|  295 | `src/components/support/sellers/SupportSellerApplicationsView.tsx` |
|  290 | `src/pages/AdminAuctionsView.tsx`                                  |
|  285 | `src/api/commerceCartApi.ts`                                       |
|  284 | `src/api/buyerOrderApi.ts`                                         |
|  282 | `src/pages/ProfileView.tsx`                                        |
|  280 | `src/components/seller/SellerAuctionForm.tsx`                      |
|  277 | `src/pages/ProductsView.tsx`                                       |
|  275 | `src/components/profile/SellerUpgradePanel.tsx`                    |
|  273 | `src/hooks/useUserMutations.ts`                                    |
|  266 | `src/components/admin/users/UserDetailModal.tsx`                   |
|  264 | `src/pages/SellerAuctionsView.tsx`                                 |
|  263 | `src/components/orders/OrderHistoryCard.tsx`                       |
|  262 | `src/components/admin/users/CreateUserModal.tsx`                   |
|  258 | `src/components/support/users/SupportUserEditModal.tsx`            |
|  256 | `src/hooks/useSellerProductsMock.ts`                               |
|  254 | `src/components/admin/categories/CategoryTable.tsx`                |
|  252 | `src/pages/HomeView.tsx`                                           |

_Đếm theo file hiện tại trong phiên audit; working tree có sửa đổi từ trước. Danh sách là chỉ báo review, không phải yêu cầu tự động tách mọi file._
