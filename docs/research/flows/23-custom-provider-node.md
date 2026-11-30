# Đăng ký, kiểm tra và xóa custom provider node

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Custom node mô tả URL và giao thức, connection lưu credential riêng. Đổi node lan sang metadata các connection.

## Actor và điều kiện trước

Actor quản trị có endpoint tương thích OpenAI, Anthropic hoặc embedding. Kiểm tra thực sự gửi request tới hệ thống ngoài khi được gọi.

## Luồng thành công

1. POST `/api/provider-nodes` nhận `name`, `prefix`, `type`, `apiType`, `baseUrl`, áp điều kiện theo loại rồi trả `{node}` 201. API validate riêng nhận URL, key, type và có thể dùng `modelId`.
2. Validate thử endpoint tương ứng. Ví dụ custom embedding gửi input ping và đọc dimension khi thành công. PUT node cập nhật record, rồi cập nhật metadata trong các connection liên quan.
3. DELETE tìm node, xóa các connection dùng provider ID này, sau đó xóa node. Repository node cũng dọn custom model theo scope liên quan.

## Luồng lỗi

- Tên/prefix/giao thức thiếu hoặc sai trả 400. Validate URL không hợp lệ trả 400. Một số lỗi upstream là HTTP 200 với `valid:false`. Node không thấy khi xóa trả 404.
- Validate dùng wrapper timeout 10 giây ở đường đã đọc. Lỗi cập nhật một connection có thể xảy ra sau khi node đã lưu.

## Tác động dữ liệu

- `providerNodes`, `providerConnections` và custom model trong `kv`. Cập nhật từng repository theo transaction riêng. Xóa connections rồi xóa node là hai thao tác, có thể thành công một phần.
- Request validate gửi credential upstream. Cache catalog ở luồng model có lifecycle riêng. Không thấy webhook sau khi xóa node.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [provider-nodes/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/provider-nodes/route.js) | POST create |
| [validate/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/provider-nodes/validate/route.js) | Validate và timeout |
| [[id]/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/provider-nodes/%5Bid%5D/route.js) | Lan truyền metadata và delete |
| [repos/nodesRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/nodesRepo.js) | Update/delete DB và custom model |
| [unit/compatible-provider-connections.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/compatible-provider-connections.test.js) | Fixture node và connection |

## Kết quả kiểm chứng

HTTP đã tạo node 201 và gọi inference qua node. Chưa chạy PUT/DELETE node hoặc endpoint validate trong smoke.

## Câu hỏi chưa giải quyết

Với nhiều connection, thứ tự cập nhật hoặc xóa có cần bảo đảm atomic khi một update thất bại?
