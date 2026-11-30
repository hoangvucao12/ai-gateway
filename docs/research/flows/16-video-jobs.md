# Tạo và thăm dò job video

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Luồng create và poll giữ quan hệ với account upstream. Gateway chuyển request tạo và đọc trạng thái từ adapter.

## Actor và điều kiện trước

SDK có gateway key và quyền model. Với adapter có credential, client nên giữ `x-connection-id` trả về khi tạo để đọc job.

## Luồng thành công

1. POST `/v1/videos/generations`, `/edits` hoặc `/extensions` đọc JSON hoặc payload chuyển tiếp. Handler xác thực key và model, áp policy theo model đã resolve, chuẩn hóa tên model khi chuyển tiếp JSON.
2. Create chọn account ưu tiên nếu được yêu cầu hoặc xử lý nhánh no-auth. Trả response adapter và thêm header connection với nhánh có credential.
3. GET `/v1/videos/{id}` tìm provider/account phù hợp, refresh nếu cần và hỏi upstream. Poll đi qua một account được chọn. Handler không lặp đổi account ở poll.

## Luồng lỗi

- Provider/model không hỗ trợ hoặc combo trả 400. Policy restricted từ chối payload không phân giải được model. Thiếu connection có nhánh 400.
- Create chỉ xoay account cho tập status được giới hạn và quyết định fallback hợp lệ. Poll lỗi trả response và cập nhật trạng thái account.

## Tác động dữ liệu

- Video job do upstream sở hữu. ID và connection header nối hai request. `idempotency-key` được đưa vào core ở nhánh credential. Nhánh no-auth truyền null. Không thấy bảng local dedup hay webhook/poller chung.
- Health/cooldown và credential có thể đổi. Request tạo, log account và lần poll sau là các hoạt động riêng.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [generations/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/videos/generations/route.js) | POST create |
| [[id]/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/videos/%5Bid%5D/route.js) | GET poll |
| [handlers/videoGeneration.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/videoGeneration.js) | Idempotency input, binding và account rotation |
| [unit/xai-video-handler.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/xai-video-handler.test.js) | Fixture create/poll và lỗi |

## Kết quả kiểm chứng

Xem `xai-video-handler` ở bảng chạy chung. Chưa tạo video thật hoặc đo độ trễ job.

## Câu hỏi chưa giải quyết

Provider nào đảm bảo dedup khi cùng key được gửi tới account khác, và response poll được ràng buộc với key ban đầu ra sao? Cần xác minh theo contract.
