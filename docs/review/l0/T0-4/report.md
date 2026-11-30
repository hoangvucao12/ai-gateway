# Hồ sơ T0-4 · Restore sau mất host tại ba điểm ghi journal (G3)

**Trạng thái bằng chứng:** `VERIFIED` (trên fixture & harness cô lập cục bộ [`journal-restore-harness.mjs`](journal-restore-harness.mjs); xác minh S3 `If-Match`/Versioning thật trên AWS thực hiện khi mở hạ tầng G3). **Chờ duyệt G3** phần giao thức journal/head để mở `T1-3`.

**Ngữ cảnh kiểm chứng:**

- Repo Rouca: `HEAD` `251acf60e24b13e635c2ff8c45fe03e25a4fff1b`.
- Cơ sở thiết kế: R02, R17, ADR-09, ADR-12, [`data-model.md`](../../../design/data-model.md), [`background-jobs.md`](../../../design/background-jobs.md), `AC-015-02`, `AC-015-04–06`.
- Người thực hiện: Agent (L0 spike) · Người duyệt G3 đề xuất: Chủ dự án (Ops trình bằng chứng).

---

## 1. Dựng fixture và cách cô lập kho journal

- **Snapshot đầu kỳ `snap_S0` (bất biến, sao chép sạch cho từng lượt thử):**
  - Tenant `A`, virtual key `K`: `status = active`, `policyVersion = 1`, `grants = ["grant_1", "grant_2"]`, `floor = 0`.
  - Tenant đối chứng `B`, virtual key `KB`: `status = active`, `policyVersion = 1`, `grants = ["grant_B"]`, `floor = 0`.
- **Thao tác của A:** Bỏ `grant_2` khỏi `A:K` với `operationId = "op_reduce_A_K_001"`, `floor` kỳ vọng = `2`.
- **Cô lập miền lỗi trong lab:** Kho journal đặt ở thư mục ngoài trạng thái host bị mất, gồm:
  - `objects/<sha256>.json`: object bất biến mang `seq`, `prevHash`, `operationId`, `tenantId`, `objectType`, `objectId`, `minPolicyVersion`, `hash = SHA-256(...)`.
  - `head.json`: con trỏ công bố `{ seq, hash, version }`, chỉ cập nhật bằng CAS (`expectedVersion === cur.version`).
- **Quy tắc dựng lại sự cố:** Barrier mô phỏng mất trạng thái host. Harness tạo host mới từ bản sao `snap_S0` và kho journal cũ, tắt worker/egress (`readiness = false`, `egressEnabled = false`), chạy `restoreAndVerifyReadiness()` để duyệt ngược từ hash ở `head` về genesis rồi replay theo thứ tự tăng dần, ghi nhận kết quả **trước khi retry** rồi mới thử gửi lại cùng `operationId`.

---

## 2. Kết quả thử nghiệm tại ba điểm dừng và ca mất head

| Kịch bản mất host                                                                                | Quan sát phía client trước crash    | Quan sát **sau restore, trước retry**                                                                                                                   | Số dispatch trước retry (`grant_2` / `KB`)                                      | Hành vi khi retry cùng `operationId` (`op_reduce_A_K_001`)                                           | Kết quả cuối sau retry (`floor` / trạng thái / `grant_2` / `KB`)                            |
| ------------------------------------------------------------------------------------------------ | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **1. Sau intent DB, trước ghi object** (`after_intent`)                                          | Client chưa nhận thành công (crash) | `snap_S0` cũ (`policyVersion = 1`), `head.seq = 0`, `A:K` vẫn `active`, `floor = 0`                                                                     | Readiness mở vì chuỗi `head.seq=0` hợp lệ (chưa có marker R17)                  | Owner gửi lại cùng `operationId` → ghi object `seq=1`, công bố `head.seq=1`, chốt DB                 | `floor = 2`, `A:K` `active` (chỉ còn `grant_1`), `grant_2 = 0`, `KB = 1`                    |
| **2. Sau ghi object, trước công bố head** (`after_object`)                                       | Client chưa nhận thành công (crash) | Object `seq=1` tồn tại rời ngoài `head` (`head.seq = 0`); theo R17 **chưa có hiệu lực qua thảm họa**; `A:K` ở `floor = 0`                               | Readiness mở tại `head.seq = 0` (object rời chưa công bố)                       | Retry cùng `operationId` dùng lại object cùng hash khi head chưa đổi và công bố một lần              | `floor = 2`, `A:K` `active`, `grant_2 = 0`, `KB = 1` (1 hiệu lực nghiệp vụ)                 |
| **3. Sau công bố head, trước HTTP response** (`after_head`)                                      | Client mất response (chưa nhận ack) | Restore đối chiếu `head.seq=1` (`minPolicyVersion = 2`) > `snap_S0` (`policyVersion = 1`) → khóa **`A:K` vào `review_required`** trước khi mở readiness | **`grant_2 = 0`** (bị khóa), `grant_1 = 0`, **`KB = 1`** (tiếp tục bình thường) | Retry cùng `operationId` nhận dạng marker đã công bố → **giữ nguyên `floor = 2`** (không tăng lên 3) | `floor = 2`, `A:K` vẫn `review_required` (chờ xác nhận bản mới >2), `grant_2 = 0`, `KB = 1` |
| **4. Thiếu `head.json` hoặc thiếu object trong chuỗi** (`missing_object_seq_1` / `missing_head`) | `—`                                 | Restore phát hiện đứt chuỗi (`missing_object_seq_1` hoặc `missing_head`) → **`readiness = false`**, egress tắt                                          | **`grant_2 = 0`**, **`KB = 0`** (chặn toàn bộ traffic)                          | Khôi phục đủ object `seq=1` + `head.json` và chạy lại `restoreAndVerifyReadiness()`                  | `readiness = true`, `A:K` vào `review_required` (`grant_2 = 0`), **`KB = 1`**               |

---

**Ca hồi quy sau review.** A để lại object ở seq 1 sau barrier `after_object`. Trước sửa, B gặp `Conditional PutObject conflict at seq=1` (exit 1). Với object định danh bằng hash, B công bố marker ở seq 1. Restore chỉ khóa B. A gửi lại cùng operation ID và công bố ở seq 2. Restore tiếp theo áp đúng hai floor, mỗi floor bằng 2 và cả hai grant cũ đều có 0 dispatch. Mở lại journal đã mất head vẫn giữ readiness đóng.

## 3. Điều kiện loại kho lưu trữ ứng viên & bàn giao cho các mốc sau

### 3.1. Điều kiện loại kho ứng viên (G3)

Một kho lưu trữ journal (object store / KV / bucket) **bị LOẠI** nếu thiếu bất kỳ điều kiện nào sau đây:

1. **Không có Conditional Write (`If-Match` ETag / `If-None-Match`) trên `head`:** Có nguy cơ ghi đè mất marker hoặc công bố lệch thứ tự khi writer restart/retry.
2. **Thiếu tính bất biến hoặc tách quyền ghi/xóa:** Role chạy app chỉ được phép append object và CAS `head`; không được có quyền ghi đè/xóa lịch sử object hoặc xóa `head` (quyền lifecycle/dọn dẹp tách riêng cho Ops).
3. **Không chứng minh được tính liên tục từ `head` về genesis (ví dụ chỉ đọc danh sách eventual-consistent mà không xác minh chuỗi `seq` + `prevHash`):** Không phát hiện được object bị thiếu giữa chừng trước khi mở readiness.

**Kết luận cho G3:** AWS S3 (`ap-southeast-1`) hỗ trợ S3 Conditional Writes (`If-Match` / `If-None-Match` trên `PutObject` của `head.json`) và Object Lock / Versioning, đáp ứng mô hình trong spike này nếu tách bucket policy app vs Ops. Cần xác minh conditional write thật trên S3 khi dựng môi trường lab T1-3/T7-1. T1-3 cần thêm ca hai writer tranh head và retry cùng ID với payload khác. Quy tắc lifecycle phải giữ object còn được chuỗi và checkpoint tham chiếu, kể cả khi dọn object rời.

### 3.2. Dấu vết AC và yêu cầu bàn giao cho L6 (`T6-4`)

- **Bằng chứng L0 cho `AC-015-04`, `AC-015-06`, `AC-015-02` (mức fixture/harness):**
  - `AC-015-04` (floor & isolation): Ca 3 chứng minh `A:K` (`policyVersion = 1 < floor = 2`) vào `review_required` với `0` dispatch cho `grant_2`, trong khi `B:KB` giữ nguyên quyền (`1` dispatch).
  - `AC-015-06` (ba điểm R17): Ca 1–3 chứng minh hai điểm đầu owner gửi lại cùng `operationId` cho 1 hiệu lực tại `floor = 2`, điểm cuối áp marker dù mất response.
  - `AC-015-02` (âm): Ca 4 chứng minh thiếu `head` hoặc thiếu object trong chuỗi giữ `readiness = false` và `0` egress.
- **Yêu cầu bàn giao sang L6 (`T6-4`) cho `AC-015-05`:**
  - L6 phải kiểm thử trên API owner thật (`replaceKeyPolicy`, `replaceAlias`, `deleteAlias`) rằng khi `A:K` đang `review_required` ở `floor = 2`: (a) gửi cấu hình không hợp lệ không mở khóa; (b) chỉ gửi policy đầy đủ hợp lệ mới cấp `policyVersion >= 3` (`> max(floor, dbVersion)`) mới mở khóa `A:K`; (c) alias mới tạo cùng tên với alias đã xóa mang ID mới và không nhận grant cũ.

---

## 4. Điểm dừng bàn giao T0-4

```text
Task / FR / AC: T0-4 · FR-006, FR-007, FR-015, liên quan FR-014 (mức fixture cho AC-015-02, AC-015-04, AC-015-06; bàn giao AC-015-05 cho L6)
Baseline Rouca, version fixture hoặc commit nguồn: HEAD 251acf60e24b13e635c2ff8c45fe03e25a4fff1b · harness cô lập T0-4 (snap_S0, op_reduce_A_K_001, floor=2)
Bước cuối đã kiểm chứng / trạng thái: Chạy journal-restore-harness.mjs qua đủ 3 barrier R17 và ca mất/đứt chuỗi head · VERIFIED trên harness cục bộ.
Lệnh đã chạy / cwd / exit code:
  1) node docs/review/l0/T0-4/journal-restore-harness.mjs | cwd: D:\orca+9router\rouca | exit 0
Ca dương, ca âm / kết quả kỳ vọng và thực tế / file bằng chứng:
  - Barrier 1 (after_intent) & Barrier 2 (after_object): client mất ack, restore về floor=0, retry cùng opId hội tụ đúng 1 lần tại floor=2, grant_2=0 dispatch, KB=1 dispatch.
  - Barrier 3 (after_head): restore đặt A:K -> review_required (floor=2) trước readiness, grant_2=0 dispatch, KB=1 dispatch, retry giữ floor=2.
  - Missing head / broken chain: readiness=false, 0 dispatch cả K lẫn KB; khôi phục chuỗi mở lại đúng B và khóa K.
  - File bằng chứng: docs/review/l0/T0-4/report.md, docs/review/l0/T0-4/journal-restore-harness.mjs.
Cổng / đề nghị / người quyết định / nguồn duyệt nếu có:
  - G3 (phần journal/head): Duyệt giao thức hash-chained objects + CAS head và yêu cầu conditional write + tách quyền app/Ops cho kho journal (S3 ap-southeast-1).
  - Người quyết định: Chủ dự án (Ops trình bằng chứng). Nguồn duyệt: chưa có.
Sai lệch, rủi ro hoặc phần cần kiểm tay:
  - Harness mô phỏng trên filesystem cục bộ; cần kiểm chứng S3 Conditional Put (`If-Match`) và policy IAM thực tế khi vào T1-3/T7-1.
  - AC-015-05 (xác nhận lại policy version > floor qua owner API) chưa có API ở L0, bàn giao cho T6-4.
Bước đầu tiên cho phiên sau / đầu vào / kết quả cần nhìn thấy:
  - Khi G3 duyệt phần journal và T1-1/T1-2 hoàn thành: triển khai T1-3 (`restriction.reconcile.v1` + kiểm chuỗi startup trước readiness) trên PostgreSQL thật + kho journal.
```
