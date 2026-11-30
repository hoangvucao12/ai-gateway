# Nén input và tích hợp Headroom/PXPIPE

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Các tùy chọn token saver thay đổi payload hoặc cách xử lý qua adapter. Headroom/PXPIPE có đường vận hành tùy chọn.

## Actor và điều kiện trước

Người quản trị bật tùy chọn phù hợp. Handler chat đọc cấu hình. Sidecar phải sẵn sàng nếu dùng đường ngoài.

## Luồng thành công

1. Chat core kiểm tra cấu hình rồi chạy các bước biến đổi theo trạng thái request. Headroom có lời gọi nén riêng với URL và timeout trước khi gửi upstream.
2. POST `/api/headroom/start` khởi động Headroom được quản lý local nếu phù hợp. POST `/api/pxpipe/start` dùng loader/service, trả trạng thái sau khi khởi động.

## Luồng lỗi

- Headroom external trả lỗi 400 khi dùng nút start nội bộ. PXPIPE chưa cài có nhánh 409. Lỗi startup có nhánh 500. Kết quả nén hoặc lỗi nén phải được đọc riêng so với kết quả inference.
- Retry inference không nên được diễn giải thành một lần nén mới khi core giữ payload đã xử lý.

## Tác động dữ liệu

- Settings giữ trạng thái và cấu hình. Sidecar/process state thuộc runtime. Có side effect gửi dữ liệu cần nén tới Headroom khi được bật. Không có transaction giữa nén và kết quả inference.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [handlers/chatCore.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/handlers/chatCore.js) | Token saver và sidecar calls |
| [start/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/headroom/start/route.js) | Khởi động Headroom |
| [start/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/pxpipe/start/route.js) | Start và lỗi not installed |
| [pxpipe/service.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/pxpipe/service.js) | Vòng đời runtime |
| [unit/headroom.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/headroom.test.js) | Fixture xử lý nén |
| [unit/pxpipe.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/pxpipe.test.js) | Fixture PXPIPE |

## Kết quả kiểm chứng

Xem `headroom` và `pxpipe`. Chưa khởi động sidecar.

## Câu hỏi chưa giải quyết

Định dạng, dữ liệu và policy logging của mỗi sidecar ảnh hưởng gì khi upstream do một tenant khác vận hành?
