# Hồ sơ T1-2 · Worker nhận việc bền

**Trạng thái bằng chứng:** `VERIFIED` (mức runtime local trên PostgreSQL 17 thật).

**Ngữ cảnh kiểm chứng:**

- Migration: `prisma/migrations/20261201094745_add_outbox_and_tenants/migration.sql` (tạo `tenants`, `outbox_jobs` với `dedup_key` unique và các index claim/tenant).
- File triển khai: `src/jobs/outbox.repository.ts`, `src/jobs/worker.ts`.

## Bảng ID tổng hợp, lease generation, commit và metric (AC-003-03 phần worker)

| Kịch bản thử                                                  | Lease generation                | Commit hợp lệ                                                       | Side effects       | Metric `outbox_jobs`                                  |
| ------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------------- | ------------------ | ----------------------------------------------------- |
| Ép rollback trong transaction                                 | `0`                             | `0`                                                                 | `0`                | `countAll() = 0`                                      |
| Enqueue lặp cùng `dedupKey` (`dedup-echo-1`)                  | `0`                             | `1` hàng logic                                                      | `—`                | `countAll() = 1` (`created=true` rồi `created=false`) |
| 2 worker tranh job; worker-1 hết lease, worker-2 reclaim      | `1` (worker-1) → `2` (worker-2) | `worker-1` CAS `= false` (0 hàng); `worker-2` CAS `= true` (1 hàng) | `1`                | `expiredLeasesTotal >= 1`                             |
| Job tenant A trỏ `targetId = tenantB` (`cross-tenant-a-to-b`) | `1`                             | `0` (bị cách ly)                                                    | `sideEffectsB = 0` | `quarantined` (`cross_tenant_target_forbidden`)       |
| Payload version lạ (`payloadVersion = 99`)                    | `1`                             | `0` (bị cách ly)                                                    | `0`                | `quarantined` (`unknown_job_contract`)                |
| Sau khi xử lý xong lô thử                                     | `—`                             | `—`                                                                 | `—`                | `depth: 2 → 0`, `quarantinedTotal = 2`                |

## Lệnh đã chạy / cwd / exit code

1. `npm.cmd run test:integration -- tests/integration/outbox.test.ts` (RED trước khi có `OutboxRepository`) | cwd: `D:\orca+9router\rouca` | exit `1`.
2. `npm.cmd run db:migrate; npm.cmd run db:status; npm.cmd run db:generate` | cwd: `D:\orca+9router\rouca` | exit `0`.
3. `npm.cmd run lint` | cwd: `D:\orca+9router\rouca` | exit `0`.
4. `npm.cmd run test:integration -- tests/integration/outbox.test.ts` | cwd: `D:\orca+9router\rouca` | exit `0`.
