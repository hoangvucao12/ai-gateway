# Lấy nội dung URL qua provider

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Fetch nhận URL và giao cho adapter có capability web fetch sau bước kiểm tra input và quyền.

## Actor và điều kiện trước

SDK có key/quyền phù hợp. URL phải qua kiểm tra của handler.

## Luồng thành công

1. POST `/v1/web/fetch` nhận `provider` hoặc `model` và `url`. Handler parse JSON và kiểm tra key. URL đi qua kiểm tra định dạng và policy URL.
2. Resolver kiểm tra quyền theo provider/combo và capability web fetch. Handler chọn connection, refresh nếu áp dụng, rồi gọi core và trả kết quả.

## Luồng lỗi

- JSON sai, thiếu trường, URL không hợp lệ hoặc provider thiếu khả năng fetch trả 400. Policy và xác thực có nhánh từ chối riêng.
- Credential không có hoặc upstream lỗi trả kết quả theo vòng chọn connection. Không coi thành công của bước URL validation là bằng chứng downstream đọc được nội dung.

## Tác động dữ liệu

- URL và nội dung đi qua adapter. Connection có thể đổi trạng thái health. Chưa thấy bảng lưu nội dung hoặc webhook ở handler. Các giới hạn khác phụ thuộc adapter.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [fetch/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/web/fetch/route.js) | Entrypoint fetch |
| [handlers/fetch.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/fetch.js) | Validation URL, policy và provider dispatch |
| [unit/jina-reader-fetch.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/jina-reader-fetch.test.js) | Fixture adapter fetch |

## Kết quả kiểm chứng

Xem `jina-reader-fetch` trong bảng chung. Chưa gửi URL thật qua HTTP gateway.

## Câu hỏi chưa giải quyết

Đầu ra content độ dài tối đa và phạm vi ghi request details thay đổi ra sao theo adapter?
