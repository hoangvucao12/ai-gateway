# Xuất và nhập cấu hình SQLite

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

API database xuất cấu hình thành JSON hoặc thay thế nhóm bảng cấu hình trong một transaction.

## Actor và điều kiện trước

Actor qua guard của route luôn bảo vệ. Handler áp thêm xác thực theo đường browser hoặc CLI tương ứng.

## Luồng thành công

1. GET `/api/settings/database` trả payload `exportDb`. POST nhận payload JSON và thông tin xác thực theo nhánh, gọi `importDb`.
2. Repo xóa và tái tạo các nhóm cấu hình trong transaction. Khóa cũ thiếu access có đường tương thích. Sau khi nhập, route tải settings và cập nhật proxy runtime nếu cần.

## Luồng lỗi

- Xác thực không đạt trả 401. Payload sai hoặc import lỗi đi qua catch. Nếu side effect sau commit lỗi, đánh giá tách với việc SQLite đã import.
- Lặp POST với cùng snapshot là thao tác import thay thế. Không thấy yêu cầu khóa idempotency.

## Tác động dữ liệu

- Phạm vi backup chính là settings, provider connections/nodes, proxy pools, keys, combos và kv theo code. File export có thể chứa credential. Usage có bảng riêng và có phạm vi khác.
- Transaction SQLite không bao trùm file ngoài hoặc proxy environment. Không sử dụng bản backup có dữ liệu thật trong kiểm chứng.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [database/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/settings/database/route.js) | Auth và GET/POST |
| [db/index.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/index.js) | Export fields và transaction import |
| [unit/key-access-migration.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/key-access-migration.test.js) | Fixture backup key access và malformed policy |

## Kết quả kiểm chứng

Xem `key-access-migration` đã chạy. Chưa thử restore toàn bộ cấu hình qua HTTP.

## Câu hỏi chưa giải quyết

Backup từng phiên bản có giữ đúng password/SSO, key và metadata custom provider khi thay SQLite engine không?
