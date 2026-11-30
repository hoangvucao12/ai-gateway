# Rouca · PRD cho lần phát hành BYOK

**Bước 7 · 29/11/2026 · Cập nhật theo phản hồi OD-01–OD-09.** Rouca giúp developer cá nhân tại Việt Nam dùng credential của mình để gọi model qua một base URL với ba giao diện API, giới hạn model theo từng gateway key và tra cứu kết quả. Pilot gồm API và web quản trị trên cloud. Chủ tài khoản trả tiền inference trực tiếp cho provider. Pilot chưa tích hợp thanh toán Rouca.

## Căn cứ và cách đọc

| Nhãn | Ý nghĩa |
|---|---|
| **Đã chốt** | Quyết định của Hoàng Vũ ngày 29/11/2026. Mã A1–E7 dẫn tới [sổ quyết định](../references/Rouca-Quyet-dinh-da-chot.docx). Phản hồi mới cập nhật phạm vi B3/B7 từ Chat sang ba giao diện và được ghi theo từng mục OD. [Cập nhật OD-01–OD-09](open-decisions.md) |
| **Đề xuất** | Cách diễn đạt điều kiện nghiệm thu, cách đo hoặc lựa chọn thu hẹp phạm vi trong bước 7. Cần chủ sản phẩm duyệt trước khi coi là đặc tả. |
| **Giả thuyết** | Nhận định về hành vi, nhu cầu hoặc mức sẵn lòng trả tiền cần kiểm chứng với người dùng. |

[Product Concept v1.0](../references/SaaS-AI-Gateway-Product-Concept-v1.0.docx) cung cấp hành trình và mục tiêu. [Báo cáo dự án nguồn](../research/04-source-assessment.md) mô tả những gì đã kiểm chứng ở 9router. Với nội dung từng để mở như BYOK, mobile, ownership và provider, sổ quyết định mới hơn là căn cứ cho Rouca. [Phạm vi và nghiệm thu MVP](mvp-scope.md) · [Các quyết định còn mở](open-decisions.md)

## Người dùng, người trả tiền và vấn đề

| Ai | Việc cần làm | Giá trị có thể quan sát |
|---|---|---|
| Developer cá nhân/indie tại Việt Nam, đồng thời là owner | Kết nối tài khoản model có sẵn, đưa một ứng dụng hoặc công cụ phát triển vào sử dụng, đổi model mà ít phải sửa cấu hình client. | Từ web lấy base URL, key và alias, chạy được một request từ client của mình rồi thấy request đó trong usage. |
| Ứng dụng, SDK hoặc CLI của owner | Gọi model trong phạm vi được cấp, đọc JSON hoặc stream, nhận lý do từ chối đủ để sửa cấu hình. | Client chỉ giữ gateway key. Owner có thể thu hồi quyền của client mà vẫn giữ connection cho các key khác. |
| Người trả tiền | Trong pilot BYOK, chủ tài khoản upstream chịu phí model. Định hướng sau này là cá nhân đăng ký trả phí nền tảng theo tầng quyền. | Chủ tài khoản biết quyền hiện có, lượt gọi dùng connection nào và chi phí upstream ước tính. |

**Vấn đề sản phẩm nhắm tới.** Khi một indie dùng nhiều client hoặc model, credential và cấu hình dễ bị phân tán. Nếu một lượt gọi lỗi hoặc hóa đơn upstream tăng, họ cần biết ứng dụng dùng key nào, model nào đã chạy và gateway có thử lại hay không. Một base URL chung cho ba giao diện, alias ổn định, key có phạm vi và lịch sử theo request cùng phục vụ công việc đó. Chưa có dữ liệu phỏng vấn, mức giá chấp nhận được hay tỷ lệ gặp vấn đề trong ba đầu vào.

## Hành trình đến giá trị đầu tiên

1. Developer tự đăng ký trên web bằng GitHub OAuth. Rouca tạo tenant khi tài khoản GitHub đã tạo trên 30 ngày, có email chính được GitHub xác minh và pilot còn chỗ.
2. Nhập API key cho một trong ba provider được mở ngày đầu. Web báo kết quả test và trạng thái sẵn sàng. Nếu credential lỗi, owner có thể thay và thử lại.
3. Chọn model/alias qua connection hoạt động, tạo virtual key giới hạn đúng model/alias. Web cho sao chép key lúc cấp, base URL và cấu hình mẫu cho client đại diện.
4. Dùng key xem `GET /v1/models` và gọi theo giao diện phù hợp. OpenAI SDK dùng Chat Completions, Claude Code dùng Messages, Codex CLI dùng Responses. Mốc nhận giá trị đầu tiên là **client của owner nhận được câu trả lời thành công**. Nút test connection xác nhận kết nối upstream.
5. Owner tìm thấy cùng request trên web theo ID, thấy provider/model, kết quả, số lần thử, token và nguồn số liệu. Đây là bằng chứng owner có thể kiểm soát lượt gọi sau khi tích hợp.

## Mô hình SaaS và vòng đời dữ liệu

| Chủ đề | Hành vi sản phẩm |
|---|---|
| Tài khoản và quyền sở hữu · A1–A4, OD-02 | Mỗi tài khoản có một tenant và một owner. Connection, credential, key, alias, routing policy, usage và cấu hình thuộc tenant. Bảng, query, cache, job và tác động như export có phạm vi tenant. Owner đăng nhập qua GitHub OAuth, có phiên thu hồi toàn cục và khôi phục quyền qua email chính GitHub đã xác minh lúc đăng ký. Gateway key cấp quyền gọi theo allowlist. Team, project, lời mời và RBAC ở giai đoạn sau. |
| Credential · A1, D2–D3, OD-03 | Rouca dùng KMS để mã hóa credential upstream, gồm refresh token nếu OAuth upstream được mở ở giai đoạn sau. Ngày đầu chỉ mở API key của OpenAI, Anthropic và Gemini. OAuth upstream phục vụ kết nối provider. GitHub OAuth phục vụ đăng nhập web. Virtual key chỉ lưu hash và hiển thị đầy đủ lúc cấp. Thu hồi chặn lượt gọi kế tiếp trước dispatch và hủy stream đang chạy bằng key đó. |
| Entitlement và phí nền tảng · B8, OD-04 | Pilot chưa tích hợp thanh toán. Đề xuất một cấu hình quyền pilot mặc định cho số key/connection. Subscription theo tầng, giá, alert và quyền theo gói được xét khi có số đo. |
| Usage và hạn mức · B2, C5, D5, D7, OD-01 | Theo dõi request và từng attempt với token và nguồn exact/estimated/unknown. Giá ước tính dẫn tới phiên bản bảng giá. Lỗi scope/budget phải dừng. Fallback chéo provider chỉ có ở Chat Completions, giữa OpenAI và Gemini, cần opt-in theo alias và dùng credential BYOK của cùng tenant. |
| Dữ liệu từ tạo tới xóa · B4, E2, E4, OD-05 | Pilot dùng một region, ưu tiên Singapore cho nhóm tại Việt Nam. Inference chỉ lưu metadata. Debug capture ngoài MVP. Giữ usage 90 ngày đồng nhất, cho xóa theo tenant. Khi owner đóng tài khoản, xóa credential ngay và xóa usage trong tối đa 7 ngày kể từ lúc khóa tenant vì đóng. Log và backup giữ tối đa 30 ngày. Backup hết hạn theo vòng đời và phải áp lại danh sách xóa trước khi phục vụ sau restore. |
| Gói inference do Rouca cấp · C1–C6 | Đã chốt đích **quota thương mại sau khi BYOK hoàn thiện**. Credit quy đổi từ token theo bảng giá có ngày hiệu lực và nguồn, reset theo tháng, không dồn. Gói có allowlist model/alias dùng chung cho dashboard, listing và inference. Giữ số dư trước dispatch, quyết toán theo usage, attempt có ID và idempotency key, thiếu số liệu thì chờ đối soát. Hiện đã dùng/đang giữ/còn lại. Không tự đổi nguồn BYOK sang nguồn Rouca phát sinh phí. |

## Khoảng cách từ 9router tới Rouca

| Năng lực | Bằng chứng ở nguồn | Yêu cầu hoặc quyết định của Rouca |
|---|---|---|
| Quản trị và ownership | Dashboard, session và SQLite theo instance. Đường đọc/ghi đã rà thiếu biên tenant. | Viết lại danh tính và scope cho từng tài nguyên và tác động nền. Một owner quản trị tenant từ web. A1–A4, D1. |
| Connection và key | Smoke tạo được connection/key, vô hiệu key chặn lần gọi kế. Fixture thống kê từng để lộ key giả trong tên thuộc tính. | Giữ phân biệt definition/connection và ý tưởng allowlist. Kho hash cho virtual key, KMS cho upstream, một policy xuyên các điểm vào. D2–D4. |
| Inference và tương thích | JSON/SSE qua loopback chạy được. Fallback và retry có nhiều tầng. Một số fixture translator lệch kỳ vọng. | Chat Completions, Messages, Responses và models. Fallback chéo chỉ Chat OpenAI ↔ Gemini. Spike có giới hạn cho đường OpenAI-compatible, rà dependency/notice và golden test. Translator nguồn chỉ tham chiếu fixture cho adapter Anthropic. OD-01, OD-08. |
| Usage và tiền | Ghi usage best effort, có ước tính và gộp theo timestamp/token. Đã thấy quota upstream và khoảng trống ledger thương mại. | Viết lại metering theo request/attempt. Subscription là phí nền tảng. Ledger giữ/trừ/hoàn là điều kiện phát hành quota ở giai đoạn sau. B8, C1–C6, D7. |
| Dữ liệu và vận hành | Có đường lưu request details, export cấu hình chỉ bao phủ một phần dữ liệu và state theo process. | Metadata mặc định, xóa theo tenant, KMS, một instance/region ban đầu, readiness DB và diễn tập restore. Không nhập dữ liệu 9router trong MVP. B4, E2–E5. |
| Công cụ local và agent | 9router có tích hợp host riêng. Orca có desktop/runtime, mobile và relay riêng. | Gateway hoạt động từ client qua API. Mobile console dùng cùng API quản trị ở Phase 3. Agent thử sau khi gateway ổn định, key ngắn hạn riêng và quyền điều khiển host tách khỏi quyền gọi model. B6, B9. |

Bằng chứng là của dự án nguồn, gồm smoke local với upstream giả lập. Rouca cần đạt điều kiện phát hành riêng. [Kết quả luồng](../research/flows/README.md) · [Phát hiện xuyên suốt](../research/03-cross-cutting-findings.md)

## Chỉ số thành công đề xuất

Theo dõi pilot BYOK theo tuần và theo cặp client/provider. Dùng ID tenant, connection, key, request và attempt nội bộ cùng metadata tối thiểu. Loại tài khoản kiểm thử và lượt test connection khỏi số adoption. Thu baseline trước khi đặt mục tiêu số, SLA hay giá gói.

| Câu hỏi | Chỉ số và cách đo | Quyết định được hỗ trợ |
|---|---|---|
| Người mới có đến được lời gọi đầu tiên? | Theo cohort tenant mới, lấy số tenant có lượt inference thành công từ client trong 7 ngày chia cho số tenant mới đã đủ 7 ngày quan sát. Đếm rơi qua GitHub OAuth → connection active → cấp key → inference thành công. | Ưu tiên sửa bước gây bỏ cuộc, phân tổ theo giao diện và phương thức kết nối. |
| Mất bao lâu để nhận giá trị? | p50/p90 thời gian từ tạo tenant đến request thành công đầu tiên. Báo kèm tỷ lệ tenant chưa thành công cuối cửa sổ. | Quyết định cải thiện mẫu cấu hình, OAuth hay hướng dẫn lỗi. |
| Người dùng có quay lại? | Với cohort đã kích hoạt, tỷ lệ tenant có inference thành công ở ngày 7–13 sau lần gọi đầu, chỉ tính cohort đã đủ thời gian. Phỏng vấn người quay lại và người dừng. | Kiểm chứng nhu cầu sử dụng lặp lại trước khi mở rộng. |
| Gateway có làm gián đoạn ứng dụng? | Tỷ lệ request hợp lệ thành công / request hợp lệ, một kết quả cuối mỗi request. Tách lỗi gateway, upstream, client hủy. Đo p95 phần thời gian do gateway thêm và thời gian đến chunk đầu trên cùng route/payload thử. | Chọn route công bố, ưu tiên sửa lỗi hoặc độ trễ. |
| Chủ tài khoản có tin được usage? | Số request hoàn tất có metadata dò được / số request hoàn tất tại ingress. Báo phân bố exact/estimated/unknown, số attempt/request, độ trễ tới lúc thấy trên web. Đối chiếu fixture có usage biết trước. | Phát hiện thiếu/đếm trùng và quyết định khi nào đủ tin cậy để xét quota. |
| Có đủ căn cứ thu phí nền tảng? | Thu lý do chọn/từ chối một tầng quyền và chi phí vận hành đo được theo tenant hoạt động. Khi có chào bán thật mới đo người mua / người nhận cùng lời chào. | Chốt giới hạn, giá và mốc tích hợp thanh toán. |

**Nguồn lực pilot đã chốt.** Tối đa 30 người dùng, 20 USD/tháng cho hạ tầng và vận hành gồm Cloud VPS, Database/Redis và KMS, và 8–10 giờ hỗ trợ mỗi tuần. Quy đổi ở đủ 30 người là khoảng 16–20 phút/người/tuần nếu chia hết quỹ giờ cho hỗ trợ trực tiếp. Pilot đo hóa đơn thực và giờ hỗ trợ để xác định dư địa cho sửa lỗi và lấy phản hồi. Một instance, một region. Nhà cung cấp, chi phí theo cấu hình và lịch ra mắt còn cần xác minh.

**Giả thuyết cần kiểm chứng.** Indie chấp nhận gửi BYOK lên cloud có KMS. Việc thu hồi quyền từng client và truy vết usage đủ hữu ích để họ quay lại. Một nhóm sẵn sàng trả subscription cho các quyền quản trị đó. Quan sát họ tự kết nối client thật trong pilot, ghi bước dừng và hỏi lý do. Pilot cung cấp baseline trước khi đặt mục tiêu tăng trưởng hoặc thu phí.
