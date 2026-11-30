# Gọi chat qua JSON và SSE

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Chat Completions, Anthropic Messages và OpenAI Responses dùng handler chung cho đường chính. Adapter trả protocol phù hợp qua JSON hoặc SSE.

## Actor và điều kiện trước

SDK/CLI chọn `model`; cung cấp gateway key khi guard/handler yêu cầu. Model có thể là định danh, alias hay combo, tùy endpoint.

## Luồng thành công

1. POST đọc JSON, xử lý model, kiểm tra active key và allowlist. Gateway có nhánh trả response nội bộ trước khi dùng upstream. Đường thông thường phân giải provider/model rồi chọn connection.
2. `getProviderCredentials` loại connection đã thử hoặc bị cooldown. Handler refresh credential nếu cần rồi truyền body/model/credential/callback vào core. Core dịch request và executor gọi upstream.
3. Khi upstream thành công, core chọn JSON, chuyển SSE thành JSON theo trường hợp, hoặc mở stream chuyển từng chunk. Handler usage và request details nhận số liệu riêng.

### Sơ đồ trình tự

```mermaid
sequenceDiagram
    participant C as SDK
    participant G as Guard và handleChat
    participant D as SQLite
    participant U as Upstream
    C->>G: POST model, payload và gateway key
    G->>D: Đọc policy và chọn connection
    G->>U: Gọi executor với credential upstream
    alt Upstream thành công
        U-->>G: JSON hoặc SSE
        G-->>C: Response theo protocol của client
        G->>D: Ghi usage nếu có số liệu
    else Lỗi cho phép fallback
        U-->>G: Lỗi hoặc cooldown
        G->>D: Cập nhật trạng thái connection nếu áp dụng
        G->>U: Thử route tiếp theo
    end
```

## Luồng lỗi

- JSON hoặc model thiếu/sai trả 400, key thiếu/sai trả 401 nếu được yêu cầu, policy chặn trả 403. Với chat đơn, chưa có connection đang active có nhánh 404. Tất cả bị cooldown có nhánh 503 và thông tin retry.
- Network throw có nhánh 502, abort có nhánh 499 trước khi stream trả response. Lỗi auth upstream có thể refresh và thử lại. Lỗi được phép fallback loại connection đó rồi thử connection khác. Combo chạy vòng fallback cấp model riêng.
- Khi stream đã mở, sự kiện cuối, hủy và lỗi downstream ảnh hưởng completion callback. Không suy ra app có thể đổi status HTTP đã gửi hoặc tự resume stream.

## Tác động dữ liệu

- `providerConnections` có cooldown/health và có thể có credential mới. Pending request/selection mutex thuộc process. Usage và request details ghi riêng. Không có transaction bao trùm HTTP upstream.
- Handler chat đã đọc không nhận idempotency key. Client gửi lại là lượt gọi khác và có thể phát sinh upstream/usage mới. OAuth refresh và token saver tùy cấu hình có side effect ngoài.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [completions/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/chat/completions/route.js) | Entrypoint |
| [messages/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/messages/route.js) | Messages vào handler chung |
| [responses/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/responses/route.js) | Responses vào handler chung |
| [handlers/chat.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/chat.js) | Key, resolve và fallback |
| [services/auth.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/services/auth.js) | Mutex và account health |
| [handlers/chatCore.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/handlers/chatCore.js) | Translate, execute, refresh và response |
| [chatCore/streamingHandler.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/handlers/chatCore/streamingHandler.js) | SSE và completion |
| [translator/golden-request.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/translator/golden-request.test.js) | Request translation |
| [translator/golden-response-stream.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/translator/golden-response-stream.test.js) | Chunk translation |

## Kết quả kiểm chứng

Xem smoke Chat Completions JSON/SSE với upstream loopback và suite golden request/stream. Chưa xác nhận các protocol còn lại hoặc ngắt stream giữa chừng.

## Câu hỏi chưa giải quyết

Abort của client truyền tới từng executor như thế nào? Cần kiểm tra streaming thật ở từng provider có adapter riêng.
