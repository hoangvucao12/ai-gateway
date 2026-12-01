# Hồ sơ T1-4 · Owner vào Pilot từ web

**Trạng thái bằng chứng:** `VERIFIED` (mức runtime local trên PostgreSQL 17, GitHub OAuth mock HTTP, journal tách snapshot và Playwright HTTPS).

**Ngữ cảnh kiểm chứng:**

- Migration: `prisma/migrations/20261201105200_add_identity_slots_sessions/migration.sql` (`tenants` mở rộng danh tính/HMAC/inbox, `pilot_control`, `pilot_slots`, `oauth_flows`, `owner_sessions`).
- File triển khai: `src/identity/github.controller.ts`, `src/identity/admission.service.ts`, `src/identity/session.service.ts`, `src/identity/session.controller.ts`, `src/jobs/admission-reconcile.ts`, `web/src/pages/Login.tsx`.

## Bảng fixture → HTTP, số tenant/slot/phiên và marker (AC-001-01–03, AC-001-04 trên fixture đóng, cap FR-011)

| Fixture                                                             | HTTP                          | Tenant       | Slot                  | Phiên | Ghi chú                                                               |
| ------------------------------------------------------------------- | ----------------------------- | ------------ | --------------------- | ----- | --------------------------------------------------------------------- |
| Tài khoản đúng 30 ngày (`id=1001`)                                  | `403 registration_ineligible` | `0`          | `0`                   | `0`   | Kiểm chặt `>30 ngày` theo UTC server                                  |
| Email chính chưa verified (`id=1002`)                               | `403 registration_ineligible` | `0`          | `0`                   | `0`   | —                                                                     |
| Chỉ email phụ verified (`id=1003`)                                  | `403 registration_ineligible` | `0`          | `0`                   | `0`   | —                                                                     |
| Sai cookie / sai state / OAuth `error=access_denied`                | `400` / `400` / `403`         | `0`          | `0`                   | `0`   | Replay state trả `400`, 0 token exchange mới                          |
| Đăng ký mới hợp lệ (`id=2001`, email riêng tư verified)             | `303 → /`                     | `1`          | `1`                   | `1`   | Replay callback trả `400`, 0 phiên mới                                |
| Đăng nhập lại khi đổi email GitHub sang chưa verified               | `303 → /`                     | `1` (giữ cũ) | `1` (giữ cũ)          | Mới   | `recoveryEmail` vẫn giữ `owner-a-initial@example.test`                |
| Hai flow đồng thời cùng `id=2002`                                   | `303` + `303`                 | `+1`         | `+1`                  | `+2`  | Chỉ 1 tenant & 1 slot được cấp                                        |
| Ở 29/30: hai danh tính tranh chỗ cuối (`4001`, `4002`)              | `303` + `429`                 | `30`         | `30`                  | —     | Cap dừng đúng 30                                                      |
| Ở 30/30: tenant `2001` đóng & xóa PII, thử lại `2001` và `4999`     | `403` và `429`                | `30`         | `30`                  | `0`   | Đóng giữ slot, tombstone HMAC chặn tái đăng ký                        |
| Mất response sau `after_head`, restore snapshot + journal (`cap=1`) | `503` rồi restore             | `0`          | `1` (`orphaned_slot`) | `0`   | Chặn `5002` (`429`), chặn `5001` tạo trùng (`409` hỗ trợ)             |
| Playwright HTTPS web flow (`tests/e2e/login.spec.ts`)               | `302 → 303 → 200`             | `1`          | `1`                   | `1`   | Cookie `__Host-rouca_session` có `HttpOnly`, `Secure`, `SameSite=Lax` |

## Lệnh đã chạy / cwd / exit code

1. `npm.cmd run test:integration -- tests/integration/admission.test.ts` (RED trước khi có GitHub routes) | cwd: `D:\orca+9router\rouca` | exit `1`.
2. `npm.cmd run db:deploy; npm.cmd run db:status; npm.cmd run db:generate` | cwd: `D:\orca+9router\rouca` | exit `0`.
3. `npm.cmd run test:integration -- tests/integration/admission.test.ts` | cwd: `D:\orca+9router\rouca` | exit `0`.
4. `npm.cmd run test:e2e -- tests/e2e/login.spec.ts` | cwd: `D:\orca+9router\rouca` | exit `0`.
5. `npm.cmd run lint` | cwd: `D:\orca+9router\rouca` | exit `0`.
