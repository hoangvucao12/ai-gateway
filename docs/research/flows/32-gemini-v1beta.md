# Gọi API Gemini qua v1beta

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

v1beta có lớp tương thích riêng. Có đường qua chat chung và đường Gemini native cho trường hợp handler chọn.

## Actor và điều kiện trước

Client Gemini dùng model/action phù hợp và key qua guard. Native forwarding yêu cầu connection Gemini phù hợp.

## Luồng thành công

1. POST `/v1beta/models/{path}` lấy model/action và parse input. Đường chuyển đổi dựng request cho `handleChat`, sau đó chuyển JSON hoặc SSE sang định dạng Gemini.
2. Nhánh native quy định xác thực và quyền theo model, chọn connection rồi forward thẳng upstream. GET `/v1beta/models` dựng response `{models}` bằng handler riêng.

## Luồng lỗi

- Input/model sai hoặc không có credential bị từ chối theo nhánh. Native forwarding có handling timeout, cancel 499 và lỗi upstream. Catch ở lớp ngoài trả response lỗi riêng.
- Model listing của v1beta là implementation riêng, nên cần kiểm tra chính sách lọc catalog tại route đó khi so với `/v1/models`.

## Tác động dữ liệu

- Nhánh chung dùng trạng thái và usage của chat. Nhánh native có lifecycle fetch riêng, nên cần xem tại route nếu cần ghi usage hoặc kiểm soát retry. Không có transaction chung qua call upstream.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [[...path]/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1beta/models/%5B...path%5D/route.js) | Dispatch, native auth, timeout, JSON và SSE conversions |
| [models/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1beta/models/route.js) | Response models của Gemini |
| [handlers/chat.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/chat.js) | Đường chat dùng chung |
| [translator/golden-response-stream.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/translator/golden-response-stream.test.js) | Fixture chuyển đổi SSE |

## Kết quả kiểm chứng

Đối chiếu tĩnh v1beta. Golden translator đã chạy ở cấp thành phần, smoke HTTP chỉ chạy Chat Completions.

## Câu hỏi chưa giải quyết

Nhánh nào đi thẳng upstream và tạo usage theo cách khác chat? Cần kiểm tra per route khi thống kê cross-protocol.
