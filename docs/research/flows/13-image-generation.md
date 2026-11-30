# Tạo ảnh

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Inference ảnh đi qua model/provider ảnh và có đường ghi usage khi upstream trả token.

## Actor và điều kiện trước

SDK gửi gateway key và model ảnh hợp lệ. Connection của provider được cấu hình nếu adapter yêu cầu.

## Luồng thành công

1. `POST /v1/images/generations` nhận JSON `model`, `prompt` và tùy chọn theo provider. Handler kiểm tra key, model/allowlist và resolve model. Khi dùng combo, nhánh ảnh chỉ xử lý model thích hợp.
2. Core dựng request cho upstream ảnh. Handler trả response standard của adapter và ghi usage nếu đủ số liệu. Connection lỗi có thể bị đánh dấu và chuyển tiếp account.

## Luồng lỗi

- JSON hoặc prompt/model thiếu trả 400. Key không hợp lệ trả 401, policy trả 403. Thiếu connection có nhánh 400, cạn account có lỗi hoặc 503.
- Adapter có thể áp điều kiện plan/account riêng. Timeout và response không hợp lệ đi theo kết quả lỗi của adapter.

## Tác động dữ liệu

- Ảnh và payload request có vòng đời theo adapter. Connection health và usage có thể thay đổi. Handler đã đọc không công bố cơ chế dedup request, cache ảnh hoặc webhook chung.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [generations/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/images/generations/route.js) | Entrypoint |
| [handlers/imageGeneration.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/imageGeneration.js) | Validation, key policy, account và usage |
| [unit/image-generation.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/image-generation.test.js) | Fixture sinh ảnh |
| [unit/codex-image-usage-persistence.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/codex-image-usage-persistence.test.js) | Case usage Codex |

## Kết quả kiểm chứng

`image-generation` pass trong nhóm chính. `codex-image-usage-persistence` pass 2 ca trong nhóm bổ sung. Chưa gọi upstream ảnh thật.

## Câu hỏi chưa giải quyết

Những provider trả URL thay base64 lưu nội dung ở đâu và kỳ hạn URL là bao lâu? Cần đọc adapter trước khi kết luận.
