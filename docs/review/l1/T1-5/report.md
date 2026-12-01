# Hồ sơ T1-5 · Bảo vệ phiên và thu hồi toàn cục

**Trạng thái bằng chứng:** `VERIFIED` (mức runtime local trên HTTPS loopback, 2 phiên A + 1 phiên B qua HTTP và Playwright).

**Ngữ cảnh kiểm chứng:**

- File triển khai: `src/identity/session.service.ts`, `src/identity/session.controller.ts`, `src/identity/session.guard.ts`, `web/src/pages/Session.tsx`.

## Bằng chứng bảo vệ phiên và thu hồi toàn cục (AC-002-01 phần phiên, AC-003-01/05 phần L1)

| Kiểm tra                                                                       | Kết quả                                                                     | Epoch A / B | Ghi chú                                                             |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------- | ----------- | ------------------------------------------------------------------- |
| Thuộc tính cookie `__Host-rouca_session`                                       | `Secure; HttpOnly; SameSite=Lax; Path=/` (không `Domain`)                   | `1` / `1`   | DB chỉ lưu `tokenDigest` SHA-256 (64 hex), không lưu raw cookie     |
| Gửi `Authorization: Bearer` đơn lẻ vào `/api/session`                          | `401 authentication_required`                                               | `1` / `1`   | Token Bearer không vào quản trị                                     |
| Sai `Origin` hoặc sai/thiếu `X-CSRF-Token`                                     | `403 csrf_invalid`                                                          | `1` / `1`   | Epoch không đổi; payload spoofing `tenantId=B` không tác động B     |
| Quét marker bí mật (`ROUCA_SECRET_MARKER_*`) ở tên trường và giá trị trong lỗi | Không xuất hiện trong response lỗi                                          | —           | Trả thông điệp an toàn + `requestId`                                |
| Đồng hồ điều khiển: 1 ms trước mốc 24 giờ vs đúng mốc 24 giờ                   | `200` trước 24h, `401` tại đúng 24h                                         | `1` / `1`   | Hoạt động trên web không gia hạn TTL cứng 24h                       |
| Revoke khi journal lỗi                                                         | `503 journal_pending`; hai phiên A cũ nhận `401`, B nhận `200`              | `2` / `1`   | `restriction.reconcile.v1` hoàn tất marker sau khi journal phục hồi |
| Revoke hợp lệ + restart/replay                                                 | `204` (`Max-Age=0`), A1/A2 nhận `401`, B nhận `200`; giữ nguyên sau restart | `3` / `1`   | Bàn giao kiểm chứng key inference độc lập cho T2-5 / T3-3           |
| Playwright 3 context (`A1`, `A2`, `B`)                                         | Xác nhận ở A1 → A1 và A2 về màn hình đăng nhập GitHub, B giữ nguyên phiên   | —           | `tests/e2e/session.spec.ts` pass                                    |

## Lệnh đã chạy / cwd / exit code

1. `npm.cmd run test:integration -- tests/integration/session.test.ts` (RED trước khi có `revoke-all`) | cwd: `D:\orca+9router\rouca` | exit `1`.
2. `npm.cmd run lint` | cwd: `D:\orca+9router\rouca` | exit `0`.
3. `npm.cmd run test:integration -- tests/integration/session.test.ts` | cwd: `D:\orca+9router\rouca` | exit `0`.
4. `npm.cmd run test:e2e -- tests/e2e/session.spec.ts` | cwd: `D:\orca+9router\rouca` | exit `0`.
