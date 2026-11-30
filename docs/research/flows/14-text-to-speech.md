# Tổng hợp giọng nói và lấy danh sách voice

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Speech nhận văn bản và trả dữ liệu âm thanh. Voices là API khám phá cấu hình voice riêng.

## Actor và điều kiện trước

SDK có quyền model TTS. Adapter có hoặc không đòi credential theo registry.

## Luồng thành công

1. `POST /v1/audio/speech` đọc JSON `model` và `input`, kiểm tra key và quyền model. Handler giải model hoặc đường combo có hỗ trợ rồi chọn nhánh no-auth hoặc credential.
2. Core TTS gửi input và tùy chọn voice/format cho adapter, trả audio response. `GET /v1/audio/voices` lấy `provider`/`lang` và trả `{object:'list',data:[...]}` qua resolver tương ứng.

## Luồng lỗi

- Thiếu input/model hoặc JSON sai trả 400. Key hoặc quyền bị từ chối theo lớp kiểm tra. Thiếu credential khi cần, lỗi adapter hoặc hết account trả kết quả lỗi.
- Voices có đường fetch `no-store` trong một nhánh. Kết quả voice listing không bảo đảm adapter có quyền phát voice đó trong lần inference.

## Tác động dữ liệu

- Connection health có thể đổi khi thử upstream. Speech handler đã đọc không gọi trực tiếp usage repo. TTL danh sách voice nếu có phụ thuộc resolver/adapter, chưa thấy transaction hoặc job/webhook chung.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [speech/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/audio/speech/route.js) | POST speech |
| [handlers/tts.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/tts.js) | Input, model và credential |
| [voices/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/audio/voices/route.js) | Voice listing |
| [unit/audio-voices-internal-auth.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/audio-voices-internal-auth.test.js) | Fixture xác thực đường nội bộ |

## Kết quả kiểm chứng

Xem `audio-voices-internal-auth` trong bảng chung. Chưa chạy sinh âm thanh thực tế.

## Câu hỏi chưa giải quyết

Adapter nào trả audio stream và có số liệu cost đủ ghi usage? Cần lần provider cụ thể.
