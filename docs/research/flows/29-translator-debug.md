# Chẩn đoán chuyển đổi request bằng Translator

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Trang Translator tách bước nhận diện format, chuyển payload, dựng upstream request và gửi request thử.

## Actor và điều kiện trước

Người dùng dashboard có quyền API translator. Action gửi thử cần connection active.

## Luồng thành công

1. `POST /api/translator/translate` nhận `step` và `body`. Các step xử lý format, payload hoặc dựng URL/headers/body qua executor. Mỗi step trả `{success,result}`.
2. `POST /api/translator/send` nhận `{provider,model,body}` rồi chọn connection đầu tiên active và gọi executor trực tiếp. Khi upstream trả 401/403, có nhánh refresh, ghi credential và gửi lại.

## Luồng lỗi

- Thiếu trường, step không hỗ trợ hoặc thiếu account trả 400 theo route. Lỗi xử lý có nhánh catch. Đường send thử có logic riêng so với chat production, gồm chọn account và retry.

## Tác động dữ liệu

- Ở step dựng payload, request giả lập chỉ phục vụ chẩn đoán. Send có side effect inference thật và có thể lưu credential đổi mới trong `providerConnections`. Persist token và retry HTTP diễn ra tuần tự.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [translator/page.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/%28dashboard%29/dashboard/translator/page.js) | Translator UI |
| [translate/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/translator/translate/route.js) | Steps 1–3 |
| [send/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/translator/send/route.js) | Dispatch thử và retry |
| [unit/translator-request-normalization.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/translator-request-normalization.test.js) | Normalization fixtures |

## Kết quả kiểm chứng

Hai suite golden pass. `translator-request-normalization` trượt 4 ca. Ba ca kỳ vọng content chỉ có text được gộp thành chuỗi nhưng nhận mảng/object. Một ca kỳ vọng parser nhận dòng NDJSON nhưng nhận `null`. Chưa chạy Translator UI hay gửi từ route debug.

## Câu hỏi chưa giải quyết

Output chẩn đoán nào cần được giới hạn và lọc trước khi chia sẻ với người khác?
