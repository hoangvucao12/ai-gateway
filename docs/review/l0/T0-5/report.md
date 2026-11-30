# Hồ sơ T0-5 · Đo proxy SSE, ranh giới R09 và trần hủy R15 (G3 & T3-3)

**Trạng thái bằng chứng:** `VERIFIED` (trên lab loopback `client -> reverse proxy -> test gateway -> mock upstream` bằng [`proxy-sse-harness.mjs`](proxy-sse-harness.mjs)). **Chờ duyệt G3** cấu hình proxy không buffer cho hạ tầng Pilot và bàn giao đầu vào `T3-3`.

**Ngữ cảnh kiểm chứng:**

- Repo Rouca: `HEAD` `251acf60e24b13e635c2ff8c45fe03e25a4fff1b` · Node `24.15.0`.
- Kiến trúc thử nghiệm: `client (node:http)` → `reverse proxy (node:http)` → `test gateway (node:http + R07 abort registry + R09 pre-delta buffer 16 KiB)` → `mock upstream (node:http)`, hai key tổng hợp `K1`/`K2`, đồng hồ đơn điệu chung `performance.now()`.
- Lưu ý môi trường: Không dùng proxy ngoài (Nginx/Caddy) trong harness mà mô phỏng trực tiếp hai cấu hình proxy trên `node:http` loopback (`proxy_unbuffered` vs `proxy_buffered` 32 KiB / 300 ms); trên Pilot thật (Nginx/Caddy ở `T3-3`/`T7-1`) phải tái xác nhận cờ tắt buffer tương đương (`X-Accel-Buffering: no`, `proxy_buffering off`, `flush_interval -1`).
- Người thực hiện: Agent (L0 spike) · Người duyệt G3 đề xuất: Chủ dự án (Ops trình số đo).

---

## 1. Cấu hình thử nghiệm & so sánh Buffering / Backpressure (client đọc chậm)

- **Tải thử nghiệm client chậm (`slow-flood`):** Upstream gửi 40 chunk SSE (~2 KiB mỗi chunk, tổng **85,884 bytes**), client tạm dừng `readDelayMs = 8 ms` mỗi lần nhận `data` để tạo backpressure.
- **Kết quả đo:**

| Cấu hình proxy                                                                          | Tổng bytes nhận | Thời gian hoàn tất (`elapsedMs`) | Đỉnh buffer Gateway (`peakGwBufB`) | Đỉnh buffer Proxy (`peakProxyBufB`) | Đánh giá backpressure & ranh giới SSE                                                                              |
| --------------------------------------------------------------------------------------- | --------------: | -------------------------------: | ---------------------------------: | ----------------------------------: | ------------------------------------------------------------------------------------------------------------------ |
| `direct` (không qua proxy)                                                              |        85,884 B |                       `529.7 ms` |                              192 B |                                 0 B | Client chậm tạo điều kiện đối chứng cho số byte và thời gian nhận.                                                 |
| **`proxy_unbuffered`** (`flushHeaders()` + `pause/resume`, gửi `X-Accel-Buffering: no`) |        85,884 B |                       `603.4 ms` |                              192 B |                             **0 B** | **Đạt.** Nhận đủ byte và không tích lũy trong bộ đệm phản hồi do harness đo. Số đo 0 B chỉ áp dụng cho bộ đệm này. |
| **`proxy_buffered` (BỊ LOẠI)** (ngưỡng 32 KiB / giữ tối đa 300 ms)                      |        85,884 B |                        `48.7 ms` |                              192 B |                        **34,352 B** | **LOẠI.** Harness mô phỏng giữ rồi xả gộp dữ liệu. Kết quả chỉ phản ánh bộ đệm phản hồi của proxy mô phỏng.        |

---

## 2. Kết quả các kịch bản ranh giới R09, thành công rỗng và ngắt kết nối

| Kịch bản                         | Điểm lỗi / sự kiện                                                                                  | Kết quả quan sát trên client & mock                                                               |          Số dispatch `K1` | Số abort mock `K1` | Đạt yêu cầu R09/R08?                      |
| -------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------: | -----------------: | ----------------------------------------- |
| `r-err-hdr` (Chat opt-in retry)  | Upstream ngắt ngay sau header `200`, trước event mở                                                 | Attempt 1 bỏ qua không phát header/event; Attempt 2 gửi `Recovered_Attempt_2` sạch                |                         2 |                  0 | **Đạt** (0 trộn event)                    |
| `r-err-open` (Chat opt-in retry) | Upstream gửi `role: "assistant"` (nằm trong pre-delta buffer 16 KiB) rồi ngắt                       | Event mở của Attempt 1 bị hủy trong buffer (`pre_delta_retry_discard`); client chỉ nhận Attempt 2 |                         2 |                  0 | **Đạt** (0 trộn event)                    |
| `r-err-text`                     | Upstream ngắt sau byte text đầu (`FirstTextByte`)                                                   | Client nhận `FirstTextByte` + frame lỗi `upstream_stream_error`, **không** có `[DONE]` giả        | **1** (0 retry sau delta) |                  0 | **Đạt**                                   |
| `r-err-tool`                     | Upstream ngắt sau byte tool delta đầu (`tool_calls`)                                                | Client nhận tool chunk + frame lỗi `upstream_stream_error`, **không** có `[DONE]` giả             | **1** (0 retry sau delta) |                  0 | **Đạt**                                   |
| `r-empty`                        | Thành công rỗng (opening + `finish_reason: "stop"` + `[DONE]`, 0 text/tool byte)                    | Gateway xả đúng 1 chuỗi kết thúc khi stream upstream đóng                                         |                         1 |                  0 | **Đạt**                                   |
| `r-disc-pre`                     | Client ngắt kết nối khi đang chờ I/O (`hang-io`)                                                    | Proxy + Gateway truyền `AbortController.abort()`, mock nhận socket close                          |                         1 |                  1 | **Đạt** (xem phát hiện lỗi proxy ở mục 4) |
| `r-disc-post`                    | Client ngắt kết nối sau khi nhận frame nội dung đầu và tổng byte đạt ngưỡng 50 (`hold-after-delta`) | Gateway ngừng chuyển tiếp và abort upstream, `0` dispatch mới                                     |                         1 |                  1 | **Đạt**                                   |

---

## 3. Số liệu Revoke `K1` (chờ I/O & sau delta) với `K2` chạy đồng thời

**Công thức:** Mỗi lượt đo `stopForwardLatencyMs = gatewayStopForwardAt - revokeReceivedAt`, `sendAbortLatencyMs = gatewaySendAbortAt - revokeReceivedAt`, `turnMaxMs = max(stopForward, sendAbort)`. `p95` lấy theo thứ tự tăng dần tại vị trí `ceil(0.95 × N)` (đếm từ 1). Trần bắt buộc: `max ≤ 5,000 ms`; mục tiêu thử: `p95 ≤ 1,000 ms`.

| Cấu hình mô phỏng  | Số mẫu | Dừng phát max / p95 (ms) | Gửi abort max / p95 (ms) | K2 nhận nội dung tiếp và có terminal | Frame text/tool của K1 sau revoke | Frame lỗi hủy của K1 sau revoke |
| ------------------ | -----: | -----------------------: | -----------------------: | -----------------------------------: | --------------------------------: | ------------------------------: |
| `proxy_unbuffered` |     30 |            0.077 / 0.046 |            0.544 / 0.539 |                                30/30 |                                 0 |                              15 |
| `proxy_buffered`   |     10 |            0.038 / 0.038 |            0.669 / 0.669 |                                 5/10 |             2 (196 byte cả frame) |                               5 |

Client ghi loại, thời điểm và byte của từng frame SSE hoàn chỉnh. Frame text/tool, lỗi hủy và terminal được đếm riêng. Mỗi lượt thử lại K1 qua HTTP nhận 401, với 0 dispatch mới. Kết quả thay đổi theo lịch I/O. Số liệu trên là một lượt chạy lab. Chế độ không buffer là ứng viên để đem chạy trên proxy thực.

### Trích timeline lượt đo ban đầu (cùng đồng hồ `performance.now()`, ms)

| `runId`                                       | `keyId` | `attempt` | `proxyConfig`      | `eventType`                          | `timestampMs` | `bytes` |
| --------------------------------------------- | ------- | --------: | ------------------ | ------------------------------------ | ------------: | ------: |
| `r-err-open`                                  | `K1`    |         1 | `proxy_unbuffered` | `pre_delta_retry_discard`            |       116.189 |       0 |
| `r-err-open`                                  | `K1`    |         2 | `proxy_unbuffered` | `gateway_flush_open`                 |       118.704 |      95 |
| `r-err-open`                                  | `K1`    |         2 | `proxy_unbuffered` | `gateway_forward_delta`              |       118.714 |     108 |
| `rev-proxy_unbuffered-0` (`hang-io`)          | `K1`    |         0 | `gateway`          | `revoke_received`                    |      1657.609 |       0 |
| `rev-proxy_unbuffered-0` (`hang-io`)          | `K1`    |         1 | `proxy_unbuffered` | `gateway_stop_forward` (`+0.052 ms`) |      1657.661 |       0 |
| `rev-proxy_unbuffered-0` (`hang-io`)          | `K1`    |         1 | `proxy_unbuffered` | `gateway_send_abort` (`+0.535 ms`)   |      1658.144 |       0 |
| `rev-proxy_unbuffered-0` (`hang-io`)          | `K1`    |         1 | `mock`             | `mock_abort_received` (`+1.306 ms`)  |      1658.915 |       0 |
| `rev-proxy_unbuffered-1` (`hold-after-delta`) | `K1`    |         1 | `proxy_unbuffered` | `gateway_flush_open`                 |      1868.371 |      93 |
| `rev-proxy_unbuffered-1` (`hold-after-delta`) | `K1`    |         1 | `proxy_unbuffered` | `gateway_forward_delta`              |      1868.375 |      97 |
| `rev-proxy_unbuffered-1` (`hold-after-delta`) | `K1`    |         0 | `gateway`          | `revoke_received`                    |      1868.894 |       0 |
| `rev-proxy_unbuffered-1` (`hold-after-delta`) | `K1`    |         1 | `proxy_unbuffered` | `gateway_stop_forward` (`+0.011 ms`) |      1868.905 |       0 |
| `rev-proxy_unbuffered-1` (`hold-after-delta`) | `K1`    |         1 | `proxy_unbuffered` | `gateway_send_abort` (`+0.397 ms`)   |      1869.291 |       0 |
| `rev-proxy_unbuffered-1` (`hold-after-delta`) | `K1`    |         1 | `mock`             | `mock_abort_received` (`+0.899 ms`)  |      1869.793 |       0 |

---

Runner hiện in thêm `client_text`, `client_tool`, `client_abort_error` và `client_done` cùng các mốc gateway/mock.

## 4. Phát hiện kỹ thuật quan trọng bàn giao cho T3-3 & T7-1

1. **Bẫy listener ngắt kết nối trước response headers ở proxy:** Trong lần chạy thử đầu tiên của spike này, proxy gắn `res.on("close")` _bên trong_ callback `(upRes) => ...`. Khi client ngắt kết nối trong pha `hang-io` (lúc mock chưa gửi header), callback chưa chạy khiến `upReq` bị treo và mock không nhận abort (`1/2` abort). Khi chuyển `res.on("close", () => { if (!upCompleted) upReq.destroy(); })` ra ngay lúc nhận request ở proxy, cả hai ca disconnect đều abort mock (`2/2`). Đây là checklist bắt buộc cho adapter/reverse proxy ở `T3-3` và `T7-1`.
2. **Xả buffer proxy sau revoke:** Dù gateway dừng forward trong `<0.1 ms` và gửi abort trong `<0.7 ms`, các byte đã đẩy vào socket trước mốc revoke vẫn có thể tới client nếu proxy hoặc kernel TCP buffer giữ chúng. Do đó bắt buộc tắt response buffering ở reverse proxy (`proxy_buffering off`, `X-Accel-Buffering: no`) và giới hạn kích thước buffer ở `T3-3`/`T7-1`.
3. **Không dùng số lab làm cam kết Pilot:** Độ trễ `<1 ms` trong lab phản ánh loopback cùng máy; mạng thật qua TLS + upstream thực tế (đặc biệt TLS close/TCP FIN) cần đo lại trên VPS/staging trong `T3-3` và `T7-1` để kiểm chứng trần 5 giây và p95 1 giây.

---

## 5. Điểm dừng bàn giao T0-5

```text
Task / FR / AC: T0-5 · FR-006, FR-008, FR-009, liên quan FR-010 (chuẩn bị cho AC-006-03, AC-008-04, AC-009-05 ở T3-3/L4)
Baseline Rouca, version fixture hoặc commit nguồn: HEAD 251acf60e24b13e635c2ff8c45fe03e25a4fff1b · harness loopback Node 24.15.0 (proxy-sse-harness.mjs)
Bước cuối đã kiểm chứng / trạng thái: Chạy proxy-sse-harness.mjs cho cả direct, proxy_unbuffered (30 mẫu revoke) và proxy_buffered (10 mẫu revoke), 4 điểm lỗi R09, empty success, slow client và 2 ca disconnect · VERIFIED ở mức lab loopback.
Lệnh đã chạy / cwd / exit code:
  1) node docs/review/l0/T0-5/proxy-sse-harness.mjs (BypassSandbox cho loopback TCP) | cwd: D:\orca+9router\rouca | exit 0
Ca dương, ca âm / kết quả kỳ vọng và thực tế / file bằng chứng:
  - proxy_unbuffered (N=30): max 0.544 ms, p95 0.539 ms, K2 tiếp tục 30/30, K1 có 0 frame nội dung sau revoke và 15 frame lỗi hủy, 0 dispatch mới.
  - proxy_buffered (N=10): bộ đệm đo được 34,352 B, K2 tiếp tục 5/10 và K1 nhận 2 frame nội dung sau revoke trong lượt ghi nhận.
  - R09 4 mốc lỗi + empty success + 2 ca disconnect (trước/sau delta): đạt 100%, 0 trộn completion, 0 [DONE] giả.
  - File bằng chứng: docs/review/l0/T0-5/report.md, docs/review/l0/T0-5/proxy-sse-harness.mjs.
Cổng / đề nghị / người quyết định / nguồn duyệt nếu có:
  - G3 (phần transport/proxy) & đầu vào T3-3: Duyệt chính sách proxy bắt buộc unbuffered (proxy_buffering off / X-Accel-Buffering: no), bounded pre-delta buffer (R09), và hủy ngay không delay.
  - Người quyết định: Chủ dự án (Ops + Transport trình số đo). Nguồn duyệt: chưa có.
Sai lệch, rủi ro hoặc phần cần kiểm tay:
  - Lab dùng reverse proxy Node HTTP loopback chứ chưa chạy qua Nginx/Caddy + TLS thật trên VPS Singapore; cần đo lại tại T3-3 và T7-1.
Bước đầu tiên cho phiên sau / đầu vào / kết quả cần nhìn thấy:
  - Khi G3 duyệt transport/proxy và sau T3-2: triển khai cổng hủy SSE + proxy thật trong T3-3 và kiểm lại AC-006-03 trên Chat/Messages/Responses ở T3-3/T4-4.
```
