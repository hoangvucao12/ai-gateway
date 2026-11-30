# Cấu hình công cụ client từ CLI hoặc dashboard

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

`9router connect` và các API cli-tools cập nhật cấu hình ứng dụng client. File cấu hình app ở máy chủ của route hoặc trên máy chạy CLI tương ứng.

## Actor và điều kiện trước

Người dùng có server 9router, có quyền dashboard/gateway key và quyền ghi thư mục công cụ cục bộ. Dashboard cảnh tác động theo nơi server chạy.

## Luồng thành công

1. CLI connect parse URL, danh sách tools và model options, dùng HTTP client để nối tới server. Tool adapter ghi cấu hình phù hợp với công cụ. Nhánh reset gỡ các mục nó quản lý.
2. Dashboard có API riêng theo công cụ. Ví dụ Claude settings, GET đọc file, POST nhận dữ liệu cấu hình gateway/model rồi ghi JSON, DELETE gỡ cấu hình liên quan.

## Luồng lỗi

- Tham số CLI sai hoặc thiếu bị từ chối. POST dashboard thiếu trường cần thiết trả 400. Lỗi parse/ghi file có thể trả 500.
- Khi cấu hình nhiều tools, mỗi tool ghi file riêng. Không suy ra tất cả được hoàn tác nếu một tool lỗi.

## Tác động dữ liệu

- Tác động chính là file trong home của máy thực thi. Key dùng cho client có thể được lưu trong cấu hình. Không có SQLite transaction chung với file hoặc cache invalidate cho ứng dụng khác.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [commands/connect.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/cli/src/cli/commands/connect.js) | Parse và onboarding |
| [commands/connectTools.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/cli/src/cli/commands/connectTools.js) | Apply/reset cấu hình tool |
| [claude-settings/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/cli-tools/claude-settings/route.js) | GET/POST/DELETE settings |
| [unit/cli-connect.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/cli-connect.test.js) | Tests parse và apply/reset trên home tạm |

## Kết quả kiểm chứng

Xem `cli-connect` trong bảng test bổ sung. Không sửa file cấu hình công cụ đang sử dụng.

## Câu hỏi chưa giải quyết

Tool nào cần restart/reload sau khi file đổi, và tool nào không hỗ trợ mode reset đầy đủ?
