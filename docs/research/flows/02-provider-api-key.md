# Thêm, thử và thu hồi provider API key

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Dashboard lưu connection và kiểm tra upstream bằng hai thao tác độc lập. Custom node mô tả endpoint, connection giữ credential cụ thể.

## Actor và điều kiện trước

Người quản trị có quyền dashboard/API, có provider hợp lệ hoặc node tùy chỉnh đã tạo trước.

## Luồng thành công

1. Trang Providers gọi `POST /api/providers` với `provider`, `name`, `apiKey` và tùy chọn model, priority, proxy. Handler chuẩn hóa ID, kiểm tra kiểu provider, credential thay thế và proxy pool.
2. Node tương thích bổ sung base URL, prefix và metadata từ `providerNodes`. Repository tạo connection, gán priority, trả `{connection}` với HTTP 201 sau khi lọc trường credential.
3. `POST /api/providers/{id}/test` gọi dispatcher test. `PUT /api/providers/{id}` cập nhật trường được hỗ trợ. `DELETE` xóa connection và sắp lại priority trong repo.

## Luồng lỗi

- Thiếu tên/key hoặc cấu hình proxy sai trả 400. Node/connection được tham chiếu mà không tồn tại trả 404.
- Tên API key trùng trong cùng provider có thể trả 409. Nhánh overwrite tường minh trong route/repo cập nhật bản ghi khớp.
- Test upstream có thể trả `valid:false` trong JSON. Không suy ra kết nối upstream thành công chỉ từ HTTP 201 khi tạo hoặc HTTP 200 ở test. Lỗi tạo ngoài nhánh đã xử lý trả 500.

## Tác động dữ liệu

- `providerConnections` giữ các trường auth và JSON `data`. Tạo, merge và xóa theo ID dùng transaction riêng. Test upstream và kết quả ghi trạng thái diễn ra sau việc tạo connection.
- `providerNodes` và `proxyPools` là dữ liệu cấu hình liên quan. GET list và detail gọi response mapper. Các thao tác đã đọc không có webhook xóa credential ở phía provider.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [provider-nodes/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/provider-nodes/route.js) | Tạo node theo giao thức |
| [providers/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/providers/route.js) | POST, 201, 409 và proxy |
| [[id]/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/providers/%5Bid%5D/route.js) | GET/PUT/DELETE |
| [test/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/providers/%5Bid%5D/test/route.js) | Dispatcher và response test |
| [repos/connectionsRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/connectionsRepo.js) | Transaction và xử lý tên trùng |
| [lib/providerConnectionResponse.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/providerConnectionResponse.js) | Lọc credential |
| [unit/compatible-provider-connections.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/compatible-provider-connections.test.js) | OpenAI/Anthropic-compatible và nhiều connection |

## Kết quả kiểm chứng

Xem smoke với node OpenAI-compatible giả lập và kết quả suite `compatible-provider-connections` trong bảng chạy chung. Suite từng gặp lỗi dọn SQLite trên Windows.

## Câu hỏi chưa giải quyết

Những adapter nào thêm side effect trước khi test xong và liệu UI có rollback connection khi bước test thất bại? Cần đối chiếu từng form trước khi suy rộng.
