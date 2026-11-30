# Công bố catalog, đặt alias và bật tắt model

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Danh sách model là kết quả ghép registry, connection và tùy chỉnh instance. Cập nhật alias, custom model và trạng thái hiển thị có đường quản trị riêng.

## Actor và điều kiện trước

Người quản trị dùng dashboard/API quản trị. SDK dùng `/v1/models` qua guard tương ứng.

## Luồng thành công

1. `PUT /api/models/alias` nhận `{model,alias}`. `POST /api/models/custom` nhận `providerAlias`, `id` và metadata model. `POST /api/models/disabled` nhận `providerAlias` và danh sách `ids`.
2. GET `/v1/models` đọc registry, connection, combos, alias và custom models. Một số provider có resolver live. Danh sách được lọc bằng policy của gateway key, trả `{object:'list',data:[...]}`.
3. `POST /api/models/catalog-sync` yêu cầu đồng bộ. Job định kỳ cũng tải catalog từ models.dev. ETag dùng để nhận biết bản không đổi, ghi file tạm rồi đổi tên khi có dữ liệu mới.

## Luồng lỗi

- Thiếu trường alias/custom/disabled trả 400. Alias được ghi theo khóa hiện hữu, nên sửa cùng tên thay mapping.
- Live resolver có thể timeout hoặc dùng dữ liệu thay thế tùy provider. Lỗi tổng hợp ở endpoint listing trả 500. Sync không tạo kết quả trả 503 qua route quản trị.

## Tác động dữ liệu

- Alias/custom/disabled dùng các scope của `kv`, thay đổi theo từng thao tác. Không có transaction giữa catalog file, DB và call upstream.
- Catalog sync có state cùng tiến trình và cache file. Provider có live resolver riêng. Thiếu model trong listing chỉ cho thấy kết quả công bố tại lần đọc này.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [alias/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/models/alias/route.js) | CRUD alias |
| [custom/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/models/custom/route.js) | Custom model |
| [disabled/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/models/disabled/route.js) | Quản trị model disabled |
| [repos/aliasRepo.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/aliasRepo.js) | Mô hình kv |
| [models/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/models/route.js) | buildModelsList/GET |
| [modelCatalog/sync.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/modelCatalog/sync.js) | ETag, timeout và file cache |
| [unit/model-catalog-scope.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/model-catalog-scope.test.js) | Scope catalog |
| [unit/v1-models-combo-context.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/v1-models-combo-context.test.js) | Model listing với combo |

## Kết quả kiểm chứng

Xem suite `model-catalog-scope` và `v1-models-combo-context` trong bảng chung. Chưa dùng live provider catalog.

## Câu hỏi chưa giải quyết

Alias được ưu tiên theo thứ tự nào nếu trùng tên model/alias provider? Cần kiểm tra theo giao thức và policy nếu dùng danh sách từ nhiều endpoint.
