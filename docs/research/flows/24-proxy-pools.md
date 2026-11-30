# Tạo, chọn và thu hồi proxy pool

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Proxy pool là cấu hình outbound có thể gắn với provider connection. Một số nhà cung cấp hỗ trợ deploy relay từ route quản trị.

## Actor và điều kiện trước

Actor quản trị cấu hình pool. Connection đã chọn pool hoặc proxy override sẽ ảnh hưởng upstream fetch.

## Luồng thành công

1. POST `/api/proxy-pools` chuẩn hóa trường tên, URL, `noProxy`, trạng thái và kiểu pool rồi trả 201. GET có thể kèm số connection đang tham chiếu.
2. Route test kiểm tra kết nối và metadata pool. Connection resolve pool ở đường outbound. Route cloud deploy có đường gọi API dịch vụ và trả endpoint relay tùy integration.
3. DELETE đọc pool và kiểm tra số connection còn dùng trước khi xóa.

## Luồng lỗi

- Thiếu URL/tên hoặc cấu hình sai có nhánh 400. ID không có trả 404. Xóa pool đang dùng trả 409 kèm `boundConnectionCount`. Lỗi service/DB có nhánh 500.
- Deploy relay có side effect ngoài và có thể thất bại sau khi dịch vụ ngoài tạo tài nguyên. Chưa thấy transaction phân tán hoặc webhook giữa pool và dịch vụ deploy.

## Tác động dữ liệu

- `proxyPools` giữ cấu hình. `providerConnections` giữ tham chiếu hoặc proxy override. Kiểm tra số binding và xóa là các phép gọi riêng trong route, cần kiểm tra race nếu thay binding đồng thời.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [proxy-pools/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/proxy-pools/route.js) | Create/filter và read references |
| [[id]/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/proxy-pools/%5Bid%5D/route.js) | Kiểm tra binding khi xóa |
| [test/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/proxy-pools/%5Bid%5D/test/route.js) | Probe |
| [repos/proxyPoolsRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/proxyPoolsRepo.js) | Lưu pool |
| [network/connectionProxy.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/network/connectionProxy.js) | Chọn cấu hình outbound |
| [cloudflare-deploy/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/proxy-pools/cloudflare-deploy/route.js) | Side effect deploy |
| [unit/proxy-pool-selection.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/proxy-pool-selection.test.js) | Fixture lựa chọn pool |

## Kết quả kiểm chứng

Xem `proxy-pool-selection`. Không deploy relay hay gọi proxy thật.

## Câu hỏi chưa giải quyết

Khi pool đổi, consumer nào đọc lập tức, consumer nào giữ cấu hình trên request/connection đang mở?
