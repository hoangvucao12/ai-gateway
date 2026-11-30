# Tạo embedding

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Endpoint embeddings dùng handler riêng và trả vector theo protocol OpenAI-compatible.

## Actor và điều kiện trước

SDK có quyền gọi model embedding và provider tương thích có connection hoặc đường không cần credential.

## Luồng thành công

1. `POST /v1/embeddings` nhận JSON `model` và `input`. Handler parse body, kiểm tra key, input, model và quyền. Chọn provider/connection trước khi gọi core embeddings.
2. Core gọi upstream và chuẩn hóa JSON. Handler ghi usage best effort nếu upstream trả số liệu. Nhánh account lỗi có thể chuyển connection.

## Luồng lỗi

- JSON/model/input sai trả 400, key sai trả 401, policy từ chối trả 403. Thiếu credential có nhánh 400, hết account trả lỗi upstream hoặc 503.
- Client retry tạo lần xử lý mới trong handler đã đọc. Không thấy một giao dịch hoặc một job xử lý vector riêng.

## Tác động dữ liệu

- Input và vector được chuyển qua request. Connection health/cooldown và usage có thể thay đổi. SQLite usage ghi transaction thống kê độc lập với upstream. Không thấy cache vector hoặc webhook.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [embeddings/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/embeddings/route.js) | POST |
| [handlers/embeddings.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/embeddings.js) | Validation, route, usage và fallback |
| [unit/embeddingsCore.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/embeddingsCore.test.js) | Contract core |
| [unit/embedding-usage-persistence.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/embedding-usage-persistence.test.js) | Fixture lưu usage |
| [unit/embeddings.cloud.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/embeddings.cloud.test.js) | Test tham chiếu source cloud vắng |

## Kết quả kiểm chứng

Xem `embeddingsCore` và `embedding-usage-persistence`. Test cloud có source tham chiếu vắng trong checkout và nằm ngoài lệnh đã chạy.

## Câu hỏi chưa giải quyết

Provider nào trả usage đầy đủ khi input là batch và model nào cho mixed input? Kiểm tra adapter trước khi dùng một contract đồng nhất.
