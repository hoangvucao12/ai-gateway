# Đăng nhập và truy cập dashboard

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Phiên dashboard quản lý tài nguyên của một instance. Mật khẩu, OIDC và SAML hội tụ về cookie `auth_token`. Gateway key và token CLI có vai trò khác nhau.

## Actor và điều kiện trước

Người dùng dashboard trình mật khẩu cấu hình hoặc đăng nhập qua IdP đã thiết lập. CLI có đường xác thực riêng qua guard.

## Luồng thành công

1. `/login` đọc `GET /api/auth/status` rồi gửi `POST /api/auth/login` với `{ password }`. Handler kiểm tra bộ đếm theo IP và tải settings.
2. Handler so bcrypt nếu có hash đã lưu, nếu chưa có thì đối chiếu mật khẩu khởi tạo. Khi hợp lệ, xóa trạng thái thất bại và cấp JWT trong cookie, trả `{success:true,mustChangePassword:false}`.
3. OIDC start tạo state/nonce/verifier, callback đổi code, xác thực ID token rồi redirect. SAML start và ACS trao đổi request/response với IdP, xác thực assertion theo cấu hình rồi cấp cùng loại phiên.
4. Guard kiểm tra cookie khi mở dashboard và API quản trị. API provider đọc bản ghi theo ID, API key đọc theo ID, usage đọc theo bộ lọc thống kê. Đăng xuất xóa cookie.

## Luồng lỗi

- Sai mật khẩu trả 401, lockout trả 429 với `Retry-After`. JSON không đọc được rơi vào catch 500.
- Password login bị từ chối với 403 ở SSO đã cấu hình, hoặc khi truy cập qua tunnel bị tắt. Lần cài mới dùng mật khẩu mặc định có nhánh chặn khách từ xa và trả `mustChangePassword`.
- Callback thiếu code/state sai, SAML thiếu assertion hoặc xác thực thất bại đưa người dùng về login. Guard trả 401 hoặc redirect tùy route.

## Tác động dữ liệu

- `settings` giữ hash và cấu hình SSO. JWT nằm trong cookie, signing secret lấy từ cấu hình hoặc file runtime. Không có transaction xuyên qua IdP và tạo phiên.
- Bộ đếm IP nằm trong Map, xóa khi thành công. Trạng thái OAuth/SAML là dữ liệu của lần bắt tay, khác credential upstream. Không thấy kho phiên dùng chung trong đường đã đọc.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [login/page.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/login/page.js) | Login UI |
| [login/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/auth/login/route.js) | POST password, lockout và cookie |
| [callback/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/auth/oidc/callback/route.js) | Đổi code và xác thực ID token |
| [acs/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/auth/saml/acs/route.js) | Xác thực SAML response |
| [src/dashboardGuard.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/dashboardGuard.js) | Trình tự guard |
| [auth/loginLimiter.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/auth/loginLimiter.js) | Map và thời gian khóa |
| [auth/dashboardSession.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/auth/dashboardSession.js) | Ký, verify, xóa phiên |
| [unit/auth-status.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/auth-status.test.js) | Phiên hợp lệ, không hợp lệ và lỗi dependency |
| [unit/saml.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/saml.test.js) | Fixture cấu hình và SAML |

## Kết quả kiểm chứng

Xem ca HTTP đăng nhập và các suite `auth-status`/`saml` trong bảng chạy chung. Suite sử dụng fixture, luồng IdP thật chưa được kiểm chứng.

## Câu hỏi chưa giải quyết

Khi nhiều instance dùng cùng khóa ký, hành vi lockout vẫn theo process. Cần đo việc phân phối lockout và kết thúc phiên đã phát hành nếu khảo sát triển khai nhiều instance.
