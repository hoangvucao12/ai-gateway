# Đếm token, compact và tương thích Ollama

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Các endpoint tương thích bổ sung thay đổi cách tạo hoặc bọc request. Đếm token có đường local độc lập.

## Actor và điều kiện trước

SDK có thể vào các route qua guard gateway theo chính sách của instance. Các đường compact và Ollama tiếp tục qua auth/policy của chat chung.

## Luồng thành công

1. POST `/v1/messages/count_tokens` parse JSON, cộng độ dài nội dung và trường liên quan rồi trả `{input_tokens}` theo xấp xỉ ký tự chia bốn.
2. POST `/v1/responses/compact` parse JSON, thêm `_compact:true`, dựng lại Request và gọi `handleChat`. Route Ollama `/api/chat` dưới nhóm v1 gọi chat rồi chuyển response qua `transformToOllama`.

## Luồng lỗi

- Count tokens trả 400 nếu JSON sai, giá trị token là ước tính từ code local. Compact đọc JSON trực tiếp trước khi gọi handler chung, do đó lỗi parse ở wrapper khác vị trí xử lý JSON của chat.
- Lỗi auth, routing và upstream ở compact/Ollama phụ thuộc handler chat và bước chuyển response.

## Tác động dữ liệu

- Count tokens chỉ tính trong request, không ghi usage hoặc gọi upstream. Compact/Ollama dùng đường inference chung với tác động theo executor. Không thấy cơ chế cache/dedup riêng ở wrapper.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [count_tokens/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/messages/count_tokens/route.js) | Thuật toán ước tính và response |
| [compact/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/responses/compact/route.js) | Đánh dấu compact |
| [chat/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/api/chat/route.js) | Đường Ollama wrapper |
| [unit/count-tokens.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/count-tokens.test.js) | Fixture plain text, tools và thinking |

## Kết quả kiểm chứng

Xem `count-tokens` trong bảng chạy bổ sung. Compact và Ollama wrapper được truy vết tĩnh.

## Câu hỏi chưa giải quyết

Client nào phụ thuộc tokenizer chính xác, và dữ liệu nào thay đổi sau bước compact theo từng adapter?
