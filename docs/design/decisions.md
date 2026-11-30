# Quyết định và phương án kỹ thuật cho MVP

**Trạng thái.** Cột “phương án đề xuất” là đầu vào để duyệt thiết kế. Chủ sản phẩm đã chốt mục tiêu và giới hạn trong PRD, sổ quyết định A–E và các cập nhật OD. Việc chọn PostgreSQL, nhà cung cấp cloud, định dạng API quản trị hay số đo hiệu năng chưa được phê duyệt qua bước này. [Quyết định OD](../product/open-decisions.md) · [Quyết định nền](../references/Rouca-Quyet-dinh-da-chot.docx) · [Phạm vi sản phẩm](../product/mvp-scope.md)

## Ràng buộc đã xác nhận

- Một tenant cá nhân với một owner, đăng nhập GitHub OAuth, tối đa 30 người, 20 USD/tháng và 8–10 giờ hỗ trợ/tuần. Web/BYOK trước, một instance, một region. Pilot phục vụ người dùng Việt Nam, Singapore là khu vực ưu tiên.
- Ba giao diện inference đã chốt. Chỉ Chat Completions hỗ trợ fallback chéo OpenAI ↔ Gemini theo alias opt-in. Listing và inference áp cùng policy. Credential cloud dùng KMS, virtual key chỉ hiện một lần, thu hồi key phải hủy stream đang chạy.
- Chỉ lưu metadata inference, usage giữ 90 ngày chung. Có đóng tài khoản, xóa credential ngay khỏi kho hoạt động và xóa usage tối đa 7 ngày sau khi khóa tenant. Log và backup tối đa 30 ngày. Restore áp lại dấu xóa. Debug capture và thanh toán ngoài pilot, quota thương mại sau BYOK.

## Các lựa chọn cần duyệt

| ID | Phương án đề xuất và lý do | Lựa chọn khác và hệ quả | Bằng chứng có thể đổi lựa chọn |
|---|---|---|---|
| ADR-01 · Ranh giới deploy | Modular monolith, một process có HTTP và worker. Lệnh in-process cho phép sắp thứ tự revoke với dispatch và giữ một registry stream. FR-006, FR-008, FR-014. | Tách gateway/control plane ngay cần kênh hủy và đồng bộ policy, thêm deployment, giám sát và xử lý partial failure. | Tách worker trước nếu batch dọn/replay vẫn gây trễ sau khi đã giới hạn tải. Muốn thêm gateway replica phải chứng minh revoke và refresh xuyên process. |
| ADR-02 · Web và backend | Stack tham chiếu TypeScript, NestJS và React/Vite, adapter streaming giữ nguyên contract. Một origin giảm công quản trị phiên và deploy web. FR-001–003, FR-008. | Next.js full stack là phương án khả thi nếu đội dùng thành thạo. Gắn handler inference với lifecycle của web framework sẽ cần kiểm chứng proxy buffering, event gãy luồng và abort. | Spike SSE và thử các client qua proxy thật, đo bộ nhớ và sự kiện cancel trên VPS mục tiêu. |
| ADR-03 · DB và ownership | PostgreSQL cùng VPS, composite FK tenant, transaction/khóa ngắn cho admission và hạn mức. Dữ liệu cấp platform tách rõ khỏi dữ liệu tenant. FR-001, FR-003, FR-004, FR-011. | SQLite đơn giản cho một host, cần xác minh contention giữa inference, retention, backup và semantics hàng đợi. Managed DB giảm việc bảo trì nhưng tăng chi phí cơ sở. | So RAM, restore, chi phí thật và thời gian vận hành. Test tranh suất cuối, tham chiếu chéo và lưu bản thay thế lỗi giữa chừng. |
| ADR-04 · Giao việc nền | Outbox cùng transaction, worker claim bằng lease có version. Giữ job lâu hơn vòng đời một process, retry có điểm dừng. FR-002, FR-004, FR-010, FR-012–015. | Timer RAM có thể mất việc khi restart. Broker riêng vẫn cần giải quyết commit DB và enqueue, thêm chi phí và một nơi phải phục hồi. | Độ trễ claim, tuổi backlog và tải DB. Khi cần scale thêm worker, kiểm tra side effect mơ hồ trước phát rộng. |
| ADR-05 · Session, virtual key và cấp lại | Session opaque phía server, key ngẫu nhiên băm một chiều, receipt idempotency lưu ID và metadata. Mất response đầu, owner revoke key cũ và cấp mới. FR-001–003, FR-006. | JWT chỉ kiểm chữ ký làm revoke phụ thuộc TTL hoặc blacklist. Lưu ciphertext để hiển thị lại full virtual key trái quyết định D2. | Hai phiên cũ sau recovery, tranh proof, replay cấp key sau khi response mất và log serialization. |
| ADR-06 · Connection và egress | Tách definition, candidate/active version và ciphertext. Một transport cho test/dispatch với kiểm tra đích tại lúc kết nối. Đề xuất credential ràng buộc origin, test đúng version rồi mới đổi active. FR-004, FR-005. | Cho mọi URL công cộng với credential dùng chung mở rộng ranh giới gửi secret. Host duyệt sẵn thu hẹp số ca cần kiểm chứng và tính linh hoạt của owner. | Quyết định còn mở về custom host và auth flow từng provider, spike đổi origin và callback đến muộn. |
| ADR-07 · Compatibility và retry | Adapter hẹp cho từng giao diện, tách orchestration khỏi transport. Gateway kiểm soát toàn bộ trần attempt và deadline, phân biệt “chưa gửi” với “có thể đã gửi”. FR-007–010. | Dùng translator tổng quát kéo dependency và semantics ngoài contract. Thử lại sau khi đã xuất chunk có thể trộn hai completion. | OD-08 chỉ cho xem translator như fixture tham chiếu. Đo dependency, notice và chạy golden tests JSON/SSE. Quyết reuse helper/adapter sau spike. |
| ADR-08 · Metering | Ghi trước request/attempt, finalize theo ID, spool metadata bền khi DB lỗi. Đọc tổng hợp từ hàng gốc. Tạm ngừng admission nếu không ghi được intent. FR-008–012. | Ghi log best effort có thể thiếu sự kiện. Bus riêng và materialized rollup tăng số nơi cần dedup và xóa. | Test crash ở hai phía dispatch/flush, độ trễ dashboard với dữ liệu 90 ngày và chi phí index. |
| ADR-09 · Xóa và chống hồi sinh | Ghi marker bất biến ngoài miền restore của DB cho đóng, cutoff và version/epoch thu hồi. Khi phục hồi, xác minh chuỗi marker rồi replay trước readiness. FR-002, FR-006, FR-012–015. | Một bản backup DB độc lập không chứa lệnh revoke sau thời điểm chụp. Vô hiệu toàn bộ key mỗi lần restore làm gián đoạn cả owner còn quyền. | Diễn tập thiếu marker, xoay token dang dở, khôi phục credential hợp lệ, đo chi phí và thời gian ghi marker. |
| ADR-10 · Hạ tầng và backup | Thử cỡ VPS 2 GB, PostgreSQL đồng vị trí, KMS managed và lưu backup/journal ngoài VPS. Một instance phù hợp pilot. FR-014–015. | PostgreSQL quản lý/PITR giảm cửa sổ mất dữ liệu nhưng đòi dự toán mới. Nhiều AZ tăng HA đồng thời làm thay đổi giới hạn một instance. | Dự toán Singapore và hóa đơn theo tải, khả năng cấp quyền KMS, restore có kiểm soát. RPO 24 giờ/RTO 8 giờ chỉ là mốc diễn tập ban đầu. |

## Bổ sung sau bước 10

| ID | Hướng dùng trong thiết kế | Hệ quả và điều kiện nghiệm thu |
|---|---|---|
| ADR-11 · R01 | Grant lưu cả interface trong PK và FK tới capability của catalog. | Một key có thể được cấp cùng model qua nhiều cửa độc lập. Giữ contract `ModelGrant` hiện tại. AC-007-03 kiểm không rò quyền sang cửa khác. |
| ADR-12 · R02 | Journal ghi floor theo key/alias khi thu hẹp. Restore khóa đúng đối tượng dưới floor đến khi owner xác nhận cấu hình. | So với replay từng grant, cần ít metadata hơn. Owner có thể phải nhập lại cấu hình của đối tượng bị khóa. AC-015-04/05 dùng snapshot cũ, scope không liên quan và xác nhận lại. R17 lấy marker đã công bố làm mốc hiệu lực qua thảm họa. Lệnh chưa tới mốc này có thể cần owner gửi lại. |

## Phần còn mở và nơi kiểm chứng

| Liên quan | Đầu ra cần có trước khi khóa phần tương ứng |
|---|---|
| OD-01/03/07 · FR-004–009 | Ma trận client/version/model/capability, auth upstream hợp lệ. Host/redirect và quy tắc gửi credential. Alias collision/catalog theo giao diện. Trần body, deadline, attempts, lớp lỗi, cooldown, trần buffer và tín hiệu stream cuối. Type trong OpenAPI mô tả profile ứng viên cho các trường còn mở. |
| OD-02/04 · FR-001–002, FR-006, FR-011 | Kiểm tra email sau đăng nhập đầu, TTL session/proof/receipt, rate gửi mail, quy trình khi mất inbox và số key/connection. Pilot chưa tích hợp checkout. |
| FR-010, FR-012 · OD-05 | Thời hạn usage hiển thị, xử lý token đến muộn, version/phương pháp estimate, phạm vi/thời hạn xóa thủ công và retention metadata không thuộc usage. |
| OD-05/06 · FR-013–015 | Cấu hình cloud/KMS, lịch backup trong vòng đời 30 ngày, vòng đời journal và giao thức xác nhận đóng. Ngân sách và RPO/RTO đo từ diễn tập. |
| OD-08/09 | Reuse theo file sau spike và rà notice/dependency. Trước quota thương mại cần quyền upstream, trần chi phí, fixture chống trừ trùng/tranh số dư và cách đối soát. Không có bảng credit hay giao dịch checkout trong thiết kế MVP. |

Mỗi FR có nhóm AC riêng dùng để kiểm tra qua entrypoint thật. Dùng [kiến trúc và mục tiêu đo](architecture.md), [mô hình dữ liệu](data-model.md), [đặc tả HTTP](api.yaml), [job](background-jobs.md) và [quy trình restore](security-operations.md) làm đầu vào cho [bộ nghiệm thu FR-001–015](../product/acceptance-scenarios.md).
