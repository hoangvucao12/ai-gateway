# Cấp, giới hạn và thu hồi virtual key

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Gateway key xác thực SDK/CLI và có policy truy cập model. Credential này thuộc instance và có thể quản lý từ dashboard.

## Actor và điều kiện trước

Người quản trị dùng session dashboard hoặc caller CLI được guard chấp nhận. SDK dùng gateway key trong header được endpoint hỗ trợ.

## Luồng thành công

1. `POST /api/keys` nhận `{name}`, lấy machine ID ở server và tạo key active, policy unrestricted. HTTP 201 trả thông tin key mới. GET list và GET theo ID đọc record.
2. `PUT /api/keys/{id}` nhận `isActive` và/hoặc `access` gồm `restricted` và `allow`. Validator chuẩn hóa policy. `DELETE` xóa row.
3. Ở inference, bước xác thực key active tách khỏi kiểm tra policy. Chat và listing dùng cùng dữ liệu policy để kiểm tra model/alias/combo. Combo được phép có thể cấp quyền tới thành viên của nó. Model bổ sung bởi capacity adapter được lọc ở bước riêng.

## Luồng lỗi

- Thiếu tên hoặc policy sai trả 400, key ID không có trả 404. Key bị vô hiệu hoặc đã xóa bị từ chối khi đường xác thực yêu cầu key. Key hợp lệ nhưng target bị cấm trả 403.
- Bảng schema và handler có thể trả 500 nếu parse/ghi lỗi. Gửi lại POST tạo key khác, handler không nhận idempotency key.

## Tác động dữ liệu

- `apiKeys` có key, ID, machine ID, trạng thái active và hai cột policy. Key được tra theo giá trị có thể đọc lại. PUT đọc–merge–ghi trong transaction, DELETE một statement.
- Không thấy cache key trong repository. Việc thu hồi áp dụng cho lần kiểm tra kế tiếp. Handler stream đang chạy có thể đã vượt bước xác thực.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [keys/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/keys/route.js) | GET/POST và trạng thái 201 |
| [[id]/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/keys/%5Bid%5D/route.js) | PUT policy và DELETE |
| [repos/apiKeysRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/apiKeysRepo.js) | Xác thực theo row và transaction |
| [services/keyAccess.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/services/keyAccess.js) | Model/combo, policy listing và từ chối |
| [utils/keyAccess.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/shared/utils/keyAccess.js) | Validator cấu hình policy |
| [unit/key-access-handlers.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/key-access-handlers.test.js) | Kịch bản allow/deny theo handler |
| [unit/key-access-migration.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/key-access-migration.test.js) | Tương thích dữ liệu cũ và backup |

## Kết quả kiểm chứng

Xem smoke HTTP tạo/vô hiệu key và test `key-access*`. Đây là đối chiếu với dữ liệu synthetic trên bản sao của source.

## Câu hỏi chưa giải quyết

Policy có bao phủ đều endpoint mở rộng như query status video và catalog phiên bản khác không? Cần đối chiếu theo từng route.
