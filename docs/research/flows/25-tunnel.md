# Mở, giám sát và đóng tunnel

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Cloudflare Tunnel/Tailscale là tính năng tùy chọn để truy cập instance. Quyền dashboard và quyền inference vẫn do guard kiểm tra.

## Actor và điều kiện trước

Actor qua local-only gate của API tunnel và có quyền quản trị. Cloudflare/Tailscale cần điều kiện mạng và tiến trình ngoài phù hợp.

## Luồng thành công

1. POST `/api/tunnel/enable` gọi manager. Cloudflare manager kiểm tra tunnel sống, tái sử dụng hoặc spawn process, đăng ký URL rồi ghi settings. Route chờ DNS warmup trước khi trả kết quả.
2. Initializer cấu hình watchdog và network monitor theo settings. Disable gọi manager dừng tunnel và cập nhật settings. Tailscale có route enable/disable riêng.

## Luồng lỗi

- Guard từ chối request không đạt điều kiện local-only. Lỗi spawn/đăng ký/probe có thể trả 500. Thất bại sau ghi settings có thể để lại trạng thái cần monitor xác minh.
- Enable có nhánh alreadyRunning khi probe hợp lệ. Retry/watchdog là process-level với guard/cooldown, không có một transaction cho hành động phía dịch vụ tunnel.

## Tác động dữ liệu

- `settings` giữ enable/URL. Manager giữ tiến trình, token hủy và reconnect state trong RAM. Có side effect outbound đăng ký public URL và daemon/child process.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [enable/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/tunnel/enable/route.js) | Enable và DNS wait |
| [disable/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/tunnel/disable/route.js) | Disable |
| [cloudflare/manager.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/tunnel/cloudflare/manager.js) | Spawn/register/reuse/health |
| [tailscale/manager.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/tunnel/tailscale/manager.js) | Quản lý Tailscale |
| [services/initializeApp.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/shared/services/initializeApp.js) | Watchdog |
| [src/dashboardGuard.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/dashboardGuard.js) | Local-only gate |
| [unit/tunnel-pid-ownership.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/tunnel-pid-ownership.test.js) | Fixture sở hữu PID |

## Kết quả kiểm chứng

Xem `tunnel-pid-ownership`. Chưa mở tunnel hay public endpoint.

## Câu hỏi chưa giải quyết

Khi route lỗi sau đăng ký public URL, lần khởi động kế tiếp thử khôi phục hay dọn trạng thái theo điều kiện nào?
