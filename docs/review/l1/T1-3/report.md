# Hồ sơ T1-3 · Ghi marker và phát lại intent

**Trạng thái bằng chứng:** `VERIFIED` (mức runtime local trên PostgreSQL 17 thật clone snapshot + kho journal tách khỏi snapshot).

**Ngữ cảnh kiểm chứng:**

- Migration: `prisma/migrations/20261201100247_add_restriction_intents/migration.sql` (`policy_scopes`, `restriction_intents`).
- File triển khai: `src/journal/journal.store.ts`, `src/journal/restriction.service.ts`, `src/jobs/restriction-reconcile.ts`, `src/health/readiness.service.ts`.

## Bảng điểm ngắt R17, version/epoch, trạng thái A/B và side effect trước/sau retry (AC-015-02/06)

| Kịch bản                         | Điểm ngắt                                                          | `head.seq` trước retry | `A:K` trước retry             | `B:KB` trước retry    | Readiness                                                 | Sau retry cùng `operationId`                       |
| -------------------------------- | ------------------------------------------------------------------ | ---------------------- | ----------------------------- | --------------------- | --------------------------------------------------------- | -------------------------------------------------- |
| 1. `after_intent`                | Sau intent DB + outbox                                             | `0`                    | `active` (`floor=0`)          | `active` (`floor=0`)  | `200 ready`                                               | Hội tụ `minVersion=2`, `head.seq=1` (1 hiệu lực)   |
| 2. `after_object`                | Sau object rời, trước `head.json`                                  | `0`                    | `active` (`floor=0`)          | `active` (`floor=0`)  | `200 ready`                                               | Dùng/xuất lại, hội tụ `minVersion=2`, `head.seq=1` |
| 3. `after_head`                  | Sau công bố `head.json`, trước response                            | `1`                    | `review_required` (`floor=2`) | `active` (`floor=0`)  | `200 ready`                                               | Hội tụ `minVersion=2` (không tăng lên 3)           |
| 4. Tranh `head` + object rời     | A object rời `seq=1`, B xuất `seq=1`; 2 writer cùng `head.version` | `1` → `3`              | Độc lập theo scope            | Không nghẽn bởi A     | `200 ready`                                               | Writer thua đọc lại `head` và xuất thành công      |
| 5. Thiếu object hoặc `head.json` | Xóa `objects/<hash>.json` hoặc `head.json`                         | Lỗi                    | Bị chặn qua readiness         | Bị chặn qua readiness | `503 not_ready` (`missing_object_seq_1` / `missing_head`) | 0 I/O ngoài, `/api/*` trả `503`                    |
| 6. Trùng ID khác payload         | Cùng `operationId`, đổi `objectId`                                 | —                      | —                             | —                     | —                                                         | Ném `OperationConflictError`                       |

## Lệnh đã chạy / cwd / exit code

1. `npm.cmd run test:integration -- tests/integration/journal-restore.test.ts` (RED trước khi có `JournalStore`) | cwd: `D:\orca+9router\rouca` | exit `1`.
2. `npm.cmd run db:migrate; npm.cmd run db:status; npm.cmd run db:generate` | cwd: `D:\orca+9router\rouca` | exit `0`.
3. `npm.cmd run test:integration -- tests/integration/journal-restore.test.ts tests/integration/outbox.test.ts tests/integration/health.test.ts` | cwd: `D:\orca+9router\rouca` | exit `0` (`3/3 pass`).
4. `npm.cmd run lint` + `tsc --noEmit` | cwd: `D:\orca+9router\rouca` | exit `0`.
