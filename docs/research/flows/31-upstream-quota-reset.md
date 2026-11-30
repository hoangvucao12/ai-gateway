# Đổi credit và áp reset hạn mức upstream

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Một số provider có action quản trị làm thay đổi quyền sử dụng phía upstream. Luồng khác với GET hiển thị quota.

## Actor và điều kiện trước

Người vận hành có quyền dashboard và connection phù hợp. Thao tác thực yêu cầu entitlement hoặc credit upstream.

## Luồng thành công

1. POST `/api/usage/{connectionId}/claude-reset` nhận `grantId` nếu có, kiểm tra loại OAuth Claude, refresh khi cần rồi gọi consume grant.
2. Codex có GET xem credit và POST đổi credit. POST tạo UUID server, gọi consume, và có thể refresh rồi thử lại với cùng UUID nếu upstream báo hết phiên.

## Luồng lỗi

- Connection không có hoặc loại không phù hợp bị từ chối. Codex có nhánh 409 khi không còn credit. Lỗi mạng/adapter ngoài nhánh đã xử lý đi qua catch 500.
- UUID Codex dùng lại trong retry nội bộ của một HTTP call. Client gửi POST mới sẽ tạo UUID khác, nên chưa có bằng chứng chống lặp qua hai HTTP request.

## Tác động dữ liệu

- Upstream giữ grant/credit. SQLite có thể cập nhật credential khi refresh. Không có transaction chung giữa việc tiêu credit upstream và việc client nhận response.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [claude-reset/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/usage/%5BconnectionId%5D/claude-reset/route.js) | Xác thực loại connection và consume |
| [codex-reset-credits/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/usage/%5BconnectionId%5D/codex-reset-credits/route.js) | GET/POST, redeem ID và retry |
| [unit/codex-reset-credits.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/codex-reset-credits.test.js) | Fixture normalize, refresh và 409 |

## Kết quả kiểm chứng

Xem `codex-reset-credits` trong bảng chạy bổ sung. Không đổi credit thật.

## Câu hỏi chưa giải quyết

Nếu upstream đã áp reset nhưng client timeout, API nào có thể xác nhận kết quả trước khi người dùng thử lại?
