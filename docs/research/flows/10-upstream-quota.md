# Đọc quota upstream và refresh theo lịch

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Quota dashboard hỏi provider về hạn mức của một connection. Job auto-ping và refresh token có lịch và mục đích riêng.

## Actor và điều kiện trước

Người quản trị đọc quota theo connection ID. Job bootstrap chỉ xử lý cấu hình/connection đủ điều kiện.

## Luồng thành công

1. `GET /api/usage/{connectionId}` đọc connection và tùy chọn `force=1`. Handler lập cấu hình proxy, refresh OAuth nếu cần rồi gọi `getUsageForProvider`. Dispatcher chọn adapter theo provider.
2. Khi kết quả báo auth đã hết hạn, route có thể force-refresh và lấy lại quota một lần cho OAuth. Provider-specific result trả về UI, có quota/reset hoặc thông báo tùy adapter.
3. `quotaAutoPing` đọc settings, chọn connection và thời điểm đủ điều kiện. Nó ghi dấu thời gian và xử lý cooldown theo kết quả. Job refresh tập trung vào token gần hết hạn.

## Luồng lỗi

- Connection không có trả 404. Refresh lần đầu thất bại trả 401. Lỗi force-refresh trong lần thử lại được log, còn catch bên ngoài trả 500.
- Adapter có thể trả message hoặc số liệu giới hạn thay cho HTTP error. `force` là tùy chọn truyền xuống adapter, hiệu quả cache phụ thuộc adapter. Không suy ra mọi provider đều hỗ trợ cùng độ chính xác.

## Tác động dữ liệu

- Có thể ghi credential/expiry và metadata auto-ping vào `providerConnections`. Đọc quota và gọi upstream nằm ngoài transaction. Jobs chạy cùng tiến trình, dùng guard chống chồng tick và timer.
- Upstream quota được đọc qua request/response. Chưa thấy webhook cập nhật chung. Các action reset riêng theo provider cần đánh giá riêng do có side effect với hạn mức upstream.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [[connectionId]/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/usage/%5BconnectionId%5D/route.js) | GET, force và retry auth |
| [services/usage.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/services/usage.js) | Dispatcher quota |
| [services/quotaAutoPing.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/shared/services/quotaAutoPing.js) | Lịch, cooldown và ping |
| [services/backgroundTokenRefresh.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/services/backgroundTokenRefresh.js) | Job refresh |
| [unit/gateway-quota-usage.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/gateway-quota-usage.test.js) | Kết quả quota fixture |
| [unit/quota-auto-ping.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/quota-auto-ping.test.js) | Tick và ca lỗi |

## Kết quả kiểm chứng

Xem suite `gateway-quota-usage` và `quota-auto-ping` trong bảng chung. Các test dùng fixture hoặc mock. Chưa gọi reset/quota của tài khoản thật.

## Câu hỏi chưa giải quyết

Provider nào có cache, TTL, và cửa sổ reset đáng tin cậy? Cần đối chiếu từng adapter khi dashboard cần hiển thị dữ liệu gần thời gian thực.
