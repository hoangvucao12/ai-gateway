# Phạm vi MVP · Gateway BYOK cho developer cá nhân

**Ranh giới phát hành.** Pilot BYOK cho tối đa 30 developer cá nhân tại Việt Nam. Owner tự đăng ký bằng GitHub OAuth, kết nối credential từ web, cấp key theo model/alias, gọi qua ba giao diện API và tra usage. MVP vận hành một instance ở một region, ưu tiên Singapore, với trần 20 USD/tháng cho hạ tầng và vận hành và 8–10 giờ hỗ trợ mỗi tuần.

Các mã A–E dẫn tới [sổ quyết định ban đầu](../references/Rouca-Quyet-dinh-da-chot.docx). Phản hồi OD-01 cập nhật phần phạm vi inference ở B3/B7. Các mã M tham chiếu chức năng và điều kiện nghiệm thu. [PRD](prd.md) · [Cập nhật quyết định](open-decisions.md)

## Ma trận API và client MVP

| Giao diện | Client kiểm thử | Đích kiểm thử dự kiến | Fallback chéo provider |
|---|---|---|---|
| Chat Completions · `POST /v1/chat/completions` | Một client dùng OpenAI SDK | OpenAI và Gemini | OpenAI ↔ Gemini, opt-in theo alias. |
| Messages · `POST /v1/messages` | Claude Code | Anthropic | Một provider cho mỗi lượt gọi. |
| Responses · `POST /v1/responses` | Codex CLI | OpenAI | Một provider cho mỗi lượt gọi. |

`GET /v1/models` giữ trong MVP và dùng chung policy với ba giao diện. Ma trận ghi mục tiêu kiểm thử. Phiên bản client/model, phương thức cấp credential được phép và tập capability theo route sẽ được xác minh riêng trước phát hành.

**Baseline request đề xuất.** Text, `stream` với usage, function `tools`/`tool_choice`, giới hạn token, `temperature`, `top_p` và `stop`. Đối chiếu `include_usage`, `max_tokens` và các trường khác với contract từng giao diện. Chỉ công bố tổ hợp chạy được với client đã chọn. Ảnh, audio và file ngoài baseline. [OD-07](open-decisions.md)

## Bắt buộc cho MVP

Ngày đầu mở API key của OpenAI, Anthropic và Gemini. Custom URL và OAuth upstream chỉ được kích hoạt theo quyết định sau. GitHub OAuth tiếp tục dùng cho đăng nhập. [Quyết định pilot](open-decisions.md)

| ID · chức năng | Ai cần và vì sao | Điều kiện nghiệm thu ở cấp sản phẩm | Phụ thuộc |
|---|---|---|---|
| M01 · Tài khoản, tenant, phiên web và khôi phục | Owner cần quyền quản trị riêng, kể cả khi mất quyền đăng nhập. | Tự đăng ký bằng GitHub OAuth. Chỉ tạo tenant khi tài khoản GitHub trên 30 ngày, email chính đã xác minh và pilot còn chỗ. Tài khoản đúng 30 ngày hoặc thiếu email hợp lệ bị từ chối. Đăng nhập lại dùng tenant hiện có. Khôi phục owner qua email chính đã xác minh lúc đăng ký. Khi thu hồi toàn cục, phiên cũ mất quyền. Hai owner chỉ thao tác trong tenant của mình. | A1, A2, A4, B5, D1, OD-02. Dữ liệu GitHub, session, kênh gửi email khôi phục và kiểm soát giới hạn 30 người khi đăng ký đồng thời. |
| M02 · Connection BYOK | Owner cần biết credential nào dùng được và thay nó khi hết hạn. | Từ web có thể tạo, test, kích hoạt, thay credential và thu hồi. Phân biệt pending, tested, active, cooldown, revoked. Connection bị thu hồi dừng được dùng cho lượt mới. Credential lưu bằng KMS và API đọc chỉ trả metadata. Cập nhật node/connection liên quan cùng thành công hoặc cùng giữ trạng thái cũ. Với OAuth được phép, hiển thị cảnh báo trước kết nối, xử lý hết hạn/refresh hoặc hướng dẫn kết nối lại. | A1, B3, D3, E6. KMS, adapter, quyền dùng từng auth flow, ma trận OD-01. |
| M03 · Base URL tương thích · áp khi mở sau | Owner có upstream tương thích cần dùng cùng endpoint Rouca. | Thêm, test và gọi đều kiểm tra IP lúc kết nối và từng redirect, chặn loopback, IP private và metadata. Đề xuất gắn credential với provider và đích đã xác minh. Custom URL dùng credential riêng. Đổi sang đích mới cần owner kết nối lại. Fallback dùng credential của connection đích. Request vượt body limit trả lỗi trước dispatch. | E1, A1. Một guard egress cho test và inference, giới hạn payload được công bố, quy tắc về đích nhận credential ở OD-01. |
| M04 · Virtual key | Owner cần cấp và cắt quyền riêng cho từng client. | Cấp key thuộc tenant với allowlist model/alias, hiển thị giá trị đầy đủ một lần, sau đó chỉ thấy ID đã che. Chỉ lưu hash. Revoke hủy stream đang chạy bằng key đó và chặn lần gọi kế trước dispatch. Key khác vẫn hoạt động. | A3, A4, D2, OD-03. M01, M05 và khả năng hủy upstream của M06. |
| M05 · Catalog, alias và một nguồn policy | Owner cần cấu hình một lần và biết model nào client được gọi. | Owner gắn alias cho model trên connection hoạt động. Với cùng key, dashboard ở chế độ xem quyền của key, `GET /v1/models` và đường inference cho kết quả nhất quán. Gọi model ngoài scope bị từ chối trước dispatch. | A3, C4, D4. M01, M02, M04, danh sách route đã kiểm chứng. |
| M06 · Ba giao diện inference và cấu hình client | Developer cần lấy câu trả lời từ SDK hoặc CLI của mình. | Mỗi client đại diện chạy thành công qua giao diện tương ứng. Contract test kiểm tra JSON/SSE theo từng giao diện, gồm kết thúc bình thường, client ngắt và revoke giữa stream. Khi revoke, dừng chuyển tiếp và yêu cầu hủy upstream. Trường vượt contract nhận lỗi có thể xử lý. | OD-01, OD-03, OD-07, D6, E6–E7. M02–M05, ma trận client/provider, contract fields và spike OD-08. |
| M07 · Route đơn và fallback có thứ tự | Developer cần xử lý lỗi upstream tạm thời và kiểm soát nguồn gọi. | Mặc định đi route đã chọn. Chỉ Chat Completions cho owner bật fallback OpenAI ↔ Gemini theo alias, với hai đích đã được cấp quyền. Messages và Responses giữ cùng provider. Dừng ở trần attempt hoặc deadline. Request sai, vượt budget hoặc ngoài scope thì dừng. Ghi từng attempt, giữ tenant và nguồn chi trả BYOK. | C5, D5, D7, OD-01. M02, M05, M08 và chính sách lỗi OD-07. |
| M08 · Usage và giá ước tính | Owner cần giải thích một lượt gọi, kể cả khi provider trả lỗi hoặc thiếu token. | Tra được request ID, thời gian, model, provider, key đã che, status, latency và các attempt ID. Tổng hợp theo thời gian/provider/model. Retry có nhiều attempt nhưng một request logic. Exact, estimated và unknown phân biệt được trên web. Khi có giá, ước tính gắn bảng giá có phiên bản và nguồn. Secret không xuất hiện trong tên thuộc tính hoặc giá trị stats/log. | B4, D7–D8. ID từ ingress, usage upstream, bộ giá có ngày hiệu lực, M07, M09. |
| M09 · Retention, xóa dữ liệu và đóng tài khoản | Owner cần kiểm soát dữ liệu và credential đã giao cho SaaS. | Chỉ lưu metadata inference. Debug capture ngoài MVP. Usage hết hạn sau 90 ngày đồng nhất. Đóng tài khoản thu hồi phiên và key, dừng refresh và stream đang chạy, xóa credential ngay khỏi kho hoạt động và xóa usage trong tối đa 7 ngày kể từ lúc khóa tenant vì đóng. Dữ liệu của tenant khác giữ nguyên. Backup hết hạn theo vòng đời. Restore áp lại danh sách xóa trước khi nhận traffic. | B4, E2, E4, OD-05. Log và backup tối đa 30 ngày. Dọn spool ngay khi xác nhận replay hoặc loại bỏ. |
| M10 · Quyền và hạn mức pilot | Owner cần biết còn tạo được bao nhiêu key/connection. | Owner thấy hạn mức và mức đã dùng. Tạo đến ngưỡng được chấp nhận, vượt ngưỡng bị chặn, kể cả tạo đồng thời. Đếm trạng thái còn sống, loại revoked. Đề xuất dùng một cấu hình quyền pilot. Thanh toán tích hợp, tầng retention khác và tính năng alert theo gói để xét sau. | B8, B4, OD-04. M01, M02, M04, M09 và số giới hạn cần chốt. |
| M11 · Vận hành và khôi phục | Người vận hành cần phát hiện sự cố và phục hồi tenant. | Một instance ở một region. Đo tổng chi phí hạ tầng và vận hành so với trần 20 USD/tháng. Tách liveness khỏi readiness DB, có lockfile và image pin digest. Restore fixture xác minh ownership, credential giải mã được, key hợp lệ giữ trạng thái và tenant đã xóa không xuất hiện lại. Đo RPO/RTO thực tế theo nhóm dữ liệu. | B4, E3–E4, OD-02, OD-05–OD-06. DB/backup/KMS truy cập được khi restore. Mốc đề xuất để diễn tập là RPO 24 giờ, RTO 8 giờ. |

## Điều kiện phát hành

- **Hành trình end-to-end.** Chạy luồng M01 → M02 → M04/M05 → M06 → M08 với cả OpenAI SDK, Claude Code và Codex CLI. Ghi client/version, giao diện, provider, auth, model, kết quả JSON/SSE và request ID. Thử Chat fallback hai chiều bằng fixture và chứng minh Messages/Responses giữ provider. Điều khoản và cảnh báo OAuth upstream phải sẵn sàng trước khi mở tương ứng.
- **Bốn bất biến D8 qua entrypoint thật.** Ít nhất một kiểm tra cho mỗi bất biến bằng fixture tổng hợp. (1) Hai tenant cô lập cả tài nguyên và side effect. (2) Credential vắng mặt trong cả tên trường lẫn giá trị trả về/ghi log. (3) Revoke ngăn lần gọi mới trước upstream. (4) Request/attempt và nguồn usage truy vết được, fallback tuân model/nguồn/chi phí. Phần giữ/trừ/đối soát của bất biến 4 áp dụng khi mở quota thương mại.
- **Ưu tiên E7.** P0 bao phủ list/get/update/delete và inference giữa hai tenant, serialization secret, metering có retry, request đồng thời và qua hai endpoint. Chọn fixture endpoint sao cho phân biệt lượt có và không có inference. P1 bao phủ restart, cancel SSE và OAuth refresh nhiều replica. Phase 1 chỉ chạy một instance. Ghi riêng kết quả thử phối hợp nhiều replica và điều kiện cần trước khi mở rộng E3, kể cả session store, lock refresh và stats SSE dùng chung.
- **Dữ liệu và vận hành.** Có bằng chứng xóa/retention, đọc lại backup theo policy và diễn tập restore. Nếu trích code nguồn, phải xác định file, import, dependency, binary, notice MIT và contract test cho đúng route trước khi dùng. Một spike chưa quyết định quyền mở dịch vụ upstream. Các gate trên là yêu cầu cho Rouca, chưa có kết quả thực thi ở bước PRD.

## Sau MVP

| Mốc hoặc điều kiện | Phạm vi và lý do |
|---|---|
| BYOK hoàn thiện · C1–C6 | Mở quota thương mại khi reserve trước dispatch, settle/release, đối soát usage thiếu, chống trừ trùng và tranh số dư đã kiểm chứng. Credit theo bảng giá có phiên bản, reset tháng không dồn. UI có đã dùng/đang giữ/còn lại. Chốt mốc reset và hoàn giữ ở OD-09. |
| Phase 3 · A2–A3, B5–B6 | Project scope, team, lời mời và RBAC. Mobile console dùng cùng API quản trị để xem usage, cảnh báo và thu hồi key. PWA gọn là phương án nếu nhu cầu mobile đến sớm. |
| Sau MVP · OD-01, OD-04, OD-07 | Mở thêm giao thức/capability hoặc fallback chéo ngoài Chat khi có use case và contract test. Tích hợp thanh toán và tầng quyền khác sau quyết định sản phẩm riêng. |
| Sau khi gateway ổn định · B9 | Thử quản lý agent kiểu Orca bằng key ngắn hạn riêng. Quyền điều khiển host và quyền inference độc lập. Chưa lập backlog runtime. |
| Khi cần tăng số instance · E3 | Chứng minh session dùng chung, refresh OAuth phối hợp và thống kê SSE nhất quán. Số liệu vận hành quyết định thời điểm. |

## Chưa đủ bằng chứng để đưa vào kế hoạch

Chưa có nhu cầu hoặc dữ liệu chi phí cho media/STT/upload, search/fetch, token saver, fusion, tunnel, MITM, MCP bridge, proxy deploy, updater, SSO doanh nghiệp hoặc hệ thống enterprise. Chỉ xem lại khi client mục tiêu có công việc cụ thể phụ thuộc tính năng đó. Nhập dữ liệu 9router ngoài MVP theo E5. Nguồn upstream free ngoài phạm vi theo B3. Chủ tài khoản BYOK tự chịu phí upstream.
