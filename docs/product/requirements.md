# Đặc tả chức năng MVP Rouca

**Bước 8 · 29/11/2026.** Phạm vi là pilot BYOK trên web cho developer cá nhân tại Việt Nam. Căn cứ ưu tiên là các quyết định đã xác nhận, gồm cập nhật OD-01–OD-09, rồi đến PRD và phạm vi MVP. Mã FR giữ nguyên khi cập nhật nội dung. Mỗi mục liên kết tới tiêu chí Given/When/Then cùng mã. [Sổ quyết định ban đầu](../references/Rouca-Quyet-dinh-da-chot.docx) · [Cập nhật quyết định](open-decisions.md) · [PRD](prd.md) · [Phạm vi MVP](mvp-scope.md) · [Nghiệm thu](acceptance-scenarios.md)

**Cách đọc.** Quy tắc dưới đây cụ thể hóa hành vi MVP. Phần **Mở** đánh dấu lựa chọn hoặc ngưỡng cần duyệt trước khi khóa contract liên quan. Các tình huống nghiệm thu có điều kiện dùng giá trị fixture để chứng minh hành vi, còn giá trị phát hành phải lấy từ quyết định thực tế. Trạng thái và danh từ là khái niệm nghiệp vụ.

**Ranh giới.** Thanh toán, credit thương mại, nguồn upstream free, mobile, team/project, agent, debug capture và nhập dữ liệu 9router thuộc phạm vi ngoài MVP. OD-08 là quyết định tái sử dụng sau spike. OD-09 tiếp tục là đầu vào cho đặc tả quota thương mại.

## Tác nhân và quyền

| Tác nhân | Hành động được phép | Phạm vi |
|---|---|---|
| Khách chưa đăng nhập | Bắt đầu đăng ký/đăng nhập GitHub và yêu cầu khôi phục. | Chỉ nhận kết quả chung khi yêu cầu khôi phục. |
| Owner có phiên hợp lệ | Quản lý connection, alias, key, xem usage và quyền pilot, xóa usage, đóng tài khoản, thu hồi mọi phiên. | Một tenant cá nhân. Mỗi tenant có đúng một owner. |
| Client có virtual key hợp lệ | Xem catalog và gọi inference theo quyền key. | Tenant của key, model/alias và giao diện được policy cho phép. |
| Tác vụ hệ thống | Refresh credential, xử lý kết quả usage, hết hạn, xóa và áp lại lệnh xóa khi restore. | Mỗi thao tác xác thực tenant, đối tượng và trạng thái trước khi tác động. |
| Người vận hành | Theo dõi tình trạng dịch vụ và diễn tập/phục hồi hệ thống. | Quyền vận hành phục vụ tác vụ hệ thống. Tác nhân này không có vai trò quản trị tenant trên web MVP. |

## FR-001

**Tự đăng ký và đăng nhập GitHub · M01, OD-02.** Khách muốn vào web và nhận một tenant cá nhân.

- **Điều kiện và input.** Rouca cần kết quả GitHub OAuth hợp lệ gắn đúng lần đăng nhập. Khi đăng ký, GitHub phải xác nhận danh tính ổn định, ngày tạo cách thời điểm kiểm tra hơn 30 ngày và email vừa là email chính vừa đã xác minh. Dữ liệu nhập từ client không thay thế bằng chứng GitHub.
- **Luồng thành công và dữ liệu.** Ánh xạ một danh tính GitHub với một tài khoản Rouca và một tenant. Lưu email khôi phục đã xác minh lúc đăng ký. Chỉ trả kết quả đăng ký thành công khi tài khoản, quyền owner và chỗ pilot đều đã được xác lập. Đăng nhập lại cấp phiên cho tenant hiện có, không lấy thêm chỗ.
- **Lỗi và đồng thời.** Từ chối OAuth không hợp lệ, tài khoản ≤30 ngày, thiếu email chính hợp lệ, hoặc pilot đủ 30 người. Không để lại tài khoản/tenant dở dang. Hai luồng song song cùng danh tính chỉ tạo một tenant. Hai danh tính tranh chỗ cuối có tối đa một người được nhận. Trạng thái tài khoản đã đóng không được khôi phục ngầm qua đăng nhập lại.
- **Sau khi đóng.** Slot đã cấp được giữ đến hết pilot. GitHub ID đã đóng được đối soát qua dấu băm có khóa trong pilot để chặn tái đăng ký. **Mở.** Áp dụng kiểm tra email lại ở lần đăng nhập sau hay không.

[Nghiệm thu FR-001](acceptance-scenarios.md#fr-001)

## FR-002

**Phiên web và khôi phục owner · M01, A4, OD-02.** Owner cần cắt quyền phiên cũ và lấy lại quyền qua email chính đã xác minh lúc đăng ký.

- **Điều kiện và input.** Thu hồi toàn cục yêu cầu phiên owner hợp lệ. Yêu cầu khôi phục chỉ gửi bằng chứng đến địa chỉ đã gắn khi đăng ký. Người yêu cầu phải chứng minh kiểm soát inbox đó. Quyền khôi phục có hạn và chỉ dùng một lần. Virtual key không cấp quyền quản trị phiên hoặc khôi phục.
- **Luồng thành công và dữ liệu.** Thu hồi toàn cục khiến các phiên trước đó mất quyền với lần truy cập quản trị tiếp theo. Khôi phục hợp lệ cấp lại quyền owner đúng tenant, đồng thời vô hiệu hóa bằng chứng đã dùng và các phiên cũ thuộc tài khoản đó.
- **Lỗi và đồng thời.** Yêu cầu khôi phục cho tài khoản tồn tại hay không tồn tại trả thông báo chung. Bằng chứng sai, quá hạn, đã dùng hoặc của tài khoản đang đóng/đã đóng không cấp quyền. Hai lần dùng cùng bằng chứng chỉ có một lần thành công. Phạm vi thu hồi phiên web thuộc owner, còn vòng đời virtual key theo FR-006.
- Nếu proof đã tiêu thụ và ghi journal chưa xong, trả 503 cho xác nhận, không cấp phiên mới. Sau khi worker đối soát xong, owner xin link mới. Link cũ không dùng lại được. Yêu cầu công khai vẫn trả kết quả chung.
- **Mở.** Hình thức và thời hạn bằng chứng, giới hạn gửi, quy trình khi mất inbox hoặc cần đổi email khôi phục.

[Nghiệm thu FR-002](acceptance-scenarios.md#fr-002)

## FR-003

**Quyền sở hữu và cách ly dữ liệu · M01–M11, A2, D1, D8.** Owner và client chỉ đọc hoặc tác động trong tenant được cấp quyền. Tác vụ nền giữ cùng phạm vi.

- **Điều kiện và input.** Xác định tenant từ phiên hợp lệ, virtual key hoặc ngữ cảnh tác vụ đã được cấp. ID và bộ lọc do người gọi cung cấp chỉ xác định mục tiêu trong phạm vi đó. Khi có quan hệ giữa tài nguyên, kiểm tra hai đầu cùng tenant.
- **Luồng thành công.** Thực thi ma trận truy cập bên dưới cho connection, credential, key, alias, route, request/attempt, usage và các dữ liệu dẫn xuất.
- **Lỗi, dữ liệu và đồng thời.** Quyền thiếu, đối tượng ngoài phạm vi và ID bị thay thế đều bị từ chối trước đọc dữ liệu hoặc tạo side effect. Phản hồi về đối tượng ngoài tenant không tiết lộ sự tồn tại của nó. Khi trạng thái tenant/quyền thay đổi trước tác động, thao tác tiếp theo phải kiểm tra lại. Áp dụng cả khi có cache hit, callback đến muộn, retry hoặc tác vụ đã lên lịch.

| Đường truy cập | Quy tắc |
|---|---|
| Danh sách và thống kê | Lọc theo tenant trước phân trang, đếm, tổng hợp và lấy cache. Catalog qua key áp thêm allowlist. |
| Chi tiết và tra request ID | Kiểm tra chủ sở hữu trước khi trả metadata. Không có giá trị credential hoặc nội dung inference. |
| Tạo và sửa | Gán tenant từ quyền đã xác thực. Kiểm tra mọi tham chiếu, kể cả đích routing, connection và key. |
| Xóa, thu hồi, đóng tài khoản | Chỉ gây tác động trong tenant đã xác thực. Yêu cầu lặp lại giữ kết quả nghiệp vụ, không xóa thêm tài nguyên ngoài phạm vi. |
| Export | Nếu có đường tạo bản xuất hoặc kết quả dành cho owner, kiểm tra phạm vi ở lúc tạo, chạy và lấy bản xuất. Chỉ metadata được phép. Export tự phục vụ chưa thuộc phạm vi phát hành MVP. Backup vận hành theo FR-015. |
| Tác vụ nền, callback và cache | Giữ tenant và ID mục tiêu trong mọi lần chạy. Kiểm tra lại trạng thái chủ sở hữu trước đọc/ghi/gọi ngoài. Bỏ kết quả đã lỗi thời, bị thu hồi, hết hạn hoặc đã xóa. |

[Nghiệm thu FR-003](acceptance-scenarios.md#fr-003)

## FR-004

**Quản lý BYOK và OAuth upstream · M02, A1, D3, E6.** Owner tạo, test, kích hoạt, thay credential hoặc thu hồi connection.

- **Điều kiện và input.** Owner có phiên hợp lệ, còn quyền tạo theo FR-011 và chọn provider/phương thức đã được mở. OAuth upstream hiển thị cảnh báo trước khi người dùng đồng ý. Callback phải thuộc đúng lần kết nối và đúng tenant. Custom URL áp dụng FR-005.
- **Luồng thành công và trạng thái.** Connection mới bắt đầu `pending`. Test đạt cho cấu hình và credential hiện tại đưa tới `tested`, sau đó owner có thể kích hoạt thành `active`. Lỗi tạm thời đủ điều kiện có thể vào `cooldown`; chỉ quay lại định tuyến sau khi đạt điều kiện phục hồi. Owner thu hồi để chuyển sang `revoked` và loại khỏi lượt dispatch mới. Mã hóa credential bằng KMS. Web trả provider, trạng thái và metadata đã lọc.
- **Lỗi, dữ liệu và đồng thời.** Test sai hoặc KMS lỗi không đưa credential chưa xác nhận vào trạng thái active. Nếu lưu cấu hình đích và connection thất bại giữa chừng, giữ cấu hình hiệu lực trước thao tác. Thay credential cần test lại bản mới trước khi dùng. Refresh OAuth thất bại thì đánh dấu connection không sẵn sàng và yêu cầu kết nối lại khi cần. Callback/test/refresh đi trễ không được ghi đè credential mới hoặc kích hoạt lại connection đã thu hồi. Thu hồi lặp có cùng kết quả. Test connection không tính thành lượt inference người dùng qua Rouca.
- Ngày đầu chỉ mở API key của OpenAI, Anthropic và Gemini. Nếu phương thức đã mở bị tắt sau này, connection đang dùng phương thức đó chuyển sang revoked, web hiển thị lý do và lần dispatch mới bị chặn. OAuth đăng nhập GitHub là luồng riêng.
- **Mở.** Ma trận/cảnh báo OAuth upstream khi mở sau, cooldown và cách giữ credential cũ khi test bản thay thế.

[Nghiệm thu FR-004](acceptance-scenarios.md#fr-004)

## FR-005

**Custom URL và kiểm tra đích upstream · M03, E1.** Owner dùng upstream OpenAI-compatible qua connection được phép.

- **Điều kiện và input.** Owner cung cấp base URL hợp lệ, credential của connection, và config trong phạm vi tenant. Đường test và inference dùng cùng chính sách kiểm tra đích trước kết nối.
- **Luồng thành công.** Chỉ test, xác nhận và gửi request tới đích được policy chấp nhận. Kiểm tra địa chỉ tại thời điểm kết nối và ở mỗi redirect trước khi kết nối tiếp. Áp giới hạn kích thước trước dispatch inference.
- **Lỗi, dữ liệu và đồng thời.** Đích loopback, private hoặc metadata, URL không hợp lệ và đích redirect bị chặn phải dừng trước khi gửi dữ liệu/credential tới đích đó. Không dùng kết quả test của URL cũ để kích hoạt URL mới. Khi địa chỉ hiện tại khác điều kiện đã test, kiểm tra lại đích thực tế. Request vượt giới hạn bị từ chối trước upstream.
- Pilot ngày đầu tắt custom URL. Egress guard vẫn áp trên test và inference theo đích được duyệt. Bộ kiểm tra cho custom URL chạy khi mở cấu hình tương ứng.
- **Mở.** Phạm vi host công cộng được nhập, đề xuất credential riêng và ràng buộc theo origin xác minh, quy tắc redirect khi đổi origin, ngưỡng body. Chốt trước khi phát hành custom URL.

[Nghiệm thu FR-005](acceptance-scenarios.md#fr-005)

## FR-006

**Cấp và thu hồi virtual key · M04, A3–A4, D2, OD-03.** Owner cấp quyền riêng cho từng client và cắt quyền khi cần.

- **Điều kiện và input.** Owner có phiên hợp lệ, còn chỗ cấp key, chọn allowlist model/alias hợp lệ trong tenant. Giá trị key do Rouca tạo. Client trình key để truy cập inference và catalog.
- **Luồng thành công và dữ liệu.** Cấp key `active`, lưu hash và metadata, chỉ hiển thị giá trị đầy đủ trong kết quả cấp. Thu hồi chuyển `active` → `revoked`; chặn lần dispatch mới và hủy stream đang chạy của key đó theo FR-008. Key khác vẫn dùng bình thường.
- **Lỗi và đồng thời.** Key lạ, không hợp lệ, đã revoke hoặc sai scope không tới upstream. Read/list luôn dùng định danh đã che. Revoke lặp giữ trạng thái revoked. Nếu revoke thắng trước dispatch, không có attempt upstream. Nếu stream đã mở, dừng chuyển tiếp, yêu cầu hủy upstream và ghi trạng thái hủy. Không thử route mới sau khi đã thu hồi.
- Cấp mới cần ít nhất một grant. Xóa alias cuối để key active với 0 grant, catalog rỗng và 0 dispatch. Retry cùng ý định cấp key sau khi đã commit nhận 409 kèm keyId và maskedKey. Giá trị key đầy đủ chỉ trả lần đầu.
- Trần hủy ≤5 giây từ lúc server nhận revoke hợp lệ đến khi ngừng phát qua gateway và yêu cầu hủy upstream. **Mở.** Tín hiệu kết thúc theo từng giao diện và cửa sổ giữ idempotency.

[Nghiệm thu FR-006](acceptance-scenarios.md#fr-006)

## FR-007

**Catalog, alias và policy model · M05, A3, D4.** Owner cấu hình alias và kiểm tra model/alias mà key có thể gọi.

- **Điều kiện và input.** Owner dùng phiên hợp lệ để cấu hình alias cùng đích thuộc tenant, tương thích giao diện và nằm trong các route được hỗ trợ. Client dùng virtual key hợp lệ để list hoặc gọi model/alias.
- **Luồng thành công và dữ liệu.** Lưu ánh xạ alias và đích đủ điều kiện. Với cùng key, giao diện và trạng thái policy, dashboard, `GET /v1/models` và inference dùng cùng quyền model/alias. Catalog không hứa request chắc chắn thành công khi upstream thay đổi hoặc payload vượt capability.
- **Lỗi và đồng thời.** ID lạ, tham chiếu chéo tenant, đích không hợp lệ và gọi ngoài allowlist bị từ chối. Một thay đổi alias/policy có hiệu lực nguyên vẹn cho lượt kiểm tra mới. Không dispatch dựa vào quyền cũ chỉ vì cache. Nếu đích mất quyền hoặc bị thu hồi giữa lúc chọn và gửi, từ chối đích đó.
- **Mở.** Quy tắc đặt tên/xung đột alias và cách catalog biểu diễn khả năng theo từng giao diện. Nếu client không chỉ rõ giao diện trong listing, thống nhất contract biểu diễn trước phát hành.

[Nghiệm thu FR-007](acceptance-scenarios.md#fr-007)

## FR-008

**Inference JSON/SSE trên ba giao diện · M06, OD-01, OD-03, OD-07.** Client dùng một base URL và virtual key để hoàn tất lời gọi qua contract tương ứng.

| Giao diện đã có trong phạm vi | Client nghiệm thu | Provider mục tiêu |
|---|---|---|
| Chat Completions · `POST /v1/chat/completions` | OpenAI SDK | OpenAI, Gemini |
| Messages · `POST /v1/messages` | Claude Code | Anthropic |
| Responses · `POST /v1/responses` | Codex CLI | OpenAI |

- **Điều kiện và input.** Kiểm tra key/tenant, kích thước và cú pháp request, trường bắt buộc, model/alias, quyền, khả năng xử lý payload và đích đủ điều kiện trước khi gửi. Chỉ công bố các trường và capability đã chạy contract test của từng giao diện.
- **Luồng thành công và dữ liệu.** Cấp request ID; gửi qua route FR-009; trả JSON hoàn chỉnh hoặc SSE có sự kiện kết thúc đúng giao diện. Thành công, lỗi và hủy có kết quả cuối dùng cho FR-010. Client chỉ gửi virtual key tới Rouca. Rouca dùng credential upstream riêng.
- **Lỗi và đồng thời.** Input sai, lỗi quyền, model không dùng được và capability ngoài contract trả lỗi phù hợp giao diện trước khi dispatch. Timeout hoặc upstream lỗi xử lý theo FR-009. Client ngắt hoặc key bị thu hồi thì dừng stream, yêu cầu hủy upstream, không bắt đầu lần thử mới và ghi kết quả hủy. Sau khi đã chuyển nội dung SSE, sự cố giữa luồng kết thúc lượt gọi thay vì ghép một completion khác vào stream. Các request trùng nội dung do client gửi là các lượt độc lập trừ khi có contract idempotency riêng được xác nhận.
- **Mở.** Client/version/model, chi tiết error/SSE, giới hạn request và tập trường theo contract. Baseline đề xuất OD-07 gồm văn bản, stream với usage, function tools, giới hạn token và tham số sampling/stop. Ảnh, audio và file ngoài baseline.

[Nghiệm thu FR-008](acceptance-scenarios.md#fr-008)

## FR-009

**Chọn route, retry và fallback · M07, C5, D5, OD-01.** Owner kiểm soát upstream dùng trong từng lần thử.

- **Điều kiện và input.** Dùng tenant, key, giao diện, alias, đích chính, đích dự phòng, capability và ngân sách/hạn mức nếu đang áp. Đích phải dùng BYOK của chính tenant.
- **Luồng thành công.** Mặc định dùng đích chính. Chỉ Chat Completions có fallback chéo OpenAI ↔ Gemini khi owner bật cho alias và cả hai đích đủ quyền, tương thích input. Dùng thứ tự đã cấu hình, kiểm tra lại policy trước mỗi lần gửi, cấp attempt ID riêng và dùng chung request ID. Messages và Responses giữ provider.
- **Lỗi, dữ liệu và đồng thời.** Sai input, ngoài scope, vượt budget, thu hồi, hủy hoặc hết deadline thì dừng. Lỗi upstream chỉ retry/fallback khi thuộc nhóm cho phép và còn số lần/thời gian. Không đổi nguồn sang credential Rouca. Không gửi attempt mới sau khi đã bắt đầu trả nội dung SSE. Khi đích mất quyền giữa hai attempt, bỏ đích đó. Request song song giữ attempt độc lập.
- Buffer có giới hạn cho event mở đầu. Retry/fallback chỉ còn đủ điều kiện trước byte nội dung hoặc tool delta đầu tiên, ngay cả khi đã gửi HTTP headers. Sau khi phát nội dung, kết thúc luồng với lỗi theo giao diện. Timeout/429 vẫn phải qua policy đã duyệt.
- **Mở.** Phân loại cụ thể timeout/429/lỗi mạng, việc có retry trong cùng provider và trần attempts/thời gian. Contract phải phân biệt retry có nguy cơ upstream đã tính usage với lỗi từ chối trước dispatch.

[Nghiệm thu FR-009](acceptance-scenarios.md#fr-009)

## FR-010

**Ghi usage, giá ước tính và xem lịch sử · M08, B4, D7–D8.** Owner truy được một request và các attempt bằng metadata.

- **Điều kiện và input.** Nhận request ID, attempt ID, tenant, key ID đã che khi hiển thị, thời gian, giao diện, model/provider, trạng thái, latency và token nếu có. Đánh dấu `exact` khi upstream trả số liệu sử dụng, `estimated` với phương pháp ước tính đã duyệt, `unknown` khi thiếu căn cứ. Ước tính tiền có bảng giá theo phiên bản và nguồn.
- **Luồng thành công và dữ liệu.** Một kết quả logic mỗi request, từng dispatch có attempt riêng. Ghi cả lỗi/hủy sau dispatch. Từ web, owner tra request và nhóm số liệu theo thời gian/provider/model. Retry không tăng số request logic. Usage theo attempt giữ cả lần thử có khả năng được upstream tính phí. Listing và test connection không tạo usage inference người dùng.
- **Lỗi và đồng thời.** Ghi nhận trùng cùng ID không đếm hai lần. Hai request giống nội dung có ID khác và được tính riêng. Nếu thiếu usage cuối stream hoặc mất kết nối, giữ trạng thái kết thúc và ghi estimated/unknown đúng căn cứ, không tự đặt exact hoặc token bằng 0. Khi ghi nhận tạm lỗi, vận hành phát hiện được và lần xử lý lại cùng ID không đếm trùng. Dữ liệu đến sau mốc xóa/hết hạn không tái tạo lịch sử đã xóa.
- **Dữ liệu nhạy cảm.** Usage, phản hồi đọc, log, lỗi và bản xuất không chứa raw key trong tên thuộc tính hoặc giá trị. Nội dung prompt, response và header nhạy cảm không thuộc metadata.
- **Mở.** Độ trễ cam kết lên dashboard, phương pháp estimate, xử lý bản tin đến muộn trong cửa sổ giữ dữ liệu, tham số bảng giá và thời hạn khôi phục lỗi ghi.

[Nghiệm thu FR-010](acceptance-scenarios.md#fr-010)

## FR-011

**Hạn mức pilot và ranh giới quota · M10, OD-02, OD-04, OD-09.** Owner thấy quyền tạo và dùng tài nguyên trong pilot.

- **Điều kiện và input.** Dùng tenant hiện hành, loại tài nguyên, giới hạn hiệu lực và số đã dùng. Cap 30 người áp khi tạo tài khoản mới. Key/connection áp giới hạn tương ứng lúc tạo. Trước inference và mỗi attempt, kiểm tra policy dịch vụ/budget nếu đã cấu hình.
- **Luồng thành công và dữ liệu.** Web hiển thị quyền và mức đã dùng. Kiểm tra giới hạn và cấp tài nguyên là một kết quả nghiệp vụ thống nhất. Giữ chỗ năng lực nội bộ nếu triển khai phải giải phóng khi tạo thất bại. Hai thao tác tranh suất cuối không thể cùng thành công.
- **Lỗi và ranh giới tiền.** Vượt giới hạn thì từ chối và giải thích loại giới hạn. Lỗi 429 upstream được phân biệt với giới hạn dịch vụ Rouca và xử lý theo FR-009. Pilot BYOK ghi usage theo FR-010; các bước giữ credit, trừ credit, hoàn credit và thanh toán dành cho giai đoạn quota thương mại. Timeout hoặc hủy có thể vẫn có usage upstream, không sinh bút toán Rouca hoặc cam kết hoàn từ provider.
- Entitlement chỉ đếm connection pending/tested/active/cooldown và key active. Revoked không tính. Khóa policy tạm thời không trả suất cho đối tượng còn sống.
- **Mở.** Số key/connection, hình thức cấp quyền pilot, rate/budget nếu áp thêm. OD-09 giữ trạng thái sau MVP.

[Nghiệm thu FR-011](acceptance-scenarios.md#fr-011)

## FR-012

**Retention và xóa usage theo tenant · M09, B4, OD-05.** Owner xóa usage hoặc hệ thống cho hết hạn.

- **Điều kiện và input.** Owner có phiên hợp lệ cho yêu cầu xóa trong tenant. Tác vụ retention xác định dữ liệu usage đã chạm mốc 90 ngày theo thời điểm request. Một mốc áp cho toàn pilot.
- **Luồng thành công và dữ liệu.** Xóa chi tiết, tổng hợp tương ứng và dữ liệu dẫn xuất thuộc phạm vi xóa. Catalog, phiên, connection và key của tài khoản còn mở tiếp tục hoạt động. Ghi đủ trạng thái xóa để cache, lần chạy lại và restore tuân cùng phạm vi.
- **Lỗi và đồng thời.** Khi có sự kiện muộn, retry, tổng hợp hoặc bản cache đồng thời, dữ liệu đã hết hạn/xóa không hiện lại. Xóa lặp hội tụ cùng kết quả. Nếu tác vụ xóa tạm lỗi, vận hành thấy trạng thái chưa hoàn tất và có thể chạy tiếp đúng phạm vi. Log và backup theo vòng đời FR-015.
- Xóa riêng usage không dừng request đã nhận. Giữ trạng thái thực thi trên RAM để request kết thúc theo policy hiện hành. Kể cả khi fallback, cấm tái ghi lịch sử, tổng hợp, spool hay log usage thuộc epoch đã xóa. Đóng tenant và thu hồi key vẫn hủy stream theo FR-013/006.
- **Mở.** Thời hạn thực hiện yêu cầu xóa thủ công và độ chi tiết lựa chọn phạm vi.

[Nghiệm thu FR-012](acceptance-scenarios.md#fr-012)

## FR-013

**Đóng tài khoản và xóa credential · M09, OD-05.** Owner đóng tenant và dừng xử lý bằng credential của mình.

- **Điều kiện và input.** Owner có phiên hợp lệ và xác nhận đóng đúng tài khoản. Tác vụ phụ chỉ chạy với đúng tenant đã nhận yêu cầu đóng.
- **Luồng thành công và trạng thái.** `active` → `closing` → `closed`. Khi nhận đóng, ngăn đăng nhập/cấp việc mới, thu hồi phiên và key, hủy stream cùng tenant, dừng refresh và xóa credential ngay khỏi kho hoạt động. Xóa usage trong tối đa 7 ngày kể từ lúc khóa tenant bằng intent đóng. Ops áp lại danh sách xóa trước khi phục vụ từ backup.
- **Lỗi và đồng thời.** Nếu xóa credential lỗi, giữ tenant ở trạng thái khóa, không báo hoàn tất bước xóa, báo vận hành và cho xử lý lại. Refresh/usage callback cũ không thể tái tạo dữ liệu. Yêu cầu đóng lặp giữ cùng kết quả. Xóa credential tại Rouca chấm dứt việc Rouca sử dụng credential; chủ tài khoản vẫn quản lý quyền credential gốc tại provider.
- **Mở.** Cách xác nhận lại thao tác đóng, vòng đời metadata ngoài các kho đã định hạn, có yêu cầu thu hồi cấp quyền upstream nếu từng provider có cơ chế tương ứng hay không.

[Nghiệm thu FR-013](acceptance-scenarios.md#fr-013)

## FR-014

**Vận hành pilot và readiness · M11, E3–E4, OD-02, OD-05.** Người vận hành xác định khi nào dịch vụ có thể nhận traffic.

- **Điều kiện và input.** Bản phát hành có lockfile, image pin digest và cấu hình một instance/một region. Theo dõi chi phí hạ tầng và vận hành trong trần 20 USD/tháng gồm VPS, Database/Redis và KMS. Quỹ hỗ trợ 8–10 giờ/tuần.
- **Luồng thành công và dữ liệu.** Liveness phản ánh tiến trình. Readiness phản ánh DB và các điều kiện phục hồi bắt buộc ở FR-015. Ghi bằng chứng khởi động lại và chi phí tổng theo cấu hình phục vụ pilot.
- **Lỗi và đồng thời.** DB chưa sẵn sàng hoặc restore đang chờ áp danh sách xóa thì chưa nhận traffic, dù process vẫn sống. Restart không làm key đã thu hồi có hiệu lực trở lại. Việc tăng replica thuộc quyết định sau pilot.
- **Mở.** Nhà cung cấp và region cụ thể. Singapore là ưu tiên cho Việt Nam. Cần kiểm chứng chi phí và khả năng dùng KMS.

[Nghiệm thu FR-014](acceptance-scenarios.md#fr-014)

## FR-015

**Log, backup và khôi phục an toàn · M09, M11, E2, E4, OD-05–OD-06.** Người vận hành phục hồi dữ liệu được phép và giữ hiệu lực xóa/thu hồi.

- **Điều kiện và input.** Dùng bản sao đúng phạm vi, danh sách xóa/thu hồi còn hiệu lực, thời điểm backup và quyền KMS. Debug capture nằm ngoài MVP. Backup hết hạn theo vòng đời đã duyệt.
- **Luồng thành công và dữ liệu.** Restore ở trạng thái chưa phục vụ, áp lại việc xóa và giữ hiệu lực các lần thu hồi phiên, key và connection sau mốc backup. Kiểm tra ownership, giải mã credential còn hợp lệ và key/usage đúng chính sách. Chỉ mở traffic sau khi kiểm tra đạt. Đo RPO/RTO riêng theo credential/key, cấu hình và usage.
- **Lỗi và đồng thời.** Thiếu KMS, danh sách xóa hoặc bằng chứng giữ hiệu lực thu hồi thì giữ dịch vụ chưa sẵn sàng. Restore lặp không tái tạo dữ liệu đã xóa. Job cũ được chạy lại vẫn phải kiểm tra trạng thái hiện hành. Log không lưu credential hoặc nội dung inference và hết hạn theo mức đã duyệt.
- Log và backup tối đa 30 ngày tính từ lúc tạo. Spool xóa ngay khi replay commit hoặc xác nhận sự kiện thuộc phạm vi đã xóa/hết hạn. Hiệu lực qua thảm họa bắt đầu khi marker được ghi bền và công bố trong journal. Lệnh chỉ còn ở DB khi mất VPS có thể cần owner thực hiện lại sau restore. Lệnh có marker được áp lại kể cả khi response bị mất.
- **Mở.** Cơ chế giữ marker đủ lâu để ngăn tái xuất hiện. RPO 24 giờ và RTO 8 giờ là mốc đề xuất để diễn tập, chưa phải cam kết.

[Nghiệm thu FR-015](acceptance-scenarios.md#fr-015)

## Rà soát quy tắc trước khi khóa đặc tả

**Bổ sung cho FR-006/007/015 sau review.** Quyền model/alias được kiểm theo từng giao diện. Với snapshot chứa policy key/alias dưới floor đã xác nhận trong journal, khóa đúng đối tượng đó trước readiness. Owner có thể xác nhận cấu hình mới hợp lệ hoặc giữ quyết định xóa alias. [Mô hình policy](../design/data-model.md) · [AC-007](acceptance-scenarios.md#fr-007) · [AC-015](acceptance-scenarios.md#fr-015)

| Giao điểm | Cách nghiệm thu hoặc điều kiện còn mở |
|---|---|
| Catalog và inference | So quyền trên cùng key, giao diện và trạng thái. Kiểm tra capability và lỗi upstream ở tầng inference. Chốt cách biểu diễn catalog khi client không chỉ rõ giao diện. |
| Revoke và dispatch | Kiểm tra hai thứ tự sự kiện. Revoke trước dispatch cho 0 lần gửi. Revoke sau khi đã nhận SSE buộc hủy stream và ghi usage dở dang đúng căn cứ. |
| Xóa tức thì và backup | Credential rời kho hoạt động khi đóng. Bản sao hết hạn theo vòng đời. Danh sách xóa ngăn dữ liệu trở lại khi restore, kể cả trong lúc job retry. |
| Retry, usage và quota | Một request có thể có nhiều attempt. Timeout có thể đã phát sinh usage. Ghi nhận theo nguồn số liệu, giữ credit và xử lý hoàn thuộc giai đoạn thương mại. |
| Đề xuất và ngưỡng định lượng | Fixture chứng minh biên giới hạn và chuyển trạng thái. Các ngưỡng chưa duyệt, hợp đồng ba client, vùng/chi phí và điều khoản upstream được xác nhận riêng trước khi công bố. |
