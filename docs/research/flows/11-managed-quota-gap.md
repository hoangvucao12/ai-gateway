# Đối chiếu vòng đời gói quota Rouca với 9router

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Đề cương yêu cầu xác minh khoảng trống về gói riêng. Checkout 9router có quota upstream, key policy và ước tính usage cost. Chưa thấy sổ số dư dành cho người dùng trên đường inference đã truy vết.

## Actor và điều kiện trước

Actor trong đề cương là người dùng mua gói và gateway quản lý số dư. Actor quan sát được trong 9router là chủ instance, SDK key và provider connection.

## Luồng thành công

1. Ở 9router, request qua kiểm tra key/model rồi chọn credential dựa vào cấu hình và trạng thái account. Đọc quota upstream là một API riêng.
2. Khi có số liệu, usage repo tính cost và ghi thống kê. Schema gồm settings, provider, apiKeys, combo, kv, usage và request details.
3. Đối chiếu lần lượt với cấp gói, cấp quyền theo gói, giữ số dư trước dispatch, chốt và đối soát. Chưa thấy các điểm vào hoặc bảng tương ứng trong schema/đường chat đã đọc.

## Luồng lỗi

- Lỗi hết hạn mức trên đường hiện có phản ánh upstream, cooldown hoặc thiếu route. Chưa có bằng chứng status chuẩn cho số dư gói của Rouca.
- Retry/fallback có thể tạo nhiều lần gọi upstream. Không áp dụng giả định tính phí đúng một lần cho dữ liệu usage hiện tại.

## Tác động dữ liệu

- SQLite có transaction thống kê, không quan sát được transaction giữ/chốt credit. Settings dùng phạm vi instance. Bảng usage chứa cost ước tính theo cấu hình giá.
- Không xác định được webhook mua gói hoặc job đối soát ở checkout. Câu hỏi này là phân tích khoảng trống, không có happy path cấp gói hiện hành để kiểm chứng.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [db/schema.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/schema.js) | Bảng hiện có |
| [handlers/chat.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/chat.js) | Điều kiện trước khi dispatch |
| [repos/usageRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/usageRepo.js) | Ghi và tính cost |
| [repos/pricingRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/pricingRepo.js) | Override giá |
| [[connectionId]/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/usage/%5BconnectionId%5D/route.js) | Quota upstream |

## Kết quả kiểm chứng

Đối chiếu mã nguồn. Ca usage/cooldown ở các flow liên quan chỉ xác nhận thành phần hiện có. Chưa thấy test cấp hoặc trừ quota gói trong suite đã rà.

## Câu hỏi chưa giải quyết

Đơn vị credit, thời điểm ghi nhận chi phí retry và nguồn dữ liệu đối soát của Rouca vẫn cần quyết định sản phẩm.
