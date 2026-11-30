# Vòng đời tích hợp chuyển tiếp local

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Dashboard có tích hợp chuyển tiếp ở mức host với trạng thái chạy, alias và tiến trình riêng. Luồng này ảnh hưởng cấu hình hệ điều hành.

## Actor và điều kiện trước

Người vận hành máy chạy 9router phải qua điều kiện local-only và quyền hệ điều hành tương ứng.

## Luồng thành công

1. Dashboard đọc trạng thái và cấu hình qua GET. Handler quản trị nhận cấu hình, kiểm tra quyền host và giao lifecycle cho manager. Khi thành công trả `{success,running,pid}`.
2. Alias đi qua route riêng. Nhánh dừng giao cho manager dọn runtime. Bootstrap có nhánh khôi phục khi tính năng đã bật và đủ điều kiện.

## Luồng lỗi

- Thiếu input theo nhánh trả 400. Thiếu quyền trả 403. Xung đột tài nguyên host có nhánh 409. Các lỗi manager khác trả 500.
- Thay đổi settings, process, trạng thái hệ điều hành và việc dọn dẹp diễn ra trong các bước riêng. Cần đối chiếu trạng thái khi bước cuối thất bại.

## Tác động dữ liệu

- Settings và alias trong SQLite, trạng thái tiến trình và tài nguyên host thuộc runtime. Không có transaction bao trùm OS. Dữ liệu credential và lưu lượng thuộc ranh giới tin cậy của host.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [antigravity-mitm/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/cli-tools/antigravity-mitm/route.js) | Status, start/stop và lỗi quyền |
| [alias/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/cli-tools/antigravity-mitm/alias/route.js) | Cấu hình alias |
| [mitm/manager.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/mitm/manager.js) | Vòng đời runtime |
| [services/initializeApp.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/shared/services/initializeApp.js) | Khôi phục lúc khởi động |
| [unit/antigravity-mitm.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/antigravity-mitm.test.js) | Quy tắc mapping fixture |

## Kết quả kiểm chứng

Xem suite `antigravity-mitm` cho mapping. Vòng đời host được kiểm tra tĩnh.

## Câu hỏi chưa giải quyết

Trạng thái host được khôi phục đầy đủ ở những đường lỗi và shutdown nào?
