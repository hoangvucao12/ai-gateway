# Danh mục luồng nghiệp vụ 9router

**Bước 4 · PARTIALLY VERIFIED.** 35 luồng tại checkout `5ae63d22847e07042e235b40e1d926b65e509013`, bao gồm đường chính của gateway, quản trị và vận hành. Các adapter upstream được khảo sát theo nhóm và ví dụ cụ thể. Luồng 11 đối chiếu khoảng trống gói quota Rouca. [Đề cương](../00-research-brief.md) · [Baseline](../01-source-baseline.md) · [Bản đồ codebase](../02-codebase-map.md)

## Luồng theo nhóm

| Nhóm | Tài liệu |
|---|---|
| Tài khoản và credential | [01 Đăng nhập và truy cập dashboard](01-dashboard-auth.md)<br>[02 Thêm, thử và thu hồi provider API key](02-provider-api-key.md)<br>[03 Kết nối OAuth và làm mới token upstream](03-provider-oauth.md)<br>[04 Khám phá và gọi nguồn free](04-provider-free.md)<br>[05 Cấp, giới hạn và thu hồi virtual key](05-virtual-key.md) |
| Gateway, usage và quota | [06 Công bố catalog, đặt alias và bật tắt model](06-model-catalog.md)<br>[07 Tạo combo và định tuyến qua nhiều model](07-combo-routing.md)<br>[08 Gọi chat qua JSON và SSE](08-chat-inference.md)<br>[09 Ghi usage, request detail và cập nhật dashboard](09-usage.md)<br>[10 Đọc quota upstream và refresh theo lịch](10-upstream-quota.md)<br>[11 Đối chiếu vòng đời gói quota Rouca với 9router](11-managed-quota-gap.md) |
| API theo loại tác vụ | [12 Tạo embedding](12-embeddings.md)<br>[13 Tạo ảnh](13-image-generation.md)<br>[14 Tổng hợp giọng nói và lấy danh sách voice](14-text-to-speech.md)<br>[15 Chuyển âm thanh thành văn bản](15-speech-to-text.md)<br>[16 Tạo và thăm dò job video](16-video-jobs.md)<br>[17 Tìm kiếm Web qua provider](17-web-search.md)<br>[18 Lấy nội dung URL qua provider](18-web-fetch.md)<br>[19 Gọi model quyết định SystemOne](19-systemone.md) |
| Quản trị dữ liệu | [20 Quản lý bảng giá dùng để tính usage](20-pricing-overrides.md)<br>[21 Cập nhật settings của instance](21-instance-settings.md)<br>[22 Xuất và nhập cấu hình SQLite](22-database-backup.md)<br>[23 Đăng ký, kiểm tra và xóa custom provider node](23-custom-provider-node.md)<br>[24 Tạo, chọn và thu hồi proxy pool](24-proxy-pools.md) |
| Tích hợp và vận hành | [25 Mở, giám sát và đóng tunnel](25-tunnel.md)<br>[26 Cấu hình công cụ client từ CLI hoặc dashboard](26-cli-connect.md)<br>[27 Nối MCP stdio với HTTP SSE](27-mcp-bridge.md)<br>[28 Nén input và tích hợp Headroom/PXPIPE](28-token-savers.md)<br>[29 Chẩn đoán chuyển đổi request bằng Translator](29-translator-debug.md)<br>[30 Vòng đời tích hợp chuyển tiếp local](30-local-mitm-lifecycle.md) |
| Quota và giao thức mở rộng | [31 Đổi credit và áp reset hạn mức upstream](31-upstream-quota-reset.md)<br>[32 Gọi API Gemini qua v1beta](32-gemini-v1beta.md)<br>[33 Đếm token, compact và tương thích Ollama](33-chat-compatibility.md) |
| Lifecycle tiến trình | [34 Khởi động gateway và khởi tạo SQLite](34-startup.md)<br>[35 Kiểm tra phiên bản và yêu cầu cập nhật](35-version-and-update.md) |

## Kiểm chứng đã chạy

Node `24.15.0`, npm `11.12.1`, Next `16.4.6`, Vitest `4.1.12`. Registry đã trả HTTP 200. Cài app và tests trong bản sao tạo bằng `git archive HEAD` với `--ignore-scripts --no-audit --no-fund`. Lượt đầu bỏ optional dependencies. Sau khi thiếu AJV, cài lại với `--include=optional`. Kiểm chứng dùng DB, dữ liệu và credential giả lập. Hai HTTP server và upstream mô phỏng bind `127.0.0.1`.

| Lệnh và CWD | Exit | Kết quả |
|---|---:|---|
| `node -` trong bản sao 9router, mở `node ./node_modules/next/dist/bin/next dev --webpack --hostname 127.0.0.1 --port <cổng thử>` | 0 | **Smoke JSON.** Health 200, API quản trị chưa đăng nhập 401, mật khẩu sai 401 và đúng 200. Custom node/provider 201, provider sai 400, connection trùng 409. Cấp key 201. Chat thiếu key 401, key hợp lệ nhận 200 và payload fixture. Stats có request vừa ghi, period sai 400. Vô hiệu key rồi gọi lại nhận 401. Upstream chỉ nhận một lời gọi. Logout và status xác nhận phiên đã bị xóa khỏi client. |
| `node -` trong bản sao 9router, cùng chế độ với DB thử mới | 0 | **Smoke quản trị và SSE.** PATCH settings rồi GET đọc lại. Alias sai 400, alias đúng 200 và đọc lại. Combo tạo 201, trùng tên 400. Pricing field sai 400, override đúng 200 và đọc lại. Chat stream 200 với content type SSE và chunk fixture. Chat thiếu model trả 400 và upstream chỉ nhận một lần. Count tokens 200 với số dương. |
| `npm.cmd test -- <nhóm chính>` trong `<bản sao>/tests` | 0 | 30 file, **385 ca pass** với fixture. |
| `npm.cmd test -- <nhóm bổ sung>` trong `<bản sao>/tests` | 1 | 45 pass, **5 fail**. Bốn thất bại ở `translator-request-normalization`, một ở `codex-stt-persisted-refresh`. |
| `npm.cmd test -- <nhóm count/reset/MITM>` trong `<bản sao>/tests` | 0 | 3 file, **13 ca pass**. |
| Lần chạy đầu `npm.cmd test -- <các suite liên quan>` trong `<bản sao>/tests` | 1 | 288 pass. Một ca lỗi ở cleanup `compatible-provider-connections` do Windows trả `EPERM` khi xóa thư mục SQLite test. Ba suite thiếu AJV lúc import. Ba suite này pass khi chạy lại với optional dependencies. Smoke HTTP độc lập xác nhận tạo node/connection và gửi request qua connection đó. |

### Danh sách test đã chọn

Các nhóm là đối số file của `npm.cmd test --`. Dùng `DATA_DIR` tạm. Nhóm chính và các smoke đặt `NEXT_TELEMETRY_DISABLED=1`, `MODEL_CATALOG_SYNC=off` và `DISABLE_BACKGROUND_TOKEN_REFRESH=1`. Smoke còn tắt request logs và observability trong environment của process.

- **Nhóm chính, thư mục `unit/`.** `auth-status`, `saml`, `glm-oauth`, `background-token-refresh`, `key-access`, `key-access-handlers`, `key-access-migration`, `model-catalog-scope`, `model-select-noauth-search`, `v1-models-combo-context`, `combo-routing`, `combo-request-scoped-fallback`, `cached-token-usage`, `usage-api-key-attribution`, `quota-auto-ping`, `gateway-quota-usage`, `embeddingsCore`, `embedding-usage-persistence`, `image-generation`, `stt-multipart-undici`, `audio-voices-internal-auth`, `xai-video-handler`, `cloudflare-systemone`, `proxy-pool-selection`, `headroom`, `pxpipe`, `tunnel-pid-ownership`, `jina-reader-fetch`. Thư mục `translator/` có thêm `golden-request` và `golden-response-stream`. Mỗi tên dùng hậu tố `.test.js`.
- **Nhóm bổ sung, thư mục `unit/`.** `cli-connect.test.js`, `xquik-search-provider.test.js`, `translator-request-normalization.test.js`, `provider-pricing-claude-fable.test.js`, `codex-stt-persisted-refresh.test.js`, `codex-image-usage-persistence.test.js`.
- **Nhóm count/reset/MITM, thư mục `unit/`.** `count-tokens.test.js`, `codex-reset-credits.test.js`, `antigravity-mitm.test.js`.

## Điểm cần đối chiếu khi dùng tài liệu hoặc test

- Trang Providers có hành động thử kết nối riêng. Tạo connection 201 xác nhận đã lưu. Route thử có thể trả HTTP 200 với `valid:false`, nên cần đọc payload để biết upstream có dùng được. [Trang Providers](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/%28dashboard%29/dashboard/providers/page.js) · [Tạo connection](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/providers/route.js) · [Test connection](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/providers/%5Bid%5D/test/route.js)
- `/api/init` có tên và comment mô tả khởi tạo, còn handler chỉ trả text. App khởi tạo qua instrumentation, server layout và adapter DB. [Init route](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/init/route.js) · [Bootstrap](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/shared/services/bootstrap.js) · [Driver](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/driver.js)
- Test embeddings cloud tham chiếu `cloud/src/handlers/embeddings.js`, đường dẫn vắng trong checkout. [Test cloud](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/embeddings.cloud.test.js)
- Ba ca normalization kỳ vọng text thuần là chuỗi và nhận mảng/object. Ca NDJSON kỳ vọng một object và nhận `null`. Fixture STT refresh kỳ vọng 200 và nhận 503. Nguyên nhân còn mở. [Translator test](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/translator-request-normalization.test.js) · [STT test](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/codex-stt-persisted-refresh.test.js)
- Usage cost tính từ token và bảng giá. Quota hiển thị theo connection do upstream trả. Cấp gói, trừ số dư và đối soát là các bước cần làm rõ riêng cho Rouca. [Usage repo](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/usageRepo.js) · [Quota route](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/usage/%5BconnectionId%5D/route.js) · [Đối chiếu gói Rouca](11-managed-quota-gap.md)

## Giới hạn kiểm chứng

HTTP chạy trên Next dev với SQLite và upstream loopback. OAuth/IdP, free provider, quota/reset thật, service ngoài, tunnel, plugin host, CLI đóng gói và production wrapper có mức bằng chứng ghi ở từng luồng. Các nhánh phụ thuộc provider hoặc vận hành thật cần fixture hoặc môi trường riêng để xác nhận. Trạng thái test được ghi theo lần chạy thực tế, kể cả lỗi môi trường và sai khác assertion.
