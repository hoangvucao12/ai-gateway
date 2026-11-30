# Kết nối OAuth và làm mới token upstream

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

OAuth provider tạo credential để gateway gọi upstream. Có đường authorization code và device polling. Refresh chạy từ request, quota hoặc job tùy provider.

## Actor và điều kiện trước

Người quản trị đã vào dashboard, provider có cấu hình OAuth hỗ trợ action tương ứng. Người dùng chấp thuận phía upstream.

## Luồng thành công

1. GET `/api/oauth/{provider}/authorize` chuẩn bị dữ liệu OAuth. POST action `exchange` nhận `code`, `redirectUri`, `state`, `codeVerifier` theo nhánh, đổi token rồi lưu connection.
2. Device flow lấy `device-code` và polling với `deviceCode` cùng metadata cần thiết. Khi thành công action `poll` lưu connection và trả trạng thái thành công cùng thông tin connection.
3. Request chat gọi `checkAndRefreshToken` sau khi chọn account. Core có nhánh refresh theo lỗi auth và thử lại. Job nền lọc connection active gần hạn, và quota route có nhánh refresh riêng.

## Luồng lỗi

- Thiếu các trường action yêu cầu hoặc action không được hỗ trợ trả 400. Device poll phân biệt pending với lỗi để UI quyết định tiếp tục.
- Lỗi trao đổi/persist có thể trả 500. Việc upstream phát token kết thúc trước thao tác lưu SQLite, nên hai thao tác có thể thành công hoặc lỗi độc lập.
- Refresh thất bại có thể dẫn đến kết quả cần đăng nhập lại. Các provider có logic riêng, nên không áp một quy tắc phục hồi cho mọi record.

## Tác động dữ liệu

- `providerConnections` giữ token, thời điểm hết hạn và metadata. Repository merge trong transaction, nhánh tạo có thể tái sử dụng bản ghi từ identity phù hợp. Refresh mạng nằm ngoài transaction.
- Session chờ callback và job timer có trạng thái trong process. OAuth callback/device polling là điểm hoàn tất, không thấy webhook nền chung cho luồng này.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [[action]/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/oauth/%5Bprovider%5D/%5Baction%5D/route.js) | Authorize/exchange/device-code/poll |
| [utils/server.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/oauth/utils/server.js) | Session callback theo provider |
| [services/tokenRefresh.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/services/tokenRefresh.js) | Refresh và persist |
| [services/backgroundTokenRefresh.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/services/backgroundTokenRefresh.js) | Chọn connection và interval |
| [handlers/chatCore.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/handlers/chatCore.js) | Retry khi auth upstream lỗi |
| [unit/background-token-refresh.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/background-token-refresh.test.js) | Chọn và xử lý refresh với fixture |
| [unit/glm-oauth.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/glm-oauth.test.js) | Nhánh OAuth GLM |

## Kết quả kiểm chứng

Xem các suite `glm-oauth` và `background-token-refresh`. Các ca dùng fixture, chưa trao đổi token với IdP thật.

## Câu hỏi chưa giải quyết

Provider nào cho phép tự động refresh, credential nào bị thay mới và khóa đồng thời ở lớp nào? Cần xác minh riêng trước khi dùng cùng tài khoản trên nhiều tiến trình.
