# Khởi động gateway và khởi tạo SQLite

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Dev, production và CLI launcher hội tụ về Next app. Khởi tạo DB, hook instrumentation và tác vụ nền có điểm kích hoạt khác nhau.

## Actor và điều kiện trước

Người vận hành có runtime/dependencies và `DATA_DIR` hợp lệ. CLI đóng gói có server con của bản phát hành.

## Luồng thành công

1. `npm run dev` mở Next dev. `npm start` chạy `custom-server.js` và tìm standalone hoặc Next start. CLI launcher spawn server đã đóng gói. Khi lắng nghe, `/api/health` trả `{ok:true}`.
2. Hook instrumentation của Node cài log capture và model catalog sync. Root layout import bootstrap chạy một lần phía server. Tác vụ nặng và timer được lên lịch sau.
3. Lần đầu repository cần DB, adapter tạo kết nối và chạy migration trước khi trả instance. Khi profile có dữ liệu cũ, migrate đọc điều kiện legacy và có nhánh backup/import.

## Luồng lỗi

- Thiếu dependencies khiến process chưa thể lắng nghe. Lỗi bootstrap deferred ghi log. Health route là kiểm tra HTTP đơn giản, nên kết quả health 200 cần kết hợp với route có DB để biết persistence hoạt động.
- Lỗi schema/backup/legacy import có xử lý riêng. Không suy ra health thất bại chỉ từ lỗi một tác vụ nền.

## Tác động dữ liệu

- SQLite mới và các file runtime nằm dưới `DATA_DIR`. Driver có state singleton trong process. Bootstrap đăng ký cleanup và timer. Catalog, refresh hoặc phục hồi tunnel có side effect nếu cấu hình bật.
- Migration phiên bản và việc startup HTTP là hai phạm vi. `GET /api/init` trả phản hồi tĩnh ở checkout.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [package.json](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/package.json) | Dev và start |
| [custom-server.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/custom-server.js) | Entry production |
| [cli/cli.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/cli/cli.js) | Server con của CLI |
| [src/instrumentation.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/instrumentation.js) | Catalog và console |
| [services/bootstrap.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/shared/services/bootstrap.js) | Bootstrap server |
| [db/driver.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/driver.js) | Lazy migration và adapter |
| [health/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/health/route.js) | Health HTTP |
| [init/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/init/route.js) | Response tĩnh |
| [unit/cli-build-artifacts.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/cli-build-artifacts.test.js) | Kiểm tra artifact CLI hiện có |

## Kết quả kiểm chứng

Health 200 trong smoke HTTP. Các route login/key/provider/usage đọc và ghi SQLite fixture. Test đóng gói CLI chưa chạy.

## Câu hỏi chưa giải quyết

Khác biệt giữa `next dev` và wrapper production ảnh hưởng ra sao tới nhận diện peer, timer và shutdown?
