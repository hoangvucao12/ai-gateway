# Tạo combo và định tuyến qua nhiều model

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Combo đặt tên cho một danh sách model. Gateway có thể dùng fallback tuần tự và các chiến lược sửa thứ tự hay chọn model theo cấu hình.

## Actor và điều kiện trước

Người quản trị tạo danh sách qua trang Combos. SDK được cấp quyền gửi tên combo trong `model`.

## Luồng thành công

1. `POST /api/combos` kiểm tra tên, trùng tên rồi lưu combo và trả 201. GET lấy danh sách, PUT theo ID thay thuộc tính được hỗ trợ, DELETE trả `{success:true}` nếu xóa được.
2. Chat đọc combo sau xác thực quyền target, tính thứ tự và gọi handler cho từng model. Strategy fusion có đường xử lý riêng. Với fallback, kết quả thành công kết thúc vòng thử.
3. Lỗi từng model được phân loại. Một số lỗi request-scoped cho thử model tiếp mà không đánh dấu account lỗi. Với lỗi transient đủ điều kiện, combo có thể chờ ngắn trước lần thử tiếp theo.

## Luồng lỗi

- Thiếu tên hoặc tên sai/trùng trả 400. GET/PUT/DELETE ID không có trả 404. Lỗi DB rơi vào 500.
- Nếu một lỗi không cho fallback, trả ngay response đó. Hết candidates tổng hợp lỗi hoặc trả lỗi request-scoped đã giữ, có nhánh 503 nếu tất cả bị vô hiệu.

## Tác động dữ liệu

- `combos` lưu tên và danh sách JSON. Settings giữ strategy. Có bộ nhớ thứ tự/rotation theo process, được reset ở các đường cập nhật liên quan.
- Không có transaction giữa các lượt gọi model. Mỗi lần thử có thể phát sinh chi phí upstream và ghi trạng thái tài khoản hoặc usage theo handler. POST combo kiểm tra trùng trước ghi, lỗi đua cần đọc từ hành vi uniqueness thực tế.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [combos/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/combos/route.js) | Tên, conflict và POST |
| [[id]/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/combos/%5Bid%5D/route.js) | Sửa/xóa và reset trạng thái |
| [repos/combosRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/combosRepo.js) | Ghi combo |
| [settings/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/settings/route.js) | Reset rotation khi đổi cấu hình |
| [services/combo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/services/combo.js) | Thứ tự, lỗi và fusion |
| [unit/combo-routing.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/combo-routing.test.js) | Routing với response giả lập |
| [unit/combo-request-scoped-fallback.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/combo-request-scoped-fallback.test.js) | Fallback request-scoped |

## Kết quả kiểm chứng

Xem kết quả `combo-routing` và `combo-request-scoped-fallback` trong bảng chung. Chưa gọi nhiều upstream thật để đo thời gian hoặc số lần tính phí.

## Câu hỏi chưa giải quyết

Nhánh combo nào dùng retry của executor bên dưới, và fusion đóng bao nhiêu lần gọi upstream khi panel thiếu kết quả? Đọc theo từng strategy khi tính chi phí.
