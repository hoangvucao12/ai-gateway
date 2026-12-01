# Hồ sơ T1-6 · Khôi phục qua inbox đăng ký

**Trạng thái bằng chứng:** `VERIFIED` (mức runtime local trên HTTPS loopback, clock điều khiển, mail sink mock, journal tách snapshot và Playwright).

**Ngữ cảnh kiểm chứng:**

- Migration: `prisma/migrations/20261201120219_add_recovery_challenges/migration.sql` (`recovery_challenges`, `recovery_email_quotas`, `recovery_ip_buckets`).
- File triển khai: `src/identity/recovery.controller.ts`, `src/identity/recovery.service.ts`, `src/identity/mail.sink.ts`, `src/jobs/recovery-send.ts`, `web/src/pages/Recovery.tsx`.
- Tham chiếu G4 đã duyệt ngày 01/12/2026: TTL proof **15 phút**, **1 email/phút** và **3 email/giờ** mỗi địa chỉ (trả chung 202), **10 yêu cầu/giờ** mỗi IP (trả 429).

## Timeline request / confirm / reconcile, số mail, epoch và kiểm tra rò bí mật (AC-002-02–04, AC-003-03/05)

| Mốc / Kịch bản                                                        | HTTP                                     | Số mail tới `a-reg` / `b-reg`  | Epoch A / B | Phiên mới | Ghi chú                                                                 |
| --------------------------------------------------------------------- | ---------------------------------------- | ------------------------------ | ----------- | --------- | ----------------------------------------------------------------------- |
| Sai `Origin` ở `requestRecovery`                                      | `403 csrf_invalid`                       | `0` / `0`                      | `1` / `1`   | `0`       | Chặn trước tra inbox                                                    |
| Email không tồn tại vs email tồn tại                                  | Cả hai `202 { status: "accepted" }`      | `1` / `0`                      | `1` / `1`   | `0`       | Body giống hệt; payload `recovery.send.v1` không chứa email, URL, proof |
| 2 request song song chạm hạn `1 email/phút`                           | `202` + `202`                            | `1` / `0`                      | `1` / `1`   | `0`       | Khóa `recovery_email_quotas FOR UPDATE` chặn gửi trùng                  |
| Gửi lần 2 (+61s), lần 3 (+122s), lần 4 (+183s trong 1 giờ)            | `202`                                    | `3` / `0` (lần 4 tạo `0` mail) | `1` / `1`   | `0`       | Challenge mới vô hiệu challenge cũ                                      |
| IP `203.0.113.99` gửi 10 request rồi request thứ 11                   | `1..10: 202`, `11: 429`                  | `0` tới `b-reg`                | `1` / `1`   | `0`       | `X-RateLimit-Source: rouca`                                             |
| `GET /recovery?proof=...` (trình quét mail)                           | `200` HTML                               | `—`                            | `1` / `1`   | `0`       | Proof giữ `pending`, không bị tiêu thụ                                  |
| Confirm đúng mốc 15 phút vs 1 ms trước mốc 15 phút                    | Tại 15m: `400`; trước 15m: `200` + `400` | `4` / `0`                      | `2` / `1`   | `1`       | Hai confirm song song cùng proof → chỉ 1 thành công                     |
| Kết quả gửi mail mơ hồ (`AmbiguousMailDeliveryError`)                 | `—`                                      | Dừng tự động sau 1 lần thử     | —           | `0`       | Challenge `send_ambiguous`, job `quarantined`                           |
| Lỗi journal sau khi consume proof                                     | `503 journal_pending`                    | Đóng phát hành trong pending   | `4` / `1`   | `0`       | 2 phiên cũ A nhận `401`, B nhận `200`, proof cũ không dùng lại được     |
| Sau `restriction.reconcile.v1` + xin link mới                         | `202 → 200`                              | `+1`                           | `4` / `1`   | `1`       | Proof cũ vẫn `400`; chỉ link mới sau reconcile khôi phục A              |
| Đổi email GitHub mới (`a-new-github@example.test`) / tenant `closing` | `202` (`0` mail mới) / `400`             | `0`                            | `—`         | `0`       | Chỉ dùng inbox đăng ký ban đầu                                          |
| Playwright 375px + confirm flow (`tests/e2e/recovery.spec.ts`)        | `202 → 200 → 200`                        | `1`                            | —           | `1`       | A cũ bị đăng xuất, A mới vào đúng tenant A, B giữ phiên                 |

## Lệnh đã chạy / cwd / exit code

1. `npm.cmd run test:integration -- tests/integration/recovery.test.ts` (RED trước khi có `MailSinkService`) | cwd: `D:\orca+9router\rouca` | exit `1`.
2. `npm.cmd run db:migrate; npm.cmd run db:status; npm.cmd run db:generate` | cwd: `D:\orca+9router\rouca` | exit `0`.
3. `npm.cmd run test:integration -- tests/integration/recovery.test.ts` | cwd: `D:\orca+9router\rouca` | exit `0`.
4. `npm.cmd run test:e2e -- tests/e2e/recovery.spec.ts` | cwd: `D:\orca+9router\rouca` | exit `0`.
