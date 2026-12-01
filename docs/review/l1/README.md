# Bàn giao Rouca L1 · Đăng ký, phiên và khôi phục owner

**Trạng thái:** `VERIFIED` ở mức runtime local (PostgreSQL 17 thật, journal tách snapshot, HTTPS loopback cùng origin, Playwright E2E + Playwright CLI 375 px, GitHub/mail/clock mock điều khiển).

**Baseline và build:**

- Nhánh `main`, HEAD trước sửa `e8fc10e7772d434f273498cf5cb9e04a5e7b5e12` (kèm `docs/plans/2026-12-01-l1.md`).
- Node `v24.15.0`, npm `11.12.1`, Prisma `7.10.1`, PostgreSQL `17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7`.

## Hồ sơ từng task

| Task | Phạm vi                                                                                                    | Báo cáo                       | Test                                                               |
| ---- | ---------------------------------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------------------------------------ |
| T1-1 | Một instance NestJS + Vite cùng origin, HTTPS lab, `/health/live`, `/health/ready`, readiness gate         | [T1-1 report](T1-1/report.md) | `tests/integration/health.test.ts`                                 |
| T1-2 | Outbox transactional + `SKIP LOCKED` + lease generation + CAS + quarantine + metrics                       | [T1-2 report](T1-2/report.md) | `tests/integration/outbox.test.ts`                                 |
| T1-3 | Kho journal bất biến tách snapshot + `restriction.reconcile.v1` + verify chuỗi startup                     | [T1-3 report](T1-3/report.md) | `tests/integration/journal-restore.test.ts`                        |
| T1-4 | GitHub OAuth PKCE/state một lần, tuổi `>30` ngày, email primary+verified, cap `30` + HMAC tombstone        | [T1-4 report](T1-4/report.md) | `tests/integration/admission.test.ts`, `tests/e2e/login.spec.ts`   |
| T1-5 | `__Host-rouca_session` digest, hạn cứng 24h, Origin + `X-CSRF-Token`, `revoke-all`, `503 journal_pending`  | [T1-5 report](T1-5/report.md) | `tests/integration/session.test.ts`, `tests/e2e/session.spec.ts`   |
| T1-6 | Recovery G4 (`1/phút`, `3/giờ` theo địa chỉ; `10/giờ` IP → 429; proof 15 phút một lần; `recovery.send.v1`) | [T1-6 report](T1-6/report.md) | `tests/integration/recovery.test.ts`, `tests/e2e/recovery.spec.ts` |

## Kiểm tra tay UI & Playwright CLI (375 px, keyboard/focus, thông báo)

- Chạy trên HTTPS loopback `https://127.0.0.1:3443` qua `playwright-cli`:
  - Viewport `375×812`: `scrollWidth = 375`, `innerWidth = 375` ở cả màn đăng nhập và màn phiên (không tràn ngang).
  - Keyboard `Tab`: focus đi thẳng tới liên kết `"Đăng nhập với GitHub"` với outline focus-visible rõ ràng.
  - Luồng web: GitHub login → hiển thị `Tenant`/`Owner` UUID → `"Đăng xuất tất cả"` → xác nhận `"Xác nhận thu hồi"` → trở về màn đăng nhập → gửi form `"Email khôi phục"` nhận thông báo `role="status"` chung.

## Kiểm chứng sau review · 01/12/2026

Bản sửa dùng HEAD `e8fc10e7772d434f273498cf5cb9e04a5e7b5e12` và working tree L1 đã có. Đã đối chiếu 8 phát hiện của review trên PostgreSQL 17 cô lập, journal lab và HTTPS loopback. GitHub dùng stub HTTP, mail dùng sink, thời gian dùng fixture điều khiển.

| Task                         | Kết quả chạy lại sau sửa                                                                                                                                                                                                                                                      |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1-1 · AC-014-01             | Cùng tiến trình đi từ ready 503 đến 200 sau migration, worker gửi đúng một mail thử. Build kiểm kiểu backend và web. Regression chứng chỉ DER tái hiện lỗi bằng serial có byte đầu bằng 0 rồi đạt sau sửa. TLS chấp nhận 16/16 chứng chỉ mới.                                 |
| T1-2 · AC-003-03 phần worker | Ghi ý định gửi và giữ lượt trong DB trước I/O, ghi kết quả sau với điều kiện lease. Thu hồi lease và báo kết quả mail chưa rõ được phân biệt. Test rollback, dedup, reclaim, CAS và job sai tenant/version vẫn đạt.                                                           |
| T1-3 · AC-015-02/06          | Mất cả thư mục journal và head lùi dưới checkpoint đều trả ready 503, live vẫn 200. Hai tiến trình công bố cùng phiên bản, đúng một thắng. Writer còn lại đọc head và công bố lại. Giữ ca ba điểm ngắt R17 và object rời.                                                     |
| T1-4 · AC-001-01–04          | Sửa `Host` vẫn giữ callback OAuth từ cấu hình server. Owner cũ vẫn nhận 303 khi API email GitHub trả 503. Reservation đã huỷ từ chối marker cấp suất đến muộn theo cùng operation ID và cấp 0 phiên.                                                                          |
| T1-5 · AC-002-01             | Với `503 journal_pending`, Playwright thấy thông báo đối soát và web trở về yêu cầu đăng nhập. Hai phiên bị thu hồi, tenant đối chứng giữ phiên theo ca thành công.                                                                                                           |
| T1-6 · AC-002-02–04          | Proof từ snapshot trước confirm nhận 400 và cấp 0 phiên sau replay. Login trong lúc đang đối soát nhận 503 và cấp 0 phiên. IP trực tiếp vượt hạn vẫn nhận 429 khi client đổi `X-Forwarded-For`. Kết quả mail mơ hồ được lưu bền và số lần gửi giữ nguyên sau chạy lại worker. |

Bản sao sạch `C:\Users\OS\AppData\Local\Temp\rouca-l1-fixed-11d240533e24` dùng DB fixture, chạy `npm.cmd ci --no-audit --no-fund`, `npm.cmd run check`, `lint`, `build`, `test:integration`, `test:e2e`, `db:smoke` đều exit 0. Integration **7/7**, Playwright **3/3**. Playwright kiểm Tab/Enter và chiều rộng 375 px qua HTTPS. `npm.cmd run journal:init` exit 0 trên thư mục mới và exit 1 theo kỳ vọng khi gọi lần hai trên kho hiện có. Root repo `D:\orca+9router\rouca` chạy kiểm tra chứng chỉ cố định exit 1 trước sửa, exit 0 sau sửa.

Kho journal lab công bố bằng hard link độc quyền và flush dữ liệu file. Phép thử Windows chứng minh tranh ghi giữa các tiến trình và các điểm dừng mô phỏng. Kiểm chứng mất điện ở lớp lưu trữ, kho ngoài host, KMS, mail thật và diễn tập Pilot theo cổng L7.

## Bàn giao cho L2

- Identity & tenant guard: `SessionService.authenticateCookieHeader` + `isSameOriginRequest` + `isValidCsrfHeader`.
- Epoch & journal gate: `Tenant.sessionEpoch`, `PolicyScope`, `RestrictionIntent`, `JournalStore`, `RestrictionReconcileService` và `ReadinessService`.
- Phần thuộc milestone sau (không thuộc L1): virtual key (`T2-5`), đóng tenant thật (`T6-2/3`), KMS thật và diễn tập cloud/RPO/RTO (`L7`).
