# Kiến trúc kỹ thuật Rouca MVP

**Trạng thái ngày 29/11/2026.** Thiết kế đề xuất để triển khai pilot BYOK. Các quyết định sản phẩm có nguồn ở PRD và OD. Các lựa chọn công nghệ, contract quản trị, số đo mục tiêu và quy trình vận hành dưới đây còn cần thử trên cấu hình pilot. [PRD](../product/prd.md) · [MVP](../product/mvp-scope.md) · [Yêu cầu](../product/requirements.md) · [Nghiệm thu](../product/acceptance-scenarios.md) · [Quyết định sản phẩm](../product/open-decisions.md)

## Phương án xuất phát

Đề xuất **modular monolith** với một bản phát hành, một tiến trình ứng dụng, web quản trị cùng origin và PostgreSQL trên cùng VPS. Reverse proxy kết thúc kết nối TLS. Tiến trình ứng dụng phục vụ API và chạy vòng xử lý job có giới hạn đồng thời. Build web trước khi deploy và phục vụ tài sản tĩnh. Stack tham chiếu cho repo Rouca là TypeScript, NestJS, React/Vite và PostgreSQL. Adapter HTTP phải giữ được luồng SSE, backpressure và cancellation của cả ba giao diện. Phiên bản cụ thể sẽ pin khi có bộ contract test.

| Yêu cầu chi phối | Hệ quả kỹ thuật |
|---|---|
| 30 người, 20 USD/tháng, 8–10 giờ hỗ trợ/tuần, một region/instance | Một bản deploy, một DB, queue trong DB, backup ngoài VPS. Dùng query có index để đọc usage. Tổng chi phí và RAM là điều kiện thử trước mở pilot. |
| Một owner/tenant, GitHub OAuth, credential BYOK mã hóa KMS | Tenant lấy từ phiên/key đã xác thực. Tách adapter đăng nhập GitHub khỏi adapter OAuth upstream và khỏi quyền vận hành. |
| OpenAI SDK/Chat, Claude Code/Messages, Codex CLI/Responses | Ba contract ở biên HTTP. Truyền payload native theo giao diện, định tuyến qua metadata chung. Chỉ Chat cho fallback chéo OpenAI ↔ Gemini sau opt-in. |
| Revoke phải hủy stream và chặn dispatch mới | Một điểm cho phép gửi upstream và registry các stream/attempt đang sống trong process. Khi thêm replica phải giải quyết revoke trên mọi process trước rollout. |
| Usage exact/estimated/unknown, retry và hủy | Cấp ID cho request và từng attempt. Tách xác nhận đã gửi, kết quả client và số liệu upstream. Mất kết nối sau khi gửi tạo bất định về usage. |
| Giữ usage 90 ngày, đóng tài khoản xóa credential ngay, restore không hồi sinh | Mốc xóa và phiên bản tài nguyên được kiểm lại tại mọi ghi muộn. Lưu dấu xóa/thu hồi ngoài miền phục hồi của DB và kiểm tra trước readiness. |

Ở 9router, smoke loopback xác nhận đường key → provider → JSON/SSE. Khảo sát cũng tìm thấy key trong serialization thống kê, usage gộp theo timestamp/token và quản trị theo instance. Rouca kế thừa cách tách connection khỏi provider definition. FR-003/006/010 yêu cầu kho key, scope và metering riêng. Reuse adapter tùy spike OD-08, translator chỉ làm nguồn fixture tham chiếu cho Anthropic. [Đánh giá dự án nguồn](../research/04-source-assessment.md)

```mermaid
flowchart LR
  Web[Web owner] --> Edge[TLS reverse proxy]
  Client[SDK và CLI] --> Edge
  subgraph App[Ứng dụng Rouca]
    Admin[API quản trị] --> Identity[Danh tính và tenant]
    Admin --> Config[Connection, alias, quyền key]
    API[Ba giao diện inference] --> Router[Policy và dispatch]
    Router --> Transport[Adapter và egress]
    Router --> Usage[Request, attempt, usage]
    Jobs[Worker trong process] --> Config
    Jobs --> Usage
  end
  Edge --> Admin
  Edge --> API
  Identity --> DB[(PostgreSQL)]
  Config --> DB
  Usage --> DB
  Jobs --> DB
  Identity --> GH[GitHub và email]
  Transport --> Provider[Upstream BYOK]
  Config --> KMS[KMS]
  App --> Recovery[Kho backup và nhật ký thu hồi ngoài VPS]
```

## Trách nhiệm, dữ liệu và giao tiếp

| Module | Sở hữu hoặc cung cấp | Caller và dependency | FR |
|---|---|---|---|
| Danh tính & tenant | Danh tính GitHub, email khôi phục ban đầu, owner, phiên, proof, chỗ pilot | Web qua API quản trị. Gọi GitHub và dịch vụ email qua cổng tích hợp. Cung cấp tenant context cho module khác. | FR-001, FR-002, FR-003 |
| Connection & secret | Connection, candidate/active credential, test, phiên OAuth, cooldown, refresh | Owner quản trị. Router chỉ nhận quyền dùng connection cụ thể. Secret store dùng KMS. Test và model call dùng chung transport kiểm tra đích. | FR-003, FR-004, FR-005 |
| Key, catalog & policy | Virtual key, phạm vi model/alias, tuyến theo thứ tự, quyền hạn mức | Web tạo/sửa, các API model và router gọi cùng hàm quyết định quyền. Kiểm tra chỗ trong transaction tạo tài nguyên. | FR-006, FR-007, FR-009, FR-011 |
| Gateway inference | Validation theo giao diện, request context, dispatch, SSE và abort | SDK/CLI. Phụ thuộc policy, connection, metering và adapter. Adapter không tự chọn tenant, fallback hoặc ghi thống kê. | FR-005, FR-006, FR-008, FR-009 |
| Usage | Request/attempt, trạng thái, nguồn token, bảng giá phiên bản và read model | Gateway ghi metadata, owner đọc theo tenant. Job phát lại kết quả lỗi ghi. Tổng hợp theo query từ hàng gốc trong pilot. | FR-003, FR-010, FR-012 |
| Vòng đời dữ liệu | Đóng tài khoản, mốc xóa, thu hồi, cleanup, chống xử lý muộn | Owner ra lệnh. Phối hợp danh tính, secret, stream và usage. Worker chạy lại từng việc có ID và điều kiện phiên bản. | FR-002, FR-006, FR-012, FR-013, FR-015 |
| Vận hành | Health, readiness, lease job, metadata spool, backup, journal và restore gate | Worker nội bộ và người vận hành. Chỉ module nghiệp vụ được xác định kết quả cuối của thao tác. | FR-010, FR-014, FR-015 |

Controller xác thực transport và chuyển input đã kiểm tra cho service. Service chịu trách nhiệm quyền sở hữu, invariant và transaction, rồi gọi repository của module hoặc cổng tích hợp. Đọc liên module qua hợp đồng nội bộ có `tenantId`. Mọi việc có thể chạy lại hoặc đến sau response có ID, version, tenant và trạng thái bền. HTTP nội bộ giữa các module không cần thiết cho pilot. [Dữ liệu](data-model.md) · [OpenAPI](api.yaml) · [Job và callback](background-jobs.md)

## Luồng có tính quyết định

1. **Vào pilot.** Callback GitHub hợp lệ → kiểm tra tuổi, email verified/primary và danh tính → serialize tranh chỗ cuối → tạo tenant/owner hoặc lấy tài khoản hiện có → cấp phiên. Session dùng cookie, client inference dùng virtual key. Owner có thể lấy lại quyền qua inbox đã xác nhận lúc đăng ký. FR-001–003.
2. **Đưa một route vào dùng.** Kiểm tra entitlement trong transaction → lưu connection và credential mã hóa → test credential/version qua egress guard → kích hoạt đúng bản đã test → tạo alias → phát key một lần. Kết quả test của đích hoặc credential đã thay bị loại. FR-004–007, FR-011.
3. **Gọi model.** Lọc kích thước, xác thực key và tenant, kiểm tra capability → chọn alias/route → tạo request và intent attempt bền trước dispatch. Chuẩn bị credential và đích đã xác minh. Ngay trước lúc transport gửi, vào đoạn điều phối ngắn theo tenant, kiểm tra quyền hiện hành và đăng ký abort handle. Bắt đầu gửi hoặc bỏ attempt đã chuẩn bị, sau đó nhả quyền điều phối. Không giữ DB transaction hoặc khóa tenant đến hết stream. Kết thúc ghi metadata một lần theo ID. FR-005–010.
4. **Revoke tranh với dispatch.** Cả lệnh thu hồi lẫn bước bắt đầu gửi đi qua cùng cơ chế điều phối. Nếu revoke tới trước, không gửi. Nếu đã bắt đầu thì abort các handle tương ứng, ngừng chuyển tiếp rồi ghi trạng thái client hủy. Kiểm lại quyền khi retry và khi refresh/callback muốn commit. Một lần abort không chứng minh provider chưa tính usage. FR-004, FR-006, FR-008–010.
5. **Kết thúc sớm và lỗi ghi.** Trước byte nội dung đầu tiên chỉ thử route tiếp nếu policy cho phép, còn thời gian/số lần và lỗi đủ điều kiện. Sau khi đã trả nội dung, đóng stream theo giao diện. Khi DB gián đoạn sau dispatch, ghi sự kiện hoàn tất chỉ chứa metadata vào spool bền cục bộ, replay theo ID. Nếu process chết trước khi biết kết quả, đối chiếu attempt đã chuẩn bị, ghi rõ bất định và không gửi lại inference. FR-008–010.
6. **Xóa và phục hồi.** Đánh dấu thao tác xóa/thu hồi có ID, chặn sử dụng mới, áp hiệu lực và persist dấu xóa ngoài DB trước khi xác nhận thành công. Riêng đóng tenant phải xóa secret trong kho hoạt động và hủy stream ngay ở luồng đóng. Nếu ghi một phía lỗi, giữ trạng thái khóa và tiếp tục xử lý cùng ID. Khi restore, replay các dấu xóa/thu hồi trước khi bật mạng ra upstream, worker hoặc traffic. FR-012–015. [Chi tiết phục hồi](security-operations.md)

**Ví dụ đối chiếu số liệu.** Giả sử một lượt Chat mang request ID R. Attempt A gửi tới OpenAI, hết thời gian chờ trước khi nhận nội dung và không có số token. Nếu policy đã duyệt cho phép fallback trong trường hợp này, attempt B gửi tới Gemini và nhận 80 input token, 20 output token. Khi tra R, owner thấy một request thành công, hai attempt và số liệu chưa biết của A. Thống kê ghi được phần đã biết của B và số attempt thiếu dữ liệu của A. Tổng chi phí của R chưa thể xác định đầy đủ. Nếu timeout xảy ra sau khi đã phát nội dung từ A, B không được bắt đầu. Dùng cùng fixture để đối chiếu các operation `completeChat`, `getUsageRequest` và `summarizeUsage`. [Contract HTTP](api.yaml) · [AC của FR-009](../product/acceptance-scenarios.md#fr-009) · [AC của FR-010](../product/acceptance-scenarios.md#fr-010)

### Điều phối gửi và xử lý stream

- **R07.** Inference, test và refresh lấy cùng cổng theo thứ tự tenant → connection. Khi chuẩn bị mở kết nối hoặc phát credential/payload, kiểm tra tenant, connection/version, quyền và deadline. Đăng ký AbortController dưới cổng trước khi bắt đầu I/O. Khi transport phải chờ giữa mở kết nối và gửi payload, kiểm tra rào quyền lại trước lần gửi. Prepare không được đẩy một việc chưa gửi vào hàng đợi tách khỏi cổng. Nhả khóa sau khi khởi tạo I/O, không giữ cho đến hết response hoặc qua toàn bộ stream. Đóng tenant khóa phạm vi và abort cả ba loại handle. CAS cuối loại kết quả trả muộn.
- **R09.** Giữ event mở đầu có giới hạn theo từng attempt. Headers HTTP đã phát không tự đóng quyền retry. Lỗi đủ điều kiện trước byte nội dung/tool delta đầu tiên cho phép bỏ event đang buffer rồi thử đích tiếp theo. Khi phát byte nội dung/tool delta đầu tiên, phát phần mở đầu của **chính attempt đó** và đánh dấu stream đã cam kết. Sau mốc này, lỗi trả tín hiệu kết thúc theo giao diện, không ghép completion khác. Lượt kết thúc thành công không có nội dung vẫn xả một chuỗi event thành công duy nhất. Cỡ buffer và lỗi nào đủ điều kiện retry còn mở.
- **R10.** Khi chỉ xóa usage, request đã nhận giữ trạng thái thực thi trên RAM. Thiết lập epoch mới tách quyền ghi lịch sử khỏi quyền chạy request. Lượt cũ vẫn có thể fallback trước mốc R09 khi tenant/key/route còn hợp lệ, giữ attempt ID trong RAM và không tạo bản ghi usage, log usage hay spool mới. Quy tắc ghi intent bền trước dispatch vẫn áp dụng cho epoch chưa bị xóa. Hủy vì thu hồi key/đóng tenant vẫn áp cho mọi epoch.

## Mục tiêu phi chức năng và phép đo

Các ngưỡng hiệu năng dưới đây **đề xuất, chưa đo**. Fixture dùng dữ liệu tổng hợp, một instance đúng cỡ pilot, đo từ cùng region và upstream loopback/mock. Báo riêng thời gian KMS/DB, thời gian chờ provider và thời gian client. Số liệu thật từ Việt Nam dùng để kiểm tra hành trình đầu, không gộp vào độ trễ xử lý tại gateway.

| Thuộc tính | Điều kiện đo và tiêu chí đề xuất | Quyết định phụ thuộc |
|---|---|---|
| Chi phí và sức phục vụ | Đã chốt ≤20 USD/tháng, ≤30 người, 8–10 giờ hỗ trợ/tuần. Ở 29/30 chỗ, chạy hai đăng ký đồng thời, tổng ≤30. Ghi hóa đơn/dự phóng 30 ngày đủ các dịch vụ và giờ hỗ trợ thực. | AC-001-03, AC-014-03. Chọn region/cloud khi có dự toán. |
| Độ trễ gateway | Đề xuất chạy 200 request sau làm nóng, 5 đồng thời, payload văn bản 1 KiB. Mock có độ trễ cố định. Đo p95 chênh lệch TTFT theo từng cặp gọi trực tiếp/qua gateway với cùng fixture. Mục tiêu ≤250 ms cho mỗi route. Ghi lỗi, peak RAM và số lượt riêng theo JSON/SSE. | FR-008, OD-01, OD-07. Dùng SDK/CLI đã pin để xác nhận chức năng riêng. |
| Hủy và cách ly | Trần **5 giây** từ lúc server nhận revoke hợp lệ đến khi gateway ngừng phát stream và yêu cầu hủy upstream. Đề xuất p95 ≤1 giây. Đo p95 và max với 5 stream/key, lặp 30 lần mỗi giao diện. Ghi riêng ack, thời điểm mock nhận abort và dữ liệu đã gửi trước revoke. Bắt buộc 0 dispatch mới sau điểm thu hồi có hiệu lực và 0 tác động sang tenant B. | AC-003-01–05, AC-006-02–03. Tín hiệu kết thúc theo client còn mở. |
| Độ đầy đủ usage | Chạy 100 request qua ba giao diện, có retry, hủy và replay terminal event. Đối chiếu 100 request logic, các attempt tương ứng và nguồn exact/estimated/unknown. Đề xuất p95 nhìn thấy ≤5 giây khi DB khỏe. Thử tiếp một đợt mất DB rồi replay hết backlog, đếm riêng kết quả không thể xác định. | FR-010. Không suy ra số token khi mất terminal event. |
| Phục hồi và dữ liệu | Đo thời gian từ tuyên bố sự cố tới readiness đạt. Tính khoảng mất dữ liệu theo watermark ghi bền gần nhất. Diễn tập với tenant đã đóng, key đã revoke sau backup, credential đang active và KMS thử nghiệm. OD-06 đề xuất RPO 24 giờ/RTO 8 giờ. Giữ hiệu lực xóa/thu hồi là điều kiện bắt buộc. | AC-012-01, AC-013-01–02, AC-014-01–02, AC-015-01–03. |

## Khi nào xem lại ranh giới triển khai

Chỉ xét tách worker khi phép đo cho thấy việc dọn dữ liệu hoặc replay làm gateway trễ qua ngân sách sau khi đã giới hạn batch/concurrency. Chỉ xét tách gateway/nhân replica khi nhu cầu chạy nhiều instance, cách ly hỏng hóc hoặc tăng tải đã thể hiện bằng số liệu. Khi đó phải thử lại phối hợp refresh OAuth, quyền gửi request, revoke/abort xuyên replica và phục hồi event trước khi rollout. [Lý do chọn và các phương án khác](decisions.md)
