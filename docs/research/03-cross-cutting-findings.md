# Các cơ chế xuyên suốt và giới hạn khi xây Rouca SaaS

**Bước 5 · PARTIALLY VERIFIED · 9router `5ae63d22847e07042e235b40e1d926b65e509013`.** Phạm vi là gateway và API quản trị tại checkout này. Các phát hiện phân biệt hành vi đã quan sát, hệ quả khi triển khai SaaS và những câu hỏi còn cần kiểm chứng. Orca là tham chiếu cho giai đoạn agent, ngoài phạm vi đánh giá bước này. [Đề cương](00-research-brief.md) · [Baseline](01-source-baseline.md) · [Bản đồ codebase](02-codebase-map.md) · [35 luồng và bằng chứng bước 4](flows/README.md)

## Thứ tự ưu tiên

- **P0** cần xác minh hoặc xử lý trước khi phục vụ nhiều khách hàng. Với quota do Rouca cấp, điều kiện P0 áp dụng trước khi thu tiền hoặc cấp số dư có giá trị.
- **P1** cần có trước khi bật tính năng liên quan hoặc vận hành nhiều replica.
- **P2** phù hợp với đợt cải tiến sau khi đã có đủ tín hiệu vận hành.

**Đã quan sát local** nghĩa là có assertion chạy trên fixture hoặc smoke đã ghi. **Chắc chắn cao từ code** nghĩa là đường đọc/ghi và nhánh xử lý có thể lần theo tại commit. **Hệ quả cần kiểm chứng** dùng cho hậu quả phụ thuộc cấu hình, topology hoặc thứ tự xảy ra lỗi.

## 1. Danh tính và quyền

### AUTH-01 · Quyền sở hữu dừng ở instance

- **Hiện trạng và bằng chứng.** Cookie dashboard, token CLI và key inference có các nhánh kiểm tra riêng. Schema `providerConnections`, `apiKeys`, `combos` và usage đã rà thiếu ownership theo tenant Rouca. Provider repository tìm connection theo provider hoặc ID. Claim đăng nhập OIDC/SAML không tham gia điều kiện truy vấn này. [Guard](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/dashboardGuard.js) · [Schema](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/schema.js) · [Connections repo](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/connectionsRepo.js) · [OIDC callback](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/auth/oidc/callback/route.js)
- **Kịch bản và tác động.** Khi dùng chung instance cho nhiều tài khoản SaaS, việc cấp phiên riêng chưa tạo ra cách ly về danh sách, tra theo ID, sửa cấu hình và usage.
- **Mức chắc chắn và ưu tiên.** Cao từ code. **P0** cho mọi đường quản trị và inference có tài nguyên thuộc tenant.
- **Kiểm chứng tiếp.** Dùng hai tenant giả lập kiểm tra list/get/update/delete và selection. Bao gồm alias trùng tên, cache và job được kích hoạt từ tenant A. Mỗi ca cần assertion về query scope và dữ liệu thực thi.

### AUTH-02 · Phiên dashboard và lockout có vòng đời khác nhau

- **Hiện trạng và bằng chứng.** JWT dashboard có hạn 24 giờ. Route logout xóa cookie ở client. Guard verify chữ ký nhưng không tra bản ghi session hay version thu hồi. Lockout password theo IP dùng Map trong process. [JWT và cookie](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/auth/dashboardSession.js) · [Logout](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/auth/logout/route.js) · [Login limiter](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/auth/loginLimiter.js) · [Guard](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/dashboardGuard.js)
- **Kịch bản và tác động.** Nếu cần kết thúc mọi phiên sau thay đổi quyền, xóa cookie của một browser chỉ tác động browser đó. Qua nhiều replica hoặc restart, bộ đếm lỗi có thể khác nhau.
- **Mức chắc chắn và ưu tiên.** JWT và Map rõ từ code. Smoke trước xác nhận logout ở client, quyền thu hồi toàn cục chưa được kiểm chứng. **P1** cho session revoke và triển khai nhiều replica.
- **Kiểm chứng tiếp.** Dùng fixture với đồng hồ giả để kiểm tra expiry, thay đổi quyền, reset phiên và trạng thái lockout giữa hai replica thử.

### AUTH-03 · Listing model áp chính sách khác nhau theo giao thức

- **Hiện trạng và bằng chứng.** GET `/v1/models` lấy key context rồi lọc list. GET `/v1beta/models` dựng model từ registry và trả danh mục Gemini mà không gọi bộ lọc đó. Các route vẫn đi qua guard. Đường Gemini native có kiểm tra key/policy khi inference. [Model list v1](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/models/route.js) · [Model list v1beta](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1beta/models/route.js) · [Gemini forwarding](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1beta/models/%5B...path%5D/route.js)
- **Kịch bản và tác động.** Một SDK có thể thấy model trong v1beta rồi không dùng được với policy của key hiện tại. Nếu hiển thị model là một phần của entitlement SaaS, danh mục giữa hai giao thức sẽ thiếu nhất quán.
- **Mức chắc chắn và ưu tiên.** Cao từ code cho sự khác biệt ở listing. Kết quả chính sách đầy đủ qua HTTP production còn mở. **P1** trước khi bật Gemini compatibility.
- **Kiểm chứng tiếp.** So contract hai route bằng một registry thu nhỏ và hai policy giả lập. Xác nhận cả khả năng khám phá và khả năng gọi của từng model.

## 2. Tính đúng đắn dữ liệu

### DATA-01 · Các thay đổi liên bảng của provider node có thể commit từng phần

- **Hiện trạng và bằng chứng.** Repository có transaction cho từng update connection và update/delete node. Route PUT lưu node rồi cập nhật metadata của các connection. DELETE xóa connection theo provider ID trước, sau đó mới xóa node và custom model liên quan. Key và tên combo có `UNIQUE` trong schema. [Node route](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/provider-nodes/%5Bid%5D/route.js) · [Node repo](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/nodesRepo.js) · [Connection repo](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/connectionsRepo.js) · [Schema](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/schema.js)
- **Kịch bản và tác động.** Lỗi ở một lần cập nhật connection sau khi node đã đổi có thể để các account dùng cấu hình endpoint khác nhau. Lỗi ở bước xóa node có thể để node tồn tại sau khi các connection đã mất.
- **Mức chắc chắn và ưu tiên.** Ranh giới commit rõ từ code. Hệ quả phụ thuộc vị trí lỗi và chưa tiêm lỗi vào route. **P1** trước khi cho khách hàng sửa custom node đang phục vụ.
- **Kiểm chứng tiếp.** Với fixture SQLite, làm repository báo lỗi tại lượt cập nhật thứ hai. Xác nhận response, dữ liệu còn lại và kết quả khi thao tác được thử lại.

### DATA-02 · Usage gộp theo dấu hiệu trùng, chưa có định danh request bền

- **Hiện trạng và bằng chứng.** Trước khi ghi trong transaction, repo so timestamp, provider, model, connection, key, input và output token. Bản ghi khớp bỏ qua tăng tổng và có thể bổ sung endpoint đang trống. Phép trùng không gồm endpoint hoặc request ID. History, tổng theo ngày và bộ đếm lifetime cập nhật cùng transaction khi có insert. Đây là phần bổ sung cho nhận xét bước 4 về nhóm hiển thị gần đây. [Usage repo](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/usageRepo.js) · [Schema](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/schema.js) · [Luồng usage](flows/09-usage.md)
- **Kịch bản và tác động.** Hai event giả lập cùng dấu hiệu nhưng khác endpoint được tính một lần. Đổi timestamp 1 ms tạo thêm row. Nếu ứng dụng dùng số liệu này để tính tiền, gửi lại cùng giao dịch và hai request thực sự độc lập có thể bị phân loại sai.
- **Mức chắc chắn và ưu tiên.** Đã quan sát trực tiếp với SQLite. **P0** nếu dùng usage làm cơ sở trừ quota thương mại. **P1** nếu chỉ trình bày analytics.
- **Kiểm chứng tiếp.** Dùng ID request và ID attempt giả lập để kiểm tra ca retry, hai request song song và hai endpoint. Xác minh bất biến tổng ngày, lifetime và nguồn sự kiện sau restart.

### DATA-03 · Ranh giới idempotency thay đổi theo loại thao tác

- **Hiện trạng và bằng chứng.** Handler chat đã rà không đọc idempotency key. Video chuyển key do client cung cấp ở nhánh có credential, nhánh no-auth truyền null. Codex reset tạo UUID mới ở mỗi POST và dùng lại UUID đó khi retry nội bộ sau refresh. [Chat handler](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/chat.js) · [Video handler](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/videoGeneration.js) · [Codex reset](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/usage/%5BconnectionId%5D/codex-reset-credits/route.js)
- **Kịch bản và tác động.** Upstream có thể đã nhận request khi client mất kết nối. Gửi HTTP mới khi chưa biết kết quả có thể tạo cuộc gọi hoặc lần đổi credit khác. Khả năng dedup video còn tùy adapter/upstream.
- **Mức chắc chắn và ưu tiên.** Cao với phạm vi của ID và nhánh truyền header. Hệ quả tính phí ở provider thật chưa kiểm chứng. **P0** cho thao tác tính tiền hoặc có side effect thương mại.
- **Kiểm chứng tiếp.** Upstream giả lập đánh dấu đã nhận nhưng ngắt response. Ghi số lượt gọi, ID logic và trạng thái cuối của mỗi attempt.

## 3. Tác vụ nền và tích hợp

### JOB-01 · Scheduler phối hợp trong process

- **Hiện trạng và bằng chứng.** Background refresh có `started` và guard tick, đọc connection active rồi refresh tuần tự. Auto-ping có timer, flag đang chạy và metadata thời điểm/cooldown của connection. Auth routing có mutex trong process. Repository merge credential trong SQLite transaction. [Refresh job](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/services/backgroundTokenRefresh.js) · [Auto-ping](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/shared/services/quotaAutoPing.js) · [Selection mutex](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/services/auth.js) · [Connection repo](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/connectionsRepo.js)
- **Kịch bản và tác động.** Hai replica cùng thấy connection đến hạn có thể bắt đầu refresh trước khi ghi kết quả. Token xoay vòng hoặc trạng thái stale có thể dẫn tới thêm lượt refresh hoặc yêu cầu đăng nhập lại. Các job hiện quét lại theo state khi chạy.
- **Mức chắc chắn và ưu tiên.** Phạm vi guard rõ từ code. Race đa replica chưa được tái hiện. **P1** khi dùng OAuth ở nhiều replica.
- **Kiểm chứng tiếp.** Dùng provider xoay token giả lập, dừng replica sau khi nhận token mới và trước ghi SQLite. Chạy thêm refresh từ inference và quota API để kiểm tra cùng một connection.

### JOB-02 · Retry nhiều tầng và kết thúc stream

- **Hiện trạng và bằng chứng.** BaseExecutor đặt connect timeout, cấu hình retry theo status và giới hạn theo URL. Core có nhánh retry sau refresh. Handler có thể chuyển account, combo có thể chuyển model và chờ theo cooldown. SSE có stall timeout, xử lý cancel và terminal event. [Executor](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/executors/base.js) · [Core](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/handlers/chatCore.js) · [Chat dispatch](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/chat.js) · [Combo](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/services/combo.js) · [Stream lifecycle](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/utils/streamHandler.js)
- **Kịch bản và tác động.** Một yêu cầu có thể đi qua nhiều URL, account và combo seat trước khi kết thúc. Khi client ngắt hoặc stream treo, code theo từng tầng ảnh hưởng đến thời gian giải phóng, số lần upstream bị gọi và usage còn ghi được.
- **Mức chắc chắn và ưu tiên.** Cao với từng cơ chế. Timeout tổng, cancel và số attempt sau khi phối hợp các tầng còn cần đo. **P1** cho SSE và fallback đa provider.
- **Kiểm chứng tiếp.** Fixture upstream lần lượt trả 429, giữ headers, giữ stream sau chunk đầu và đóng socket. Assert số lần chuyển route, thời gian, terminal event và usage. Giữ số request thấp, chạy loopback.

### JOB-03 · Request details có thể đến muộn hoặc mất một batch

- **Hiện trạng và bằng chứng.** Repo giữ request details trong buffer RAM rồi flush theo ngưỡng/timer. Khi flush, nó rút batch trước khi ghi và catch lỗi mà không đưa batch đó vào lại. SQLite transaction chỉ bảo vệ những mục được ghi cùng batch. Fixture đọc ngay sau enqueue từng thấy danh sách rỗng, sau flush đọc được record. [Request details repo](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/requestDetailsRepo.js)
- **Kịch bản và tác động.** Process dừng trước flush hoặc lỗi DB giữa lúc flush có thể làm mất chi tiết xác định nguyên nhân của request. Các số liệu usage khác có thể đã commit.
- **Mức chắc chắn và ưu tiên.** Độ trễ quan sát được qua fixture. Mất batch khi DB lỗi dựa trên source. **P1** nếu dùng làm audit hoặc dữ liệu hỗ trợ có cam kết.
- **Kiểm chứng tiếp.** Tiêm lỗi ghi trên SQLite thử, restart sau enqueue và kiểm tra drain khi shutdown. Xác định chính sách chấp nhận mất log theo loại dữ liệu.

## 4. Bảo mật và dữ liệu nhạy cảm

### SEC-01 · Gateway key có thể xuất hiện trong khóa thuộc tính JSON của usage

- **Hiện trạng và bằng chứng.** `apiKeys` lưu giá trị key có thể đọc lại. Usage giữ key trong lịch sử và nhóm theo giá trị đầy đủ. Stats gán trường `apiKeyMasked` vào value nhưng dùng group key chứa giá trị đầy đủ làm tên thuộc tính trong `byApiKey`. Route stats serialize object đó. Test attribution hiện kiểm tra hai bucket độc lập. Fixture mới xác nhận JSON của `byApiKey` vẫn chứa chuỗi synthetic ở `24h` và `7d`. [Key repo](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/apiKeysRepo.js) · [Usage repo và nhóm theo key](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/usageRepo.js) · [Stats route](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/usage/stats/route.js) · [Attribution test](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/usage-api-key-attribution.test.js)
- **Kịch bản và tác động.** Khi cấp usage viewer, export analytics hoặc gửi response qua tích hợp khác, credential có thể đi theo object dù giao diện dùng nhãn đã che. Phát hiện giới hạn ở đường dữ liệu và serialization đã quan sát.
- **Mức chắc chắn và ưu tiên.** Đã quan sát local với key giả lập, quyền truy cập ở production chưa kiểm chứng. **P0** trước khi tái sử dụng đường stats hoặc mở usage cho người ngoài owner.
- **Kiểm chứng tiếp.** Kiểm tra serialized response và export theo mọi kỳ, với ID ổn định phi credential. Assertion cần xét cả tên thuộc tính lẫn giá trị.

### SEC-02 · Lọc dữ liệu trả về khác với dữ liệu được lưu

- **Hiện trạng và bằng chứng.** Provider response mapper bỏ một số trường credential top-level. Connection repo ghi auth fields trong JSON data và export đọc chúng từ bảng. Khi bật request details, repo bỏ header nhạy cảm theo tên và ghi các trường request/provider/response đã giới hạn kích thước. Route danh sách thay payload bằng placeholder. File logger có đường ghi nội dung riêng khi bật. [Provider response mapper](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/providerConnectionResponse.js) · [Connection repo](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/connectionsRepo.js) · [DB export](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/index.js) · [Request details repo](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/requestDetailsRepo.js) · [Details API](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/usage/request-details/route.js) · [File logger](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/utils/requestLogger.js)
- **Kịch bản và tác động.** Một lần bật debug, sao lưu hoặc chuyển file có thể giữ credential, prompt và output trong tầng lưu trữ. Truncation giới hạn dung lượng theo trường, nội dung ngắn vẫn được lưu. Fixture ghi body synthetic trong SQLite, xóa header auth và xác nhận route trả placeholder.
- **Mức chắc chắn và ưu tiên.** Cao cho đường file/DB đã đọc, fixture xác nhận details repo và route. **P0** cho credential và chính sách lưu dữ liệu khách hàng. **P1** cho việc cho phép debug.
- **Kiểm chứng tiếp.** Dùng marker synthetic tại header, body, nested provider metadata và lỗi, so từng đầu ra API, file log, backup và retention. Làm riêng cho đường bật debug.

### SEC-03 · Kiểm tra đích outbound và upload phụ thuộc entrypoint

- **Hiện trạng và bằng chứng.** Web fetch chạy kiểm tra URL có DNS. Custom provider validate dùng phép kiểm tra URL đồng bộ cho caller từ xa, wrapper timeout là `Promise.race`. Các helper có lớp xử lý redirect riêng. STT parse multipart trước kiểm tra key tại handler, còn guard có thể kiểm tra sớm ở lớp Next. Proxy Next có cấu hình body limit mặc định `128mb`; đường STT kiểm tra trường file hiện diện và chuyển sang adapter. [Web fetch](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/fetch.js) · [URL guard](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/shared/utils/ssrfGuard.js) · [Provider validation](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/provider-nodes/validate/route.js) · [STT handler](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/stt.js) · [Next config](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/next.config.mjs)
- **Kịch bản và tác động.** Khi SaaS cho khách nhập URL hoặc upload, khác biệt giữa lớp guard, parser và adapter ảnh hưởng chính sách egress và lượng bộ nhớ trước khi từ chối. Timeout của response wrapper cũng cần tách khỏi việc hủy tác vụ mạng.
- **Mức chắc chắn và ưu tiên.** Khác biệt về hàm gọi và thứ tự rõ từ code. Tác động mạng, DNS và bộ nhớ còn phụ thuộc triển khai. **P0** nếu mở custom endpoint hoặc upload cho khách hàng.
- **Kiểm chứng tiếp.** Dùng resolver, HTTP fixture và file nhỏ giả lập để kiểm tra hợp đồng validate, cancel, kích thước cho phép và từ chối sớm theo cấu hình dự kiến. Kiểm tra tài nguyên đã giải phóng sau timeout.

## 5. Vận hành

### OPS-01 · Health HTTP và database readiness là hai tín hiệu riêng

- **Hiện trạng và bằng chứng.** `/api/health` trả `{ok:true}` trực tiếp. DB khởi tạo lười khi adapter được dùng. Migration chạy theo version, rồi additive sync. Lỗi thêm cột có nhánh cảnh báo và tiếp tục. Compose khai báo restart và volume. [Health](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/health/route.js) · [Adapter](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/driver.js) · [Migration](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/migrate.js) · [Compose](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/docker-compose.yml)
- **Kịch bản và tác động.** Rollout có thể nhận health 200 trước khi route đầu dùng DB. Máy triển khai chỉ dựa vào health có thể chuyển traffic trong khi persistence chưa kiểm tra xong.
- **Mức chắc chắn và ưu tiên.** Cao từ code. Smoke bước 4 xác nhận health và CRUD trên DB tốt. Ca lỗi DB qua production wrapper chưa chạy. **P1** trước khi rollout nhiều replica.
- **Kiểm chứng tiếp.** Khởi động bản sao với DB trống và DB fixture không ghi được. So liveness, request đọc DB và trạng thái migration. Thử tương thích bản schema cũ giữa hai phiên bản rollout.

### OPS-02 · Export cấu hình và backup migration khôi phục phạm vi khác nhau

- **Hiện trạng và bằng chứng.** JSON export/import gồm nhóm cấu hình và các KV scope tường minh. Import thay nhóm cấu hình trong transaction và giữ usage tại DB đích. Safety backup migration bỏ `requestDetails`, giữ ba bản và tiếp tục khi pre-schema backup thất bại. [DB import/export](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/index.js) · [Migration](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/migrate.js) · [Safety backup](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/backup.js)
- **Kịch bản và tác động.** Export cấu hình rồi đưa sang DB mới không mang theo history/tổng hợp. Import vào DB cũ có thể giữ usage của cấu hình trước đó. Nếu dùng analytics để đối soát quota, hai trường hợp này có kết quả khác nhau.
- **Mức chắc chắn và ưu tiên.** Fixture xác nhận export bỏ bảng usage và import giữ usage cũ. Khả năng restore snapshot triển khai chưa chạy. **P1**, thành **P0** nếu cần khôi phục hồ sơ tính tiền.
- **Kiểm chứng tiếp.** Diễn tập restore tới DB mới và DB đã có dữ liệu. Kiểm tra row count, scope, liên hệ ID và dấu mốc usage. Ghi thời điểm mất dữ liệu gần nhất có thể phục hồi.

### OPS-03 · Stats SSE theo process và số liệu usage best effort

- **Hiện trạng và bằng chứng.** Pending/ring và `statsEmitter` nằm trong process. SSE route nghe event local và có cache snapshot. Repository catch lỗi ghi usage. Core có đường chỉ ghi khi có số liệu hoặc dùng token estimate ở stream. [Usage repo](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/usageRepo.js) · [Stats SSE](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/usage/stream/route.js) · [Usage helper](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/handlers/chatCore/requestDetail.js) · [Stream usage](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/open-sse/utils/stream.js)
- **Kịch bản và tác động.** Dashboard nối replica A có thể nhận event khác replica B đang xử lý request. HTTP 200 có thể tồn tại cùng một bản ghi usage chưa có. Đếm từ dashboard thiếu mẫu số đáng tin khi dùng làm SLO hoặc đối soát.
- **Mức chắc chắn và ưu tiên.** Cao về vòng đời theo process và nhánh catch. Độ trễ/độ thiếu trong production chưa đo. **P1** trước khi dùng stats cho alert hoặc cam kết tính đủ.
- **Kiểm chứng tiếp.** Kết nối SSE tới fixture A, ghi qua fixture B, đo snapshot và event. Tiêm lỗi lưu sau một response thành công rồi kiểm tra tín hiệu lỗi và khả năng truy vết.

### OPS-04 · Cùng cấu hình triển khai có thể lấy bản build khác nhau

- **Hiện trạng và bằng chứng.** Compose dùng tag `latest` cho 9router và Headroom. Dockerfile của 9router cài phụ thuộc qua `npm install` từ manifest. Checkout khảo sát thiếu npm lockfile được Git theo dõi. [Compose](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/docker-compose.yml) · [Dockerfile](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/Dockerfile) · [Baseline dependency](01-source-baseline.md)
- **Kịch bản và tác động.** Hai node được tạo ở hai thời điểm có thể kéo image hoặc giải dependency khác. Khi cần quay lại sau lỗi, cùng tệp Compose chưa xác định được artifact cũ và mức tương thích với schema đã chạy.
- **Mức chắc chắn và ưu tiên.** Tag và lệnh build rõ từ code. Chưa đo sai khác giữa hai image production. **P1** trước khi dùng rollout tự động.
- **Kiểm chứng tiếp.** Lưu digest và manifest dependency của mỗi bản phát hành thử. Dùng DB fixture để diễn tập upgrade rồi rollback về đúng image đã ghi nhận.

## 6. Kiểm thử

### TEST-01 · Test đang bảo vệ một số quy tắc, còn thiếu hợp đồng xuyên lớp

- **Hiện trạng và bằng chứng.** Smoke bước 4 đã chạy guard, key revoke, chat JSON/SSE và usage với upstream loopback. Lượt bước 5 chạy test migration, key policy migration, attribution usage và scheduler. Test redaction có sẵn sao chép logic để test riêng. Fixture bổ sung gọi route thật trên request detail giả lập và kiểm tra cả dữ liệu lưu. Test cloud embeddings trỏ tới source vắng trong checkout. Bước 4 còn 4 mismatch translator và 1 mismatch STT refresh. [Bằng chứng bước 4](flows/README.md) · [Migration chain](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/db-migration-chain.test.js) · [Key access migration](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/key-access-migration.test.js) · [Test redaction hiện có](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/request-details-redaction.test.js) · [Cloud embeddings test](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/embeddings.cloud.test.js)
- **Kịch bản và tác động.** Unit test xanh vẫn có thể để lọt vấn đề ở serializer, sự phối hợp guard/route hoặc hai worker cùng dùng một credential. Mismatch provider-specific cản việc dùng test đó làm chuẩn hồi quy.
- **Mức chắc chắn và ưu tiên.** Đã quan sát trạng thái từng lần chạy. Nguyên nhân mismatch ở bước 4 còn mở. **P0** cho ca cô lập tenant, serialize secret và metering. **P1** cho kiểm thử restart, OAuth refresh đa replica và cancel SSE.
- **Kiểm chứng tiếp.** Chọn một ca âm cho mỗi trust boundary, một ca lỗi giữa hai transaction và một ca restart. Kiểm tra qua entrypoint thật và xác nhận dữ liệu, kể cả khi HTTP response vẫn thành công.

## Kết quả kiểm chứng bước 5

| Lệnh và CWD | Exit | Bằng chứng |
|---|---:|---|
| `git rev-parse HEAD`, `git status --short` trong `9router/` và `orca/` | 0 | Baseline giữ nguyên. Hai working tree sạch. |
| `npm.cmd test -- unit/cross-cutting-local-fixture.test.js unit/db-migration-chain.test.js unit/key-access-migration.test.js unit/usage-api-key-attribution.test.js unit/background-token-refresh.test.js unit/quota-auto-ping.test.js unit/request-details-redaction.test.js` trong `<bản sao 9router>/tests` của bước 4 | 0 | 7 file, 53 ca pass. Fixture dùng SQLite tạm, xác minh dấu hiệu gộp usage và phạm vi import/export. |
| `npm.cmd test -- unit/cross-cutting-observability-fixture.test.js` trong cùng bản sao | 0 | 2 ca pass. Dùng key và nội dung synthetic. Đối chiếu object thống kê ở hai kỳ và route details sau khi batch đã ghi vào DB. |

Fixture observability ban đầu gặp lỗi harness và đọc trước khi flush. Lượt cuối gọi route thật và chờ dữ liệu được lưu trong SQLite. Các fixture bổ sung chỉ nằm trong bản sao thử, dùng dữ liệu tổng hợp. Các tình huống đa replica, DB lỗi giữa transaction, sự cố upstream và rollout production là bước kiểm chứng tiếp đã ghi theo phát hiện.
