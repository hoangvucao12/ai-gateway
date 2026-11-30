# Khám phá và gọi nguồn free

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Nhóm free phân loại nguồn dịch vụ. Các definition có `noAuth` được gọi qua connection tổng hợp. Một nguồn có nhãn free vẫn có thể dùng OAuth.

## Actor và điều kiện trước

SDK gửi model hợp lệ qua gateway. Quyền dùng gateway và quyền model được kiểm tra ở route tương ứng.

## Luồng thành công

1. Registry hợp nhất các provider theo cấu hình. Models API lấy catalog từ định nghĩa tĩnh, danh mục khi có resolver và trạng thái cấu hình.
2. Chọn ví dụ `opencode`: `getProviderCredentials` nhận diện `noAuth` trong nhóm free và tạo credential tổng hợp. Nếu cấu hình yêu cầu, đường này cũng có thể chọn proxy pool.
3. Core chọn executor OpenCode và chuyển kết quả về client. Ví dụ Kiro có định nghĩa OAuth, nên vòng đời connection đi theo luồng OAuth.

## Luồng lỗi

- Provider hoặc model không phù hợp bị chặn ở resolver/handler. Upstream free có thể trả 4xx, 429 hoặc lỗi mạng dù catalog có tên model.
- Connection `noauth` có nhánh riêng khi đánh dấu unavailable. Không suy ra rằng rotation giống connection đã lưu.

## Tác động dữ liệu

- Definition nằm trong registry. Nhánh no-auth đã xét dùng credential tổng hợp thay cho bản ghi connection. Usage chat vẫn có thể ghi theo provider/model khi có số liệu.
- Live catalog và inference là hai lần tích hợp ngoài riêng. Không có transaction giữa việc công bố model và khả năng phục vụ upstream.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [registry/opencode.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/providers/registry/opencode.js) | Free no-auth |
| [registry/kiro.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/providers/registry/kiro.js) | Free có cấu hình OAuth |
| [models/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/models/route.js) | Live catalog và danh mục tổng hợp |
| [services/auth.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/services/auth.js) | Credential no-auth và xử lý unavailable |
| [executors/index.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/executors/index.js) | Executor OpenCode |
| [unit/model-select-noauth-search.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/model-select-noauth-search.test.js) | Fixture UI cho no-auth |

## Kết quả kiểm chứng

Đối chiếu mã nguồn. Test UI được tìm thấy, kết quả chọn chạy xem bảng chung. Không gọi nguồn free thật.

## Câu hỏi chưa giải quyết

Model nào thực sự khả dụng ở từng vùng và thời điểm? Cần xác minh với nguồn hoặc tenant thử có quyền khi đánh giá triển khai.
