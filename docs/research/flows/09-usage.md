# Ghi usage, request detail và cập nhật dashboard

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Usage tổng hợp và dữ liệu chi tiết đi theo hai đường ghi. Hạn mức upstream là luồng khác.

## Actor và điều kiện trước

SDK đã gửi một request inference. Người quản trị truy cập Usage để đọc số liệu qua API quản trị.

## Luồng thành công

1. Handler JSON trích usage từ response. Stream gom chunk usage, có thể ước lượng theo nội dung khi thiếu số đo hợp lệ. `saveUsageStats` chuẩn hóa rồi giao việc ghi cho usage repo.
2. `saveRequestUsage` tính chi phí từ bảng giá. Transaction ghi `usageHistory`, upsert `usageDaily` và tăng bộ đếm lifetime. Sau ghi có event nội bộ báo cập nhật.
3. Dashboard đọc stats, chart, history hoặc SSE usage. SSE có snapshot cache theo kết nối và cập nhật lại khi emitter phát sự kiện. Request details đi theo buffer và flush theo kích thước/thời gian.

## Luồng lỗi

- `period` không hỗ trợ trả 400. Lỗi đọc stats trả 500. Request thiếu usage hoặc không có token hữu ích có thể không tạo bản ghi qua helper.
- Ngắt stream giữa chừng có thể thiếu số liệu. Có nhánh hoàn tất ngay khi thấy event cuối để giảm mất usage nếu client ngắt khi chưa flush. Cần phân biệt shutdown, abort trước event cuối và thiếu usage từ upstream.
- Lỗi ghi có thể bị catch ở caller hoặc repo. `appendRequestLog` hiện là stub, các dòng recent log được dựng từ dữ liệu repo. UI hiển thị chi phí dựa vào bảng giá, giá trị 0 cũng có thể do thiếu giá.

## Tác động dữ liệu

- Usage transaction chỉ bao trùm ba thay đổi SQLite. Buffer details nằm ngoài transaction đó, có thể lên dashboard ở thời điểm khác. Cache ánh xạ connection có TTL. Pending và emitter thuộc process.
- History có model/provider/connection/key/endpoint và token. Không thấy khóa uniqueness dùng để chống ghi lặp cùng request trong bảng usage. Việc gộp trùng ở danh sách gần đây phục vụ hiển thị.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [chatCore/requestDetail.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/handlers/chatCore/requestDetail.js) | Extract và saveUsageStats |
| [utils/stream.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/utils/stream.js) | Thu usage, estimate và terminal event |
| [repos/usageRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/usageRepo.js) | Transaction, cache, event và logs |
| [repos/requestDetailsRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/requestDetailsRepo.js) | Buffer và flush |
| [stats/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/usage/stats/route.js) | Period và response |
| [stream/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/usage/stream/route.js) | SSE dashboard |
| [unit/usage-api-key-attribution.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/usage-api-key-attribution.test.js) | Attribution theo key |
| [unit/cached-token-usage.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/cached-token-usage.test.js) | Chuẩn hóa token và cost |

## Kết quả kiểm chứng

Xem smoke đọc usage sau request JSON và ca period sai. Hai suite usage dùng fixture. Chưa kiểm chứng mất usage qua stream bị hủy ở cấp HTTP.

## Câu hỏi chưa giải quyết

Tỷ lệ usage estimated/unknown và độ trễ ghi trước khi process tắt là bao nhiêu? Cần endpoint/process test để đo.
