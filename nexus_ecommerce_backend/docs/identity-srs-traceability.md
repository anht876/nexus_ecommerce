# Identity Service — SRS traceability

| SRS source | Requirements covered in this stage | Main files / routes |
|---|---|---|
| 2.6 Configurations List | All 57 config keys seeded, read by Identity where relevant, admin list/update endpoint | `tools/seed-identity.cjs`, `system_configs`, `/admin/system/configs` |
| 2.7 Privileges List | 65 SRS privilege codes plus 3 backend extension codes for seller applications, 1 Commerce promotion extension and 1 Reporting extension (70 total); Admin/Support can review requests; PROMOTION.MANAGE protects Commerce promotion management; REPORT.VIEW grants Admin access to Reporting endpoints protected by PrivilegeGuard; new registrations use BUYER; legacy single-role USER accounts migrate to BUYER | `tools/seed-identity.cjs`, `/admin/privileges`, `privilege.guard.ts` |
| 3.1.1 Create User | Required fields validation, uniqueness, encrypted ID data, default role, audit/outbox event | `auth.service.ts`, `POST /auth/register`, `POST /admin/users` |
| 3.1.1 Update User | Update full name/DOB/gender/address/email with validation and auditing | `users.service.ts`, `PATCH /me`, `PATCH /admin/users/:id` |
| 3.1.1 Get list users | Case-insensitive search by full name/email/phone (`search` or `query`), status/gender filters, whitelist sorting, deterministic client-controlled pagination (`limit` 1–100, default 10); full-name ASC default | `GET /admin/users` |
| 3.1.1 Delete User | Prevent repeat deletion, default soft delete, revoke sessions, actor/time in audit | `DELETE /admin/users/:id`, `USER_SOFT_DELETE` |
| 3.1.1 View User | Only existing/non-deleted record may be returned | `GET /admin/users/:id`, `GET /me` |
| 3.1.1 Change password | Validate policy and reject same password; audit/outbox; invalidate other sessions | `PATCH /me/password`, `PATCH /admin/users/:id/password` |
| 3.1.1 Roles CRUD | Code uniqueness, required fields, privilege assignments, default READ_ONLY, list search/sort, safe delete | `roles.service.ts`, `/admin/roles` |
| 3.1.1 Login/Logout | Credentials, max failed attempts, active/suspended account checks, session revocation, user events | `/auth/login`, `/auth/logout` |
| 3.1.1 Forgot password | Generic forgot response, hashed one-time token, timeout, reset and session revocation | `/auth/forgot-password`, `/auth/reset-password` |
| 3.1.2 Rating & Review | Only completed order/settled auction projection; each party one rating; no self-rating; score/comment/time | `reputation_transactions`, `user_ratings`, `POST /transactions/:type/:id/ratings` |
| 3.1.2 Reputation Score & Trust | Aggregates ratings, transaction outcomes, penalties, adjustments; configurable trust thresholds | `reputation.service.ts`, `user_reputation_summaries` |
| 3.1.2 Transaction summary | Aggregate counts only; public summary does not expose order/auction detail | `GET /users/:id/reputation` |
| 3.1.2 Rule enforcement | Active penalty/action restrictions; minimum reputation for bid/create auction; feature flag | `GET /users/:id/reputation/eligibility` |
| 3.1.2 Penalties | Record penalty, score delta, restriction action/expiry; admin history/apply APIs | `reputation_penalties`, `/admin/users/:id/penalties` |
| 3.1.2 Visibility | Public high-level summary/rating list; admin detailed view | `/users/:id/reputation`, `/admin/users/:id/reputation` |
| 3.1.2 Disputes | Flag rating by external case ID and apply resolution outcome | `reputation_disputes`, `/admin/ratings/:ratingId/disputes` |
| 3.1.2 Audit | Audit user, role, password, config, rating, penalty and adjustment changes | `audit_logs`, append-only SQL trigger |
| 4.1 Service data ownership | Identity owns only `nexus_manual_identity`; transaction participation arrives as projection/event | `identity-schema.sql`, `outbox_events` |
| 4.2 API contracts | Prefix `/api/v1`, Swagger document, request validation and common response envelope | `main.ts`, `/docs` |
| 5.3 Data integrity | unique constraints, foreign keys, check constraints, transactions, refresh rotation | `identity-schema.sql`, services |
| 5.4 Security | JWT issuer/audience/expiry, opaque hashed refresh/reset tokens, bcrypt password hashes, AES-GCM identity encryption, RBAC | security/auth source |
| 5.8 Retention/auditing | Append-only audit rows with timestamps and actor; retention policy/archival automation handled in operations stage | `audit_logs` and SQL trigger |

## Deliberately left to later services/stages

- Notification email delivery for password reset: SendGrid delivery adapter exists in Notification, but the `PasswordResetRequested` shared event contract, Identity outbox publisher and Notification handler are not wired yet. Development may return a reset token only when `ALLOW_DEV_RESET_TOKEN=true` and `NODE_ENV` is not production.
- Commerce/Auction completion events must populate `reputation_transactions`; Identity cannot query their databases under SRS 4.1.
- The complete SRS event catalog (64 event IDs), event logs UI/API, broker health/recovery and notification retry policies belong to Notification Service, not Identity.
- API Gateway aggregation across all seven services, external-provider integrations, deployment/metrics and full cross-service E2E/load testing belong to later stages.


## Deviation cần xác nhận với BA

- **SRS §2.6 — `DEFAULT_USER_ROLE`:** SRS 1.0 ghi mặc định `USER`; source Identity hiện seed `BUYER` và cấp role `BUYER` cho đăng ký mới. Giữ `BUYER` ở bản này để không đổi quy ước đang dùng của project. BA/product owner cần phê duyệt rõ đây là deviation có chủ đích hoặc tạo một migration/contract task riêng để đưa code về SRS; không đổi một mình trong lúc tích hợp.
- **SRS §3.1.1 — user list:** API đang hỗ trợ tìm theo full name/email/phone, filter status/gender, sort các cột trong whitelist và page-size từ client. SRS yêu cầu list có search/filter/sort nhưng chưa liệt kê đầy đủ từng trường có thể tìm/lọc/sắp xếp; BA cần chốt danh sách field để tránh mở tìm kiếm rộng trên dữ liệu định danh được mã hóa.
- **SRS §3.1.1 — forgot password:** Identity có reset-token/outbox intent; SendGrid delivery adapter tồn tại nhưng thiếu shared event contract/publisher/handler. Không đánh dấu end-to-end complete trước khi test tích hợp thành công.
