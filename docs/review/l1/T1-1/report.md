# Hồ sơ T1-1 · Khởi động một instance

**Trạng thái bằng chứng:** `VERIFIED` (mức runtime local trên PostgreSQL 17 thật + HTTPS loopback cùng origin; kiểm lại tổng hợp cuối L1 sau khi hoàn thành T1-6).

**Ngữ cảnh kiểm chứng:**

- Baseline HEAD trước sửa: `e8fc10e7772d434f273498cf5cb9e04a5e7b5e12` (dirty plan file `docs/plans/2026-12-01-l1.md`).
- Node `v24.15.0`, npm `11.12.1`, Prisma `7.10.1`, PostgreSQL `17-bookworm@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7`.
- Lockfile `package-lock.json`: SHA-256 `B4B1522435A5AABAEE3F06DF65232671E0E08BDB755AAF8A472D273D716883EC`.

## Lệnh dựng, kiểm tra và dừng giữ volume

```powershell
npm.cmd ci
docker compose up -d --wait db
npm.cmd run db:validate
npm.cmd run db:deploy
npm.cmd run db:status
npm.cmd run dev
npm.cmd run test:integration -- tests/integration/health.test.ts
docker compose down
```

## Migration ứng dụng

- Migration đầu: `prisma/migrations/20261201094209_init_service_state/migration.sql` (tạo bảng `service_state`).
- `npm.cmd run db:migrate` và `npm.cmd run db:status` xác nhận DB dev đồng bộ; `tests/integration/health.test.ts` chạy `prisma migrate deploy` trên DB test cô lập.

## Bảng HTTP trước – trong – sau outage (AC-014-01)

| Pha                                         | `GET /health/live`       | `GET /health/ready`           | `X-Readiness-Reason` | `GET /api/session`            |
| ------------------------------------------- | ------------------------ | ----------------------------- | -------------------- | ----------------------------- |
| Chưa chạy migration                         | `200 { status: "live" }` | `503 { status: "not_ready" }` | `schema_mismatch`    | `503 temporarily_unavailable` |
| DB + schema khớp                            | `200 { status: "live" }` | `200 { status: "ready" }`     | —                    | Cho phép đi qua middleware    |
| Giả lập mất DB                              | `200 { status: "live" }` | `503 { status: "not_ready" }` | `db_unavailable`     | `503 temporarily_unavailable` |
| Phục hồi DB                                 | `200 { status: "live" }` | `200 { status: "ready" }`     | —                    | Cho phép đi qua middleware    |
| HTTPS loopback (`https://127.0.0.1:<port>`) | `200 { status: "live" }` | `200 { status: "ready" }`     | —                    | Phục vụ `/` HTML cùng origin  |

## Lệnh đã chạy / cwd / exit code

1. `npm.cmd run test:integration -- tests/integration/health.test.ts` (RED trước khi có `src/`) | cwd: `D:\orca+9router\rouca` | exit `1` (`Cannot find module '../../src/app.factory'`).
2. `npm.cmd run db:migrate; npm.cmd run db:status` | cwd: `D:\orca+9router\rouca` | exit `0`.
3. `npm.cmd run test:integration -- tests/integration/health.test.ts` | cwd: `D:\orca+9router\rouca` | exit `0` (`1/1 pass`).
4. `npm.cmd run lint; npm.cmd run check` | cwd: `D:\orca+9router\rouca` | exit `0`.
