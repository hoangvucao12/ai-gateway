# Quản lý bảng giá dùng để tính usage

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Bảng giá hợp nhất definition mặc định và override của instance. Usage có thể đọc giá để lưu cost khi ghi request.

## Actor và điều kiện trước

Người quản trị dùng `/api/pricing` qua guard.

## Luồng thành công

1. GET trả giá hợp nhất. PATCH nhận map `provider → model → field`, kiểm tra field và giá trị số theo handler, lưu override rồi trả kết quả.
2. DELETE nhận phạm vi model/provider hoặc reset toàn bộ. Sau thay đổi repo invalidate cache. Lần ghi usage về sau đọc giá tương ứng.

## Luồng lỗi

- Dữ liệu PATCH sai hoặc field không hỗ trợ bị từ chối. Lỗi đọc/ghi đi qua catch 500.
- Khi thiếu bảng giá cho model, đường tính cost ở usage có thể trả 0. Thay đổi giá không tự tái tính các row history trong đường này.

## Tác động dữ liệu

- Override nằm trong `kv`, cache GET merged có TTL và được xóa khi ghi/reset. Không có transaction giữa sửa bảng giá và inference đang chạy. Không có webhook thanh toán hoặc báo giá riêng theo user ở flow này.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [pricing/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/pricing/route.js) | GET/PATCH/DELETE |
| [repos/pricingRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/pricingRepo.js) | Override, TTL và invalidate |
| [repos/usageRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/usageRepo.js) | Tính cost khi lưu |
| [unit/provider-pricing-claude-fable.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/provider-pricing-claude-fable.test.js) | Suite bảng giá provider hiện có |

## Kết quả kiểm chứng

`cached-token-usage` và hai ca `provider-pricing-claude-fable` pass với fixture. Xem smoke quản trị cho PATCH giá đúng/sai và GET sau cập nhật.

## Câu hỏi chưa giải quyết

Cần phân biệt chi phí lưu tại thời điểm ghi usage với bản giá được hiển thị hiện tại khi phân tích lịch sử.
