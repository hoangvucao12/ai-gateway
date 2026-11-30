# Đề cương khảo sát Rouca

**Bước 1 · Xác định mục tiêu và phạm vi**

## Mục tiêu nghiên cứu

Xác định cần đọc phần nào của 9router để thiết kế AI gateway SaaS Rouca cho người dùng cá nhân. Đợt đọc code tiếp theo cần lần được đường đi từ đăng nhập, kết nối provider, cấp virtual key đến gọi model và xem usage. Với từng luồng, ghi điểm vào, tác nhân, dữ liệu và chủ sở hữu, nhánh lỗi chính, dẫn chứng trong mã nguồn và hệ quả đối với Rouca.

Hai quyết định xuyên suốt là cách cô lập dữ liệu khi nhiều người dùng chung gateway và cách tách các số liệu sau: hạn mức upstream, giới hạn dịch vụ Rouca và quota model do Rouca cấp. Orca là tham chiếu định hướng cho quản lý agent sau khi gateway ổn định. [Product Concept v1.0, mục 4, 5, 8–10 và 13](../references/SaaS-AI-Gateway-Product-Concept-v1.0.docx)

## Bối cảnh sản phẩm

Các mô tả dưới đây đến từ README và tài liệu giới thiệu của từng dự án.

| Dự án | Vấn đề và đối tượng sử dụng | Giá trị chính | Nhóm chức năng được công bố |
|---|---|---|---|
| **9router** | Lập trình viên dùng IDE hoặc CLI AI phải đổi provider thủ công, gặp rate limit khi đang làm việc và khó tận dụng quota có sẵn. | Một endpoint để gọi nhiều nguồn model, tự động chuyển nguồn theo cấu hình và theo dõi mức dùng tập trung. | Kết nối API key, OAuth, nguồn free và self-hosted. Catalog, combo, fallback, nhiều tài khoản upstream, chuyển đổi giao thức, refresh token. Quota upstream, usage, chi phí ước tính, log, đồng bộ cấu hình và tối ưu token. [README 9router](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/README.md) · [Giới thiệu GitBook](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/gitbook/content/vi/index.md) · [Bắt đầu](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/gitbook/content/vi/getting-started/quick-start.md) |
| **Orca** | Lập trình viên dùng nhiều coding agent cần chạy song song, theo dõi công việc trên nhiều máy và review thay đổi trước khi đưa vào repo. | Điều phối agent và kiểm tra kết quả trong một IDE, tiếp tục theo dõi hoặc phản hồi từ xa. | Chat, terminal, orchestration, worktree song song, review diff, Git và tracker, host từ xa và ứng dụng mobile ghép nối để theo dõi hoặc điều khiển phiên agent. [README Orca](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/README.md) · [Giới thiệu Orca](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/docs/site/content/docs/index.mdx) · [Mobile companion](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/docs/site/content/docs/mobile.mdx) |

Các tuyên bố về khả năng tương thích, độ ổn định và free tier cần kiểm chứng ở bước sau nếu ảnh hưởng thiết kế. Tài liệu 9router mô tả chi phí trong dashboard là ước tính để theo dõi. Người dùng thanh toán trực tiếp cho upstream nếu dùng dịch vụ trả phí. [README 9router, Usage Analytics và FAQ](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/README.md)

### Đối chiếu với Product Concept v1.0

| Chủ đề | Định hướng trong v1.0 | Hệ quả cho khảo sát |
|---|---|---|
| **Người dùng và quyền sở hữu** | Mục 3, 7–9 và 16 đề xuất developer cá nhân hoặc team nhỏ, mô hình dữ liệu theo tenant từ đầu, có thể chỉ bật một owner trong MVP. | Yêu cầu trực tiếp ưu tiên cá nhân. Lần theo cách 9router phân biệt tài khoản dashboard với nhiều tài khoản upstream. Kiểm tra phạm vi quyền của tenant, project và key. |
| **Gateway và tương thích** | Mục 5–6 và 13 đề xuất OpenAI Chat Completions, model listing, SSE, adapter OpenAI-compatible và fallback có giới hạn. OAuth, Responses và Anthropic Messages tùy nhu cầu. | Dùng Chat Completions, model listing và SSE làm đường đọc chính. Lấy mẫu OAuth và free để hiểu vòng đời tích hợp. Quyết định endpoint và provider phải có lúc phát hành vẫn mở. |
| **Web và mobile** | Mục 7 đặt quản trị đầy đủ ở web, thao tác nhanh và theo dõi ở mobile. Roadmap mục 12 đặt web ở Phase 1, Mobile Gateway Console ở Phase 3 và mở rộng ở Phase 4. | Ghi các thao tác cần chung dữ liệu và quyền trên hai nền tảng. Mốc mobile bắt buộc lúc ra mắt vẫn là câu hỏi mở ở mục 16. |
| **Usage và gói Rouca** | Mục 4, 10 và 16 khuyến nghị BYOK trước, có thể thu phí nền tảng riêng. Managed inference chỉ cân nhắc sau khi có giới hạn chi tiêu, kiểm soát rủi ro và đối soát. | Mong muốn cấp quota Rouca xác định một nhánh nghiên cứu riêng. Cần hiểu khả năng đo mức dùng của 9router trước khi xác định phần cấp, giữ, trừ và đối soát quota Rouca. Thời điểm phát hành và cách tính quota còn mở. |
| **Quản lý agent** | Mục 4 và 12 đặt Desktop Companion và thực thi local ở giai đoạn sau gateway. | Dùng Orca để xác định những điểm kết nối tiềm năng giữa tài khoản, gateway và host. Đọc chi tiết agent khi mở phạm vi riêng. |

Nguồn đối chiếu là bản định hướng v1.0 ngày 28/11/2026. Các khuyến nghị trong tài liệu được dùng để đặt câu hỏi khảo sát. [Product Concept v1.0](../references/SaaS-AI-Gateway-Product-Concept-v1.0.docx)

## Phạm vi ưu tiên

- **9router** là nguồn chính. Ưu tiên vòng đời người dùng và phiên dashboard, provider connection, virtual key, catalog và phân giải model, routing và fallback, JSON/SSE, usage và quota upstream.
- **Rouca** là đích đối chiếu. Xem xét quyền sở hữu theo tenant/project, API quản trị dùng chung cho web và mobile, cùng các điểm cần bổ sung nếu Rouca cấp quota. Phân biệt bốn loại quyền gồm phiên đăng nhập, gateway key, credential upstream và quyền dùng gói.
- **Orca** được đọc ở mức sản phẩm. Ghi vai trò của agent, phiên làm việc, host và mobile để chuẩn bị cho giai đoạn sau.

## Tạm thời chưa khảo sát

- Implementation, schema, migration, chạy thử và benchmark trong bước xác định phạm vi này. Đọc sâu ở bước kế tiếp theo các luồng ưu tiên.
- Toàn bộ catalog provider, mọi cặp giao thức, media API, token saver, tích hợp IDE riêng, cloud sync và triển khai trên từng môi trường.
- Thiết kế UI native, hạ tầng cụ thể, giá bán, thanh toán và hoàn tiền. Giữ câu hỏi về quyền dùng, hạn mức và đối soát quota vì chúng ảnh hưởng trực tiếp đến gateway.
- Runtime/RPC của Orca, worktree, điều phối nhiều agent, shell và môi trường thực thi.

## Câu hỏi nghiên cứu

### Sản phẩm và nghiệp vụ

- Người dùng làm gì từ đăng nhập đến lần gọi model đầu tiên? Thao tác nào thuộc web, mobile và client gọi API?
- Người dùng chọn model và nguồn sử dụng ở đâu? Họ muốn dừng, đổi tài khoản upstream hay đổi model khi gặp lỗi hoặc hết hạn mức?
- Nếu Rouca cấp gói, người dùng mua quyền gì, quota được tính theo đơn vị nào, hết hạn hoặc reset khi nào và những model nào được dùng? Dashboard cần hiển thị phần đã dùng, đang giữ và còn lại thế nào?

### Kiến trúc và dữ liệu

- Điểm vào và ranh giới giữa xác thực, model resolver, router, adapter/executor và tác vụ ghi usage nằm ở đâu? Nhánh JSON và SSE khác nhau ở điểm nào?
- Tài khoản dashboard, provider definition, provider connection, model/alias, virtual key, request, lần gọi upstream và usage liên hệ bằng ID nào? Trạng thái nào thuộc một người dùng, một tenant hoặc cả instance?
- Nguồn số liệu token, quota và chi phí đến từ đâu? Cách nào truy từ một dòng thống kê về request, route thực thi và nguồn số liệu exact, estimated hoặc unknown?

### Bảo mật và vận hành

- Ai có thể tạo, xem, đổi và thu hồi từng loại credential? Bí mật được lưu và che ở đâu? Thu hồi có hiệu lực với các lần gọi sau vào lúc nào?
- Bằng chứng nào xác nhận không đọc hoặc dùng được key, connection, model và usage của tenant khác? Custom endpoint được kiểm soát tại đâu? Metadata và nội dung request được giữ theo chính sách nào?
- Gateway xử lý thế nào khi OAuth hết hạn, upstream trả 429 hoặc timeout, client ngắt stream hay thiếu usage? Tín hiệu nào giúp phân biệt lỗi payload, lỗi policy và lỗi upstream?

### Những thay đổi có thể cần khi làm SaaS

- Có thể tái sử dụng phần nào của routing, adapter và translation sau khi xác định các phụ thuộc vào cấu hình, lưu trữ hoặc trạng thái của instance? Phần nào cần tách để gắn quyền tenant/project?
- Cần bổ sung gì để tenant isolation, quyền virtual key, rate limit và fallback có cùng hiệu lực trên cả catalog, request path và dashboard? MVP một owner cần giữ ranh giới dữ liệu nào để mở rộng sau?
- Nếu cấp quota Rouca, ở đâu kiểm tra quyền và số dư trước khi gọi, xử lý nhiều request đồng thời và đối soát khi retry, fallback hoặc thiếu số liệu? Có thể gắn agent client vào hệ thống quyền gọi model của Rouca mà vẫn tách riêng quyền điều khiển host không?

## Các luồng ưu tiên

| Thứ tự | Luồng cần lần theo | Vì sao ưu tiên |
|---|---|---|
| 1 | **Đăng nhập → dashboard → đọc hoặc sửa tài nguyên**. Từ phiên của người dùng, theo quyền sở hữu provider connection, key và usage. | Làm rõ đơn vị sở hữu và điểm kiểm tra quyền trước khi dùng chung dịch vụ. |
| 2 | **Kết nối provider → thử kết nối → thấy model khả dụng → làm mới hoặc thu hồi**. Người dùng thêm một nguồn API key, một OAuth và một nguồn free để lấy mẫu. | Tách cách xác thực khỏi loại hạn mức, xác định khi nào connection thực sự gọi được. |
| 3 | **Cấp virtual key → xem `/v1/models` → gọi Chat Completions → nhận JSON/SSE**. Người dùng tạo key cho SDK hoặc CLI. Theo alias, chọn route, fallback và ca key bị thu hồi. | Nối hành trình client với phân quyền và khả năng tương thích cốt lõi. |
| 4 | **Request → ghi usage → thống kê và hạn mức upstream**. Gateway ghi nhận lần gọi, người dùng xem dashboard. So sánh ca thành công với ca stream ngắt hoặc thiếu usage. | Xác định số liệu nào đủ tin cậy cho dashboard và số liệu nào cần đối soát để dùng cho quota. |
| 5 | **Cấp quota Rouca → kiểm tra gói và số dư → gọi model → ghi khoản trừ hoặc chờ đối soát**. Người dùng gọi bằng nguồn Rouca cấp, gateway kiểm tra quyền và ghi usage. | Khảo sát khoảng trống nghiệp vụ của Rouca dựa trên kết quả đo usage. Luồng đề xuất cần xem xét ca hết quota, gọi đồng thời và retry. |

## Giả thuyết và thông tin còn thiếu

- **Người dùng đã cung cấp.** Rouca hướng đến cá nhân, có web và mobile, khảo sát 9router cho user, provider API key/OAuth/free, virtual key, model call và thống kê. Có định hướng cấp quota riêng lấy cảm hứng từ XingchiAPI và XAI247. Orca thuộc giai đoạn sau gateway.
- **Khuyến nghị trong v1.0.** BYOK trước, Chat Completions và SSE làm đường tương thích đầu tiên, một owner có thể đủ cho MVP, web quản trị và mobile theo dõi hoặc thao tác nhanh. BYOK nghĩa là người dùng tự kết nối và thanh toán cho upstream của mình. [Product Concept v1.0, mục 6–8 và 16](../references/SaaS-AI-Gateway-Product-Concept-v1.0.docx)
- **Giả thuyết khảo sát.** Một tenant cá nhân với một owner có thể đủ để mô tả ca đầu tiên. Một API quản trị có thể phục vụ web và mobile. BYOK và quota Rouca có thể dùng chung API gọi model nếu nguồn và quyền chi tiêu được xác định nhất quán.
- **Thông tin còn thiếu có thể đổi trọng tâm.** Client hoặc provider cần hỗ trợ đầu tiên, thời điểm đưa quota Rouca và mobile ra mắt, đơn vị và chu kỳ quota, quyền đổi nguồn khi phát sinh phí, hạn chế địa lý và thời gian giữ log/usage.

### Ba hướng về thời điểm đưa quota riêng vào sản phẩm

| Hướng cân nhắc | Trọng tâm khảo sát thay đổi thế nào |
|---|---|
| **BYOK ở lần phát hành đầu** | Ưu tiên kết nối provider cá nhân, routing và usage. Ghi yêu cầu dữ liệu để chuẩn bị quota riêng sau này, theo khuyến nghị v1.0. |
| **BYOK và thử nghiệm quota giới hạn** | Bổ sung một luồng cấp credit thử nghiệm để kiểm chứng đo usage, giới hạn chi tiêu, số dư và đối soát trước khi mở rộng. |
| **BYOK và quota thương mại cùng lúc ra mắt** | Đưa quyền dùng gói, chọn nguồn, đo và trừ quota, kiểm soát chi phí upstream và đối soát vào phạm vi khảo sát bắt buộc trước khi thiết kế MVP. |

## Điều kiện hoàn thành khảo sát ban đầu

- Có tóm tắt định vị, đối tượng, giá trị và nhóm chức năng công bố của 9router và Orca, kèm nguồn giới thiệu.
- Đã đối chiếu phạm vi với Product Concept v1.0 và ghi rõ các quyết định mở có thể thay đổi thứ tự khảo sát, nhất là thời điểm ra mắt quota Rouca và mobile.
- Có câu hỏi theo đủ bốn nhóm và 3–5 luồng có tác nhân, điểm bắt đầu, kết quả hoặc nhánh cần lần theo và lý do ưu tiên.
- Phạm vi ưu tiên, phần tạm hoãn, thông tin người dùng, khuyến nghị tài liệu và giả thuyết đều rõ. Mỗi phát hiện ở bước đọc code sau đó cần có dẫn chứng, hệ quả thiết kế hoặc câu hỏi còn mở.
