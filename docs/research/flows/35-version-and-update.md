# Kiểm tra phiên bản và yêu cầu cập nhật

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

App đọc phiên bản cục bộ và có đường kiểm tra bản mới trên npm. Yêu cầu cập nhật kích hoạt tiến trình riêng.

## Actor và điều kiện trước

Ai gọi endpoint version đi qua allowlist tương ứng. Endpoint update yêu cầu guard và production build.

## Luồng thành công

1. GET `/api/version` lấy `currentVersion` từ manifest, tải metadata `latest` từ npm và trả `{currentVersion,latestVersion,hasUpdate}`.
2. POST `/api/version/update` kiểm tra môi trường, dọn process liên quan theo best effort, lên lịch updater rồi trả kết quả yêu cầu đã được nhận. Process hiện tại dự kiến thoát sau đó.

## Luồng lỗi

- Timeout hoặc lỗi registry cho `latestVersion:null`. Dev POST trả 403. HTTP success của POST báo updater bắt đầu, chưa xác nhận install/restart hoàn tất.
- Cleanup lỗi bị bỏ qua theo best effort. Update là công việc ngoài vòng đời request, cần theo dõi log/process riêng.

## Tác động dữ liệu

- Cache version mới nhất giữ trong process trong một giờ khi có kết quả. Updater có side effect tới process và bản cài trên host. Luồng không dùng transaction SQLite.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [version/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/version/route.js) | Cache, fetch và timeout |
| [update/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/version/update/route.js) | Gate production và dispatch |
| [lib/appUpdater.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/appUpdater.js) | Quản lý lifecycle updater |
| [src/dashboardGuard.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/dashboardGuard.js) | Chính sách truy cập |

## Kết quả kiểm chứng

Đối chiếu tĩnh. Không chạy updater hoặc thay bản cài trong khảo sát.

## Câu hỏi chưa giải quyết

Khi updater thất bại giữa khi thoát và khởi động lại, đường khôi phục nào giữ được bản bên trước?
