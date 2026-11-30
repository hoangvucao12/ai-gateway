# Cập nhật settings của instance

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Settings quản lý xác thực dashboard, proxy, chiến lược combo và job. Một số side effect được áp sau khi đã ghi DB.

## Actor và điều kiện trước

Actor có quyền vào API quản trị. Đổi mật khẩu đã lưu cần cung cấp mật khẩu hiện tại.

## Luồng thành công

1. `GET /api/settings` đọc settings có merge mặc định, bỏ hash và OIDC secret. PATCH nhận JSON, bỏ các trường được bảo vệ và xử lý riêng `newPassword`/`currentPassword`.
2. Repository merge và ghi settings. Handler áp outbound proxy khi trường liên quan đổi, reset rotation combo khi đổi strategy, có thể cấu hình lịch auto-ping bất đồng bộ.
3. Trả settings đã lọc. Việc cấu hình job xảy ra sau khi đã lưu và có đường log lỗi riêng.

## Luồng lỗi

- Thiếu mật khẩu hiện tại khi đã có hash trả 400. Sai mật khẩu trả 401. Parse/persist hoặc side effect đồng bộ throw có nhánh 500.
- Lỗi xảy ra sau update có thể để lại cấu hình đã lưu. Không thấy rollback toàn bộ cho proxy env hoặc timer.

## Tác động dữ liệu

- `settings` là JSON ở row chung. Cache/rotation RAM được invalidation tường minh ở route. Proxy env và lịch job thuộc vòng đời process.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [settings/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/settings/route.js) | GET/PATCH, filter và side effects |
| [repos/settingsRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/settingsRepo.js) | Merge và SQLite |
| [services/quotaAutoPing.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/shared/services/quotaAutoPing.js) | Cấu hình job |

## Kết quả kiểm chứng

Xem smoke quản trị cho PATCH và GET đọc lại một setting chiến lược combo. Suite combo và auto-ping kiểm tra riêng hành vi logic.

## Câu hỏi chưa giải quyết

Setting nào được áp ở mọi process nếu có nhiều worker, và setting nào chỉ có hiệu lực sau lần start kế tiếp?
