# Chuyển âm thanh thành văn bản

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

API transcription nhận file qua multipart và chuyển sang đường STT của provider.

## Actor và điều kiện trước

SDK cung cấp file thử và model transcription, cộng gateway key khi được yêu cầu.

## Luồng thành công

1. `POST /v1/audio/transcriptions` đọc multipart với `model` và `file`. Handler kiểm tra key, model và policy theo model đã resolve.
2. Đi theo nhánh no-auth hoặc lấy credential. Adapter xây body phù hợp, yêu cầu upstream và trả transcript. Nếu lỗi có thể thử account đủ điều kiện tiếp theo.

## Luồng lỗi

- Multipart sai hoặc thiếu file/model trả 400. Key/policy bị chặn trả lỗi xác thực/quyền. Không có account có nhánh 400. Account đã thử hết có thể trả lỗi trước đó hoặc 503.
- Timeout thuộc request/adapter. Route có khai báo maxDuration, giá trị thực thi tùy môi trường.

## Tác động dữ liệu

- File upload và transcript qua bộ nhớ/HTTP theo adapter. Các lần thử upstream có thể đổi cooldown/credential. Không thấy lưu transcript thành bảng riêng hoặc idempotency ở handler.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [transcriptions/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/audio/transcriptions/route.js) | POST và maxDuration |
| [handlers/stt.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/stt.js) | Multipart, model và fallback |
| [unit/stt-multipart-undici.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/stt-multipart-undici.test.js) | Fixture multipart |
| [unit/codex-stt-persisted-refresh.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/codex-stt-persisted-refresh.test.js) | Suite refresh STT hiện có |

## Kết quả kiểm chứng

`stt-multipart-undici` pass ở nhóm chính. Trong nhóm bổ sung, `codex-stt-persisted-refresh` có một ca pass và một ca fail. Ca dùng dịch vụ refresh thực trong fixture nhận HTTP 503 trong khi test kỳ vọng 200. Chưa xác định nguyên nhân.

## Câu hỏi chưa giải quyết

Giới hạn dung lượng, codec và retry an toàn phụ thuộc adapter nào? Cần kiểm chứng runtime trước khi thống nhất SDK contract.
