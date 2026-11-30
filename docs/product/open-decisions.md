# Sổ cập nhật quyết định Rouca

**29/11/2026 · Phản hồi OD-01–OD-09.** Nội dung đã chốt trong bảng áp dụng cho PRD và phạm vi MVP. Các giá trị bạn nêu dưới dạng đề xuất được ghi làm mốc kiểm chứng. Phản hồi OD-01 cập nhật phần phạm vi inference của B3/B7 trong sổ quyết định ban đầu. [Sổ quyết định A1–E7](../references/Rouca-Quyet-dinh-da-chot.docx) · [PRD](prd.md) · [Phạm vi và nghiệm thu](mvp-scope.md)

## Quyết định đã chốt và phần còn mở

| ID | Nội dung áp dụng | Phần cần chốt hoặc kiểm chứng |
|---|---|---|
| **OD-01 · API và client** | MVP có Chat Completions, Messages và Responses. Fallback chéo chỉ trên Chat Completions, giữa OpenAI ↔ Gemini, opt-in theo alias. Claude Code kiểm thử Messages, Codex CLI kiểm thử Responses, một client dùng OpenAI SDK kiểm thử Chat. Giữ `GET /v1/models` theo phạm vi trước đó. | Chọn phiên bản/model cho từng client và kiểm chứng những request thực sự cần để hoàn thành tác vụ. Lập ma trận credential upstream theo provider và xác minh điều khoản trước khi bật OAuth upstream. Kiểm tra contract của hai đích Chat trước khi cho fallback. |
| **OD-02 · Đăng ký và vận hành** | Tự đăng ký bằng GitHub OAuth. Tài khoản GitHub phải đã tạo trên 30 ngày và có email chính đã được GitHub xác minh. Khôi phục quyền owner qua địa chỉ email chính đã xác minh tại lúc đăng ký. Tối đa 30 người dùng, 20 USD/tháng cho hạ tầng và vận hành gồm Cloud VPS, Database/Redis, KMS, và 8–10 giờ hỗ trợ/tuần. | Đặc tả bằng chứng sở hữu inbox, thời hạn và cách thu hồi quyền khôi phục đã cấp. Kiểm tra đăng ký đồng thời ở ngưỡng 30. Lập dự toán trọn gói theo tải pilot. Số phút/người là quy đổi khi chia hết quỹ giờ, cần đo thực tế để phân bổ giờ sửa lỗi và thu phản hồi. |
| **OD-03 · Thu hồi trong stream** | Thu hồi key hủy stream đang chạy và chặn lần gọi mới trước upstream. Tối đa 5 giây từ lúc server nhận revoke hợp lệ đến lúc dừng phát qua gateway và yêu cầu hủy upstream. | Kiểm chứng ở cả ba giao diện. Chi tiết tín hiệu kết thúc theo client và cách áp nguồn usage dở dang khi upstream vẫn tính phí cần contract test. |
| **OD-04 · Thanh toán** | Pilot chưa tích hợp thanh toán. Phí inference BYOK đi qua tài khoản provider của owner. | Đề xuất một cấu hình quyền pilot, hiển thị số key/connection đã dùng. Chốt con số sau số đo Phase 0. Quyền alert, giá gói và mốc tích hợp thanh toán thuộc quyết định sau. |
| **OD-05 · Region và dữ liệu** | Khách pilot ở Việt Nam. Ưu tiên một region Singapore, chọn cloud và KMS theo khu vực và ngân sách. Usage 90 ngày chung, mọi tầng khác cần duyệt. MVP có đóng tài khoản, xóa credential ngay khỏi kho hoạt động và xóa usage tối đa 7 ngày. Log và backup giữ tối đa 30 ngày. Restore áp lại danh sách xóa. Debug capture ngoài MVP. | Chọn cloud/KMS, kiểm chứng các mốc xóa và quy trình lifecycle. Diễn tập restore bản sao tạo trước khi đóng tài khoản. Danh sách xóa cần còn hiệu lực trong suốt thời gian có bản sao có thể khôi phục chứa dữ liệu đó. |
| **OD-06 · Phục hồi** | **Đề xuất để diễn tập** là RPO 24 giờ và RTO 8 giờ cho pilot, xem lại sau lần restore đầu. Credential và trạng thái key có ưu tiên cao hơn usage. | Đo mất dữ liệu và thời gian phục hồi theo nhóm credential/key, cấu hình và usage. Chứng minh vẫn truy cập được KMS. Nếu chọn DB quản lý, so sánh khả năng phục hồi theo thời điểm và chi phí thực trước khi nhận mốc thấp hơn. |
| **OD-07 · Ranh giới request** | **Baseline đề xuất cho ngày đầu** gồm text, `stream` kèm `include_usage`, function `tools`/`tool_choice`, `max_tokens`, `temperature`, `top_p`, `stop`. Ảnh, audio và file nằm ngoài baseline. | Xác minh theo giao diện. Danh sách trường là điểm xuất phát cho Chat, Messages và Responses dùng trường/sự kiện đúng contract của chúng, kể cả tín hiệu usage trong stream. Với CLI đại diện, xác định capability thực sự cần. Chốt body limit, deadline, số attempt và lớp lỗi được retry/fallback. |

**Căn cứ cho GitHub OAuth.** GitHub cung cấp thời điểm tạo tài khoản trong hồ sơ và các cờ `primary`, `verified` trong API email đã xác thực. Đặc tả có thể kiểm tra tuổi và email qua dữ liệu GitHub trả về, kể cả trường hợp email chính đặt riêng tư. [Hồ sơ người dùng GitHub](https://docs.github.com/en/rest/users/users#get-the-authenticated-user) · [Email người dùng GitHub](https://docs.github.com/en/rest/users/emails#list-email-addresses-for-the-authenticated-user)

**Phần Custom URL của OD-01.** E1 cho phép nhập base URL tương thích. Còn mở việc owner chỉ được chọn host duyệt sẵn hay được cấu hình host công cộng khác. Đề xuất gắn credential với provider và origin đã xác minh, dùng credential riêng cho custom URL và yêu cầu xác nhận lại khi đổi đích nhận. Quy tắc áp dụng cả lúc test, chỉnh URL, redirect và fallback. Ma trận công bố hỗ trợ chỉ gồm route Rouca đã kiểm chứng.

## Mốc quyết định sau spike hoặc sau MVP

| ID | Hướng đã nêu | Bằng chứng cần trước quyết định |
|---|---|---|
| **OD-08 · Reuse sau spike** | Đề xuất spike giới hạn thời gian cho đường OpenAI-compatible. Viết adapter hẹp nếu việc trích code kéo theo registry, runtime config và usage của ứng dụng. Translator 9router chỉ dùng để tham chiếu fixture cho adapter Anthropic. | Đếm module/import kéo theo, ghi notice MIT và dependency, chạy golden tests JSON/SSE qua mock upstream. Ghi bốn mismatch translator đã thấy và fixture nào có giá trị tham chiếu. Chốt reuse helper/adapter còn lại sau spike. [Bằng chứng nguồn](../research/04-source-assessment.md) |
| **OD-09 · Quota thương mại** | **Đề xuất** reset vào đầu tháng theo UTC+7 cố định và hiển thị mốc trên dashboard. Hold hết hạn sau deadline cộng khoảng đệm. Khi vẫn thiếu usage, đề xuất giải phóng hold và Rouca chịu chênh lệch trong trần theo kích cỡ hold. BYOK hoàn thiện trước khi mở quota thương mại. | Chốt khoảng đệm và trần chênh lệch, cách đối soát usage đến muộn và xử lý khi trần bị chạm. Trước khi mở, có fixture cho tranh số dư, retry và chống trừ trùng, có trần chi phí và có căn cứ xác nhận quyền thương mại với từng upstream được bán. |

## Giả thuyết kiểm chứng trong pilot

- Người dùng chấp nhận giao credential upstream cho SaaS. Quan sát tỷ lệ kết nối thành công và hỏi lý do từ chối theo provider và phương thức cấp credential.
- Người dùng nhận giá trị khi gọi được từ client đang sử dụng, truy lại lượt gọi và hiểu chuyện gì xảy ra khi retry. Đo tỷ lệ kích hoạt và quay lại theo ba giao diện.
- Có thể phục vụ tối đa 30 người trong trần hạ tầng và quỹ giờ hỗ trợ. Đo chi phí thực và giờ xử lý lỗi theo integration trước khi tăng quy mô.

**Có thể bắt đầu đặc tả MVP** từ các quyết định ở bảng trên. Trước khi khóa contract từng giao diện, cần có kết quả từ ba client. Trước Pilot, cần xác minh các mốc xóa đã chốt, cấu hình cloud/KMS trong ngân sách và kết quả diễn tập phục hồi.

## Sau review bước 10 · 30/11/2026

Các quy tắc bên dưới áp dụng cho pilot theo phản hồi chốt ca biên. Cột cuối ghi phần cần đo hoặc phần còn mở. Quy tắc cách ly tenant, ba client đã chọn và yêu cầu giữ hiệu lực thu hồi khi restore là căn cứ cho mọi phương án. [Báo cáo review](../review/spec-review.md) · [Ma trận từng FR](../review/traceability-matrix.md)

| OD và phần phụ thuộc | Câu hỏi cần giải quyết | Bằng chứng để đóng |
|---|---|---|
| OD-01 · R01/R04 | Grant theo giao diện. Xóa alias cuối để key active với 0 grant. Khi cấp key mới cần ít nhất 1 grant. | AC-007-03/04. Khôi phục alias bằng ID mới không cấp lại quyền cũ. |
| OD-05/06 · R02/R17 | Restore khóa phạm vi dưới floor. Hiệu lực qua thảm họa bắt đầu khi marker đã ghi bền và công bố trong journal. Nếu chưa có marker khi mất VPS, owner gửi lại lệnh sau restore. | AC-015-04–06. Thử mất VPS trước marker, sau ghi object chưa công bố head và sau head trước response. |
| OD-01/07 · R03/R09 | Chỉ retry/fallback hợp lệ trước byte nội dung hoặc tool delta đầu tiên. Buffer event mở đầu có giới hạn. Sau khi đã phát nội dung, kết thúc luồng khi lỗi. | R03 còn mở whitelist và contract qua Rouca. Nhóm lỗi retry sau dispatch có thể đã tính phí, ngưỡng buffer và trần attempt còn mở. [Spike](../review/r03-client-spike.md) |
| OD-02/03 · R05/R06/R15 | Retry cấp key cùng ý định nhận 409 kèm keyId và maskedKey. Recovery 503 do journal cần xin link mới sau đối soát. Hủy stream tối đa 5 giây. | AC-002-04, AC-006-03/04. Đo từ lúc server nhận yêu cầu revoke hợp lệ tới lúc ngừng phát và gửi abort. p95 ≤1 giây là mục tiêu thử. |
| OD-02/04 · R11/R14 | Đóng tài khoản không hoàn slot. Giữ dấu băm có khóa của GitHub ID trong đợt pilot để chặn đăng ký lại. Entitlement đếm pending/tested/active/cooldown ở connection và active ở key, gồm đối tượng còn sống đang review_required. Revoked không tính. | AC-001-04 và AC-011-01. Số key/connection cho mỗi tenant vẫn còn mở. |
| OD-05 · R10/R12 | Request đã nhận tiếp tục theo policy hiện hành khi xóa riêng usage, kể cả fallback đủ điều kiện. Cấm ghi lại lịch sử thuộc epoch cũ. Usage sau khi khóa tenant vì đóng ≤7 ngày. Log/backup ≤30 ngày. Spool dọn ngay sau replay được commit hoặc xác nhận loại bỏ. | AC-010-03, AC-012-02/04, AC-013-02, AC-015-03. Phạm vi chi tiết và hạn hoàn tất của xóa thủ công vẫn theo FR-012. |
| OD-01 · R13 | Ngày đầu chỉ API key của OpenAI/Anthropic/Gemini. OAuth upstream và custom URL tắt khi mở pilot. Nếu một phương thức từng mở bị tắt, revoke connection đang dùng phương thức bị tắt và hiển thị lý do trên web. GitHub OAuth đăng nhập vẫn hoạt động. | AC-004-05/06 và AC-005-04. Ma trận OAuth, phạm vi host custom và điều kiện mở sau ngày đầu vẫn chờ duyệt. |

R07 dùng cùng cổng theo thứ tự tenant → connection cho refresh, test và inference, với abort handle cho cả ba. R08 định nghĩa một bảng ánh xạ hợp lệ cho trạng thái attempt trên API. Cả hai chờ chạy nghiệm thu trên implementation. [Thiết kế](../design/architecture.md) · [Kịch bản](acceptance-scenarios.md)
