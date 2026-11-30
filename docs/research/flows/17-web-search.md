# Tìm kiếm Web qua provider

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Gateway nhận query, giải provider hoặc combo tìm kiếm và trả dữ liệu adapter.

## Actor và điều kiện trước

SDK có quyền gateway và có model/provider hỗ trợ search. Một số adapter no-auth.

## Luồng thành công

1. POST `/v1/search` nhận `provider` hoặc `model` cùng `query`. Handler parse JSON, kiểm tra key và policy provider/combo.
2. Resolver kiểm tra capability search. Với combo, dùng đường orchestration tương ứng. Nhánh provider đơn chạy no-auth hoặc chọn, refresh và thử connection.
3. Core gửi query upstream và trả kết quả hoặc lỗi theo adapter.

## Luồng lỗi

- Thiếu query/provider, JSON sai, provider lạ hoặc thiếu capability trả 400. Key sai có nhánh 401, policy chặn có 403.
- Nếu hết account có thể trả lỗi đã gặp hoặc 503. Hạn mức/cooldown upstream ảnh hưởng lựa chọn tiếp theo.

## Tác động dữ liệu

- Query và kết quả đi qua HTTP. Có tác động health/credential ở nhánh account. Handler đã đọc không ghi trực tiếp usage repo hoặc lưu kết quả tìm kiếm trong SQLite. Cache và giới hạn thời gian có thể thuộc adapter.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [search/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/search/route.js) | Entrypoint search |
| [handlers/search.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/search.js) | Query, key, combo, capability và account |
| [unit/xquik-search-provider.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/xquik-search-provider.test.js) | Test adapter xQuik |
| [unit/model-select-noauth-search.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/model-select-noauth-search.test.js) | UI chọn nguồn no-auth |

## Kết quả kiểm chứng

Suite UI no-auth pass trong nhóm chính. `xquik-search-provider` pass 6 ca trong nhóm bổ sung, gồm từ chối query type sai và chuẩn hóa kết quả fixture.

## Câu hỏi chưa giải quyết

Schema kết quả giữa các adapter được thống nhất đến mức nào, và adapter nào phát sinh chi phí theo query?
