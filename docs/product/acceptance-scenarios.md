# Kịch bản nghiệm thu MVP Rouca

**Bước 8 · 29/11/2026.** Kịch bản là điều kiện nghiệm thu dự kiến. Mỗi mã AC cố định dưới một FR. **Có điều kiện** nghĩa là kịch bản cần giá trị hoặc contract đã duyệt để kết luận phát hành. Khi dùng fixture cho giá trị chưa duyệt, ghi kết quả là bằng chứng thử hành vi. [Đặc tả FR](requirements.md) · [Phạm vi MVP](mvp-scope.md) · [Sổ cập nhật quyết định](open-decisions.md)

## Thiết lập và bằng chứng

- Dùng hai tenant A/B độc lập, key và credential tổng hợp, GitHub/email giả lập, thời gian có thể kiểm soát và upstream giả lập trong môi trường cách ly. Kiểm tra qua điểm vào thực của ứng dụng. Dùng bộ đếm dispatch, kết quả nghiệp vụ và metadata đã lọc làm bằng chứng.
- Thu các dấu vết cần thiết gồm mã AC, bản build, môi trường, fixture, thời điểm, số dispatch, request/attempt ID và kết quả pass/fail/chưa chạy. Ghi cả lỗi và event đến muộn khi có. Dùng một số ít lượt gọi chủ động khi xác minh client/upstream thật đã được phép.
- E7 P0 gồm cách ly list/get/update/delete/gọi model, serialization secret và metering với retry, song song và nhiều giao diện inference. E7 P1 gồm restart, cancel SSE và refresh OAuth đa replica. Phase 1 vận hành một instance. Bằng chứng phối hợp refresh đa replica được ghi theo điều kiện mở rộng.

## FR-001

[Tự đăng ký và đăng nhập GitHub](requirements.md#fr-001)

| ID | Given | When | Then |
|---|---|---|---|
| AC-001-01 | GitHub xác nhận tài khoản hơn 30 ngày, email chính đã xác minh và còn chỗ. | Hoàn tất OAuth rồi đăng nhập lại cùng danh tính. | Có đúng một owner/tenant, email khôi phục đúng giá trị lúc đăng ký và không lấy thêm chỗ. |
| AC-001-02 | Dùng lần lượt fixture đúng 30 ngày, dưới 30 ngày, email chính chưa xác minh, chỉ email phụ đã xác minh và OAuth không hợp lệ. | Mỗi fixture thử đăng ký. | Không có tenant, phiên hay chỗ pilot được cấp. |
| AC-001-03 | Pilot có 29 người và hai danh tính đủ điều kiện. | Hai lượt đăng ký tranh chỗ cuối. Lặp test bằng hai callback của cùng danh tính. | Hai danh tính có đúng một người được cấp chỗ. Callback cùng danh tính chỉ tạo một tenant. |
| AC-001-04 | 30 người đã được cấp chỗ, một tenant đã đóng và log/PII của tenant được dọn. | Thử đăng ký lại GitHub ID đó và thử một GitHub ID mới, cả trước và sau restore snapshot cũ. | Cả hai đều bị từ chối. Đóng không hoàn slot. Chỉ dấu băm có khóa và dữ liệu tối thiểu để giữ suất tồn tại trong phạm vi đã định. |

## FR-002

[Phiên web và khôi phục owner](requirements.md#fr-002)

| ID | Given | When | Then |
|---|---|---|---|
| AC-002-01 | Owner có hai phiên web đang dùng và một virtual key. | Thu hồi toàn cục rồi dùng hai phiên cũ và gọi bằng key còn hợp lệ. | Phiên cũ bị từ chối. Virtual key tiếp tục theo vòng đời của FR-006. |
| AC-002-02 | Tài khoản có email chính xác minh lúc đăng ký. Một địa chỉ khác được nhập trong yêu cầu. | Yêu cầu khôi phục rồi dùng bằng chứng hợp lệ từ inbox đã lưu. | Chỉ inbox đã lưu nhận bằng chứng. Quyền owner trở lại đúng tenant, các phiên cũ mất quyền. Phản hồi công khai không tiết lộ tài khoản. |
| AC-002-03 | Có bằng chứng sai, hết hạn, đã dùng hoặc gắn tài khoản đã đóng. Có hai lần dùng song song một bằng chứng hợp lệ khác. | Thử khôi phục. | Các bằng chứng không hợp lệ đều thất bại. Tối đa một lần dùng hợp lệ thành công. **Có điều kiện** với TTL và cách chứng minh sở hữu inbox. |
| AC-002-04 | Confirm đã consume proof và thu hồi phiên cũ. Journal mất kết nối. | Nhận 503, thử lại proof cũ, rồi yêu cầu link trước và sau khi worker đối soát. | Không cấp phiên khi lỗi. Phiên cũ và proof cũ bị từ chối. Response yêu cầu link vẫn chung. Chỉ link mới xin sau đối soát có thể cấp phiên. |

## FR-003

[Quyền sở hữu và cách ly dữ liệu](requirements.md#fr-003)

| ID | Given | When | Then |
|---|---|---|---|
| AC-003-01 | A/B có connection, alias, key và usage riêng. Cache đã được làm nóng cho B. | A list, đếm, xem chi tiết, sửa, xóa và tra usage bằng ID của B. | Không trả dữ liệu, số đếm hoặc tín hiệu tồn tại của B. Không đổi trạng thái B. |
| AC-003-02 | A có key hợp lệ. B có model/alias và credential riêng. | A dùng key list/call tài nguyên B hoặc cấu hình alias trỏ connection B. | Không xuất hiện tài nguyên B trong catalog, không lưu tham chiếu chéo và có 0 upstream dispatch tới B. |
| AC-003-03 | Một tác vụ của A tham chiếu tài nguyên B hoặc nhận dữ liệu cũ sau khi A bị đóng. | Chạy hoặc chạy lại tác vụ, thử tải kết quả với quyền B. | Tác vụ dừng trước đọc/ghi/gọi ngoài sai tenant, không khôi phục dữ liệu A. |
| AC-003-04 | Có đường export được kích hoạt trong môi trường kiểm thử. | Tạo, chạy và tải export với bộ lọc chéo tenant hoặc bằng phiên đã bị thu hồi. | Bản xuất chỉ có metadata được phép trong tenant. Các yêu cầu sai quyền bị từ chối. **Có điều kiện** nếu đường export tồn tại. |
| AC-003-05 | Dùng chuỗi đánh dấu riêng cho virtual key, upstream API key, token OAuth và nội dung inference. | Thu read responses, thống kê, log, lỗi và bản xuất nếu có sau khi gọi và refresh. | Các chuỗi nhạy cảm vắng mặt cả trong tên thuộc tính lẫn giá trị. Kết quả cấp key một lần được kiểm tra riêng theo AC-006-01. |

## FR-004

[Quản lý BYOK và OAuth upstream](requirements.md#fr-004)

| ID | Given | When | Then |
|---|---|---|---|
| AC-004-01 | Owner còn chỗ và có credential của một provider được mở. | Tạo, test, kích hoạt, thay credential đã test rồi thu hồi. | Trạng thái đi qua pending/tested/active/revoked. Credential mã hóa qua KMS, web chỉ trả metadata. Test không tạo usage inference. Sau revoke, connection không nhận dispatch mới. |
| AC-004-02 | Connection đã active. Bản thay thế test sai hoặc lưu config đích/connection bị lỗi giữa chừng. | Yêu cầu thay credential hay cập nhật cả hai cấu hình. | Bản chưa test không được dùng. Lỗi lưu giữa chừng giữ cấu hình hiệu lực trước thao tác. |
| AC-004-03 | Provider OAuth được mở và owner nhận cảnh báo. Có thêm callback của tenant khác và callback đến muộn sau revoke. | Kết nối và refresh. Sau đó gửi các callback sai hoặc đến muộn. | Chỉ callback hợp lệ ghi credential đã mã hóa. Kết quả sai hoặc cũ không kích hoạt lại connection hay ghi đè dữ liệu tenant. **Có điều kiện** theo phương thức OAuth đã duyệt. |
| AC-004-04 | Connection active bị lỗi tạm thời thuộc policy cooldown đã duyệt. | Gọi trong cooldown và gọi sau khi đủ điều kiện phục hồi. | Không dispatch qua connection khi đang cooldown. Chỉ vào lại định tuyến khi đủ điều kiện. **Có điều kiện** theo policy cooldown. |
| AC-004-05 | Cấu hình mở pilot. | List provider, tạo connection bằng API key của từng hãng rồi thử tạo OAuth, gọi OAuth start/callback. | Chỉ ba tùy chọn API key được công bố. Nhánh OAuth upstream thất bại trước giữ chỗ, trao đổi token hoặc gọi provider. GitHub OAuth đăng nhập vẫn hoạt động. |
| AC-004-06 | Fixture ở mốc sau pilot cho phép OAuth ở một provider, có connection OAuth active và connection API key cùng provider. | Tắt phương thức OAuth trong lúc có lượt mới chuẩn bị dispatch. | Connection OAuth chuyển revoked và UI hiện method_disabled. Không có dispatch mới bằng OAuth sau khi tắt có hiệu lực. Connection API key không đổi. |

## FR-005

[Custom URL và kiểm tra đích upstream](requirements.md#fr-005)

| ID | Given | When | Then |
|---|---|---|---|
| AC-005-01 | URL hợp lệ trỏ mock thuộc phạm vi host được phép. | Owner test và client gửi inference hợp lệ. | Cả hai dùng cùng chính sách kiểm tra đích và tới đúng mock. **Có điều kiện** theo phạm vi host. |
| AC-005-02 | Bộ giả lập trả đích loopback, private, địa chỉ metadata, đích redirect bị chặn hoặc kết quả kiểm tra thay đổi trước khi kết nối. | Chạy lần lượt đường test và gọi. | Dừng trước khi gửi credential, payload hoặc mở kết nối tới đích bị chặn. |
| AC-005-03 | Connection đã test URL cũ, owner đổi URL. Request fixture vượt giới hạn body. | Thử dùng kết quả test cũ rồi gửi request vượt giới hạn. | URL mới phải kiểm tra lại. Request quá lớn trả lỗi với 0 upstream dispatch. **Có điều kiện** ở ngưỡng body. |
| AC-005-04 | Cấu hình mở pilot chỉ cho ba đích provider dựng sẵn. | Client thử tạo connection custom hoặc gửi base URL khi thay credential. | Request bị từ chối trước giữ slot/kiểm tra mạng. Test và inference của provider dựng sẵn vẫn qua guard chung. |

## FR-006

[Cấp và thu hồi virtual key](requirements.md#fr-006)

| ID | Given | When | Then |
|---|---|---|---|
| AC-006-01 | Owner còn quyền cấp và chọn alias hợp lệ. | Tạo key rồi list và đọc chi tiết. | Lúc cấp hiển thị key đầy đủ một lần. Kho chỉ có hash và metadata. Lượt đọc sau chỉ có định danh đã che. |
| AC-006-02 | K1 và K2 cùng tenant. Lượt K1 đang chờ dispatch. | Revoke K1 trước dispatch, lặp thao tác rồi gọi lại qua K1 và K2. | K1 bị từ chối, 0 lần gửi K1 sau revoke, K2 vẫn dùng được. |
| AC-006-03 | K1 có SSE đang mở trên từng giao diện, K2 cũng có stream. | Revoke K1 sau khi có nội dung đầu. Đo từ lúc server nhận yêu cầu revoke hợp lệ. | Trong ≤5 giây gateway ngừng phát các stream K1 và gửi abort upstream. Usage ghi hủy nếu còn quyền ghi. Stream K2 tiếp tục. Tín hiệu kết thúc cụ thể theo contract từng giao diện. |
| AC-006-04 | DB đã cấp key nhưng response 201 mất. Có hai key trùng tên. | Owner retry cùng Idempotency-Key và input, sau đó thử lại bằng input khác và bằng tenant khác. | Replay đúng nhận 409 key_already_issued với đúng keyId, maskedKey. Không có raw secret, key mới hoặc thêm suất. Input khác được conflict chung. Tenant khác không thấy dữ liệu của lần cấp này. |

## FR-007

[Catalog, alias và policy model](requirements.md#fr-007)

| ID | Given | When | Then |
|---|---|---|---|
| AC-007-01 | Một key được cấp alias A và thiếu quyền alias B. Cả hai có connection active cùng tenant. | Owner xem quyền key, client list rồi thử gọi A và B. | Cùng policy và giao diện, A được list và có thể dispatch, B vắng mặt và bị từ chối trước dispatch. |
| AC-007-02 | Client đã list alias A và có cache quyền cũ. | Owner rút quyền hoặc thu hồi connection trước lần gửi mới. | Lượt gọi không dispatch dựa vào quyền cũ. Catalog mới phản ánh trạng thái hiệu lực theo contract. |
| AC-007-03 | Cùng catalog ID C hỗ trợ Chat và Responses, key K chỉ được cấp (C, Chat), tenant khác cũng có tên C. | Xem dashboard và listing có/không có filter, gọi C qua cả hai cửa rồi cấp thêm grant Responses. | Trước khi cấp thêm, chỉ Chat được dispatch. Listing gộp không cấp quyền Responses. Sau khi cấp thêm, hai grant tồn tại độc lập. Tài nguyên tenant khác vắng mặt. |
| AC-007-04 | Key active K có mỗi grant alias A. | Xóa A, đọc/list K, gọi bằng K và tạo alias mới trùng tên A. | K vẫn active, allowlist rỗng hợp lệ, catalog rỗng và 0 dispatch. Alias mới không nhận grant cũ. Cấp một key mới với allowlist rỗng bị từ chối. |

## FR-008

[Inference JSON/SSE trên ba giao diện](requirements.md#fr-008)

| ID | Given | When | Then |
|---|---|---|---|
| AC-008-01 | Owner mới có GitHub hợp lệ. Từng cặp client/model/provider trong ma trận FR-008 đã chọn version. | Chạy đăng ký → test và kích hoạt connection → cấp key → cấu hình OpenAI SDK, Claude Code hoặc Codex CLI → gọi → xem usage. | Mỗi client hoàn tất tác vụ đại diện qua đúng giao diện, provider và request ID. Chat có bằng chứng riêng cho OpenAI và Gemini. **Có điều kiện** theo ma trận công bố. |
| AC-008-02 | Mỗi giao diện có fixture thành công JSON/SSE và các trường trong contract đã duyệt. | Gọi ở từng chế độ và kiểm tra kết quả bằng bộ kiểm tra contract. | JSON hợp lệ, SSE có sự kiện kết thúc đúng giao diện, usage được định dạng theo contract. **Có điều kiện** theo tập trường đã duyệt. |
| AC-008-03 | Có payload sai cú pháp, model ngoài quyền hoặc capability ngoài contract. | Gọi từng giao diện. | Client nhận loại lỗi tương ứng, 0 dispatch. |
| AC-008-04 | Mỗi giao diện có SSE đang mở. | Client ngắt trước kết thúc hoặc upstream lỗi sau khi đã trả nội dung. | Luồng kết thúc, không có completion thay thế. Ghi lỗi/hủy và yêu cầu hủy upstream khi client ngắt. |

## FR-009

[Chọn route, retry và fallback](requirements.md#fr-009)

| ID | Given | When | Then |
|---|---|---|---|
| AC-009-01 | Hai alias Chat opt-in, một OpenAI → Gemini và một Gemini → OpenAI. Cả hai đích thuộc tenant và tương thích. | Mock đích chính lỗi đủ điều kiện trước khi trả nội dung. | Đi đúng thứ tự, một request ID với hai attempt ID, đích sau chỉ dùng credential BYOK của nó. **Có điều kiện** theo nhóm lỗi được duyệt. |
| AC-009-02 | Alias Chat chưa opt-in, hoặc lời gọi đi Messages/Responses. | Đích chính lỗi trong một nhóm có thể retry. | Không có dispatch sang provider khác. |
| AC-009-03 | Có đích dự phòng nhưng request sai scope, vượt budget, hết deadline hoặc đích bị revoke trước attempt sau. | Gọi qua alias hoặc mô phỏng sự kiện giữa hai lần thử. | Không dispatch trái policy, không dùng nguồn Rouca, giữ được dấu vết các attempt đã gửi. |
| AC-009-04 | Bộ giả lập trả các lỗi retry liên tiếp. | Gọi với trần attempt và deadline đã cấu hình. | Dừng tại giới hạn đến trước và trả kết quả cuối rõ cho client. **Có điều kiện** ở các ngưỡng thực. |
| AC-009-05 | Alias Chat opt-in, hai đích hợp lệ và lỗi đủ điều kiện retry. Stub đưa lỗi lần lượt sau headers, sau event mở đang buffer, sau byte text và sau byte tool delta. | Quan sát SSE client và số dispatch qua từng mốc. | Hai mốc trước nội dung có thể thử đích kế, bỏ event mở của attempt thua. Hai mốc sau nội dung kết thúc có lỗi và không có attempt mới. |

## FR-010

[Ghi usage, giá ước tính và xem lịch sử](requirements.md#fr-010)

| ID | Given | When | Then |
|---|---|---|---|
| AC-010-01 | Chat có retry/fallback thành công. Messages và Responses nhận request đồng thời có nội dung giống nhau. | Gọi cả ba giao diện và xử lý lại một bản tin ghi usage cùng ID. | Một kết quả logic mỗi request, attempt ID riêng, không đếm trùng; tổng theo provider/model quy được về từng attempt. |
| AC-010-02 | Fixtures có usage upstream đầy đủ, thiếu nhưng đủ căn cứ estimate, và thiếu khi stream bị hủy. | Hoàn tất hoặc hủy từng lượt, mở chi tiết web. | Nguồn lần lượt exact, estimated hoặc unknown. Lượt unknown không giả thành 0. Giá ước tính nếu có ghi đúng phiên bản bảng giá. |
| AC-010-03 | Kho usage tạm gián đoạn lúc ghi một kết quả vẫn còn trong hạn retention. Có thêm lượt listing và test connection. | Phục hồi kho và chạy lại xử lý usage. | Lỗi ghi quan sát được, bản ghi cùng ID xuất hiện đúng một lần sau khi xử lý lại. Listing/test không tăng số inference. |
| AC-010-04 | Có lần chưa gửi, lần đã gửi rồi lỗi/hủy, và crash chỉ còn intent hoặc còn bằng chứng gửi. | Đọc chi tiết và tổng hợp API, phát lại terminal event hai lần. | Chỉ có cặp status/dispatchEvidence hợp lệ. Chưa gửi không tính dispatch, bất định được đếm riêng, đã xác nhận được đếm đúng một lần. Unknown không thành 0 token. |

## FR-011

[Hạn mức pilot và ranh giới quota](requirements.md#fr-011)

| ID | Given | When | Then |
|---|---|---|---|
| AC-011-01 | Tenant còn một suất. Fixture có connection ở pending/tested/active/cooldown/revoked và key active/revoked. | So số hiển thị, giả lập lỗi lưu, tranh suất cuối rồi thử tạo key sau khi revoke. | Các trạng thái còn sống tính suất, revoked không tính. Chỉ một lần tạo hợp lệ nhận suất cuối. Có thể xoay key sau revoke. Giới hạn số dùng giá trị cấu hình để chạy fixture. |
| AC-011-02 | Có giới hạn dịch vụ cấu hình và fixture upstream trả 429 riêng. | Gửi lần lượt request vượt giới hạn Rouca và request hợp lệ tới upstream. | Lỗi Rouca chặn trước dispatch. Lỗi 429 có nguồn upstream, áp dụng FR-009 và không lách giới hạn. |
| AC-011-03 | Pilot BYOK có lượt thành công, timeout sau dispatch và lượt hủy. | Gọi và kiểm tra usage cùng dữ liệu tài chính. | Có dấu vết usage đúng nguồn. Không sinh số dư, giữ, trừ, hoàn credit hoặc giao dịch thanh toán Rouca. |

## FR-012

[Retention và xóa usage theo tenant](requirements.md#fr-012)

| ID | Given | When | Then |
|---|---|---|---|
| AC-012-01 | Cả A/B có bản ghi ngay trước và tại biên 90 ngày. | Chạy retention ở thời điểm kiểm soát. | Usage đến hạn mất khỏi chi tiết và tổng hợp, usage chưa đến hạn vẫn có. Dùng chung biên 90 ngày cho hai tenant. |
| AC-012-02 | A có usage cần xóa và một lượt ghi/tổng hợp đến muộn trong phạm vi xóa. B có dữ liệu riêng. | A xóa, lặp yêu cầu, chạy job cũ và mở cache. | Dữ liệu đã xóa không xuất hiện lại. Connection/key A vẫn dùng được, usage B giữ nguyên. **Có điều kiện** với ranh giới thời gian và phạm vi xóa đã duyệt. |
| AC-012-03 | Job xóa lỗi tạm giữa chừng. | Khắc phục rồi chạy lại cùng yêu cầu. | Trạng thái lỗi quan sát được. Job hoàn tất phạm vi xóa mà không ảnh hưởng dữ liệu ngoài phạm vi. |
| AC-012-04 | Attempt 1 đã gửi hợp lệ trước cutoff. Attempt 2 đủ điều kiện fallback theo policy hiện hành và chưa commit SSE. | Owner xóa riêng usage đúng lúc attempt 1 lỗi. Giả lập callback và spool replay muộn. | Attempt 2 có thể hoàn tất trả lời. Epoch cũ không tạo lại usage, tổng hợp, log usage hoặc spool. Request mới cùng timestamp nhưng epoch mới được ghi đúng. |

## FR-013

[Đóng tài khoản và xóa credential](requirements.md#fr-013)

| ID | Given | When | Then |
|---|---|---|---|
| AC-013-01 | A có session, key, credential, stream và job refresh đang chạy. | Owner A xác nhận đóng, sau đó refresh và callback usage cũ trả về. | Phiên/key mất quyền, stream dừng, credential bị xóa khỏi kho hoạt động trong thao tác đóng. Job/callback cũ không gọi thêm bằng credential A hoặc tạo lại dữ liệu. B không bị ảnh hưởng. |
| AC-013-02 | Xóa credential tạm lỗi và owner gửi trùng thao tác đóng. | Chạy lại xử lý sau khi kho phục hồi. Kiểm tra tại ranh giới t0 + 7 ngày, với t0 là thời điểm khóa tenant bằng intent đóng. | Tenant bị khóa từ t0, không báo hoàn tất xóa trong lúc lỗi. Chỉ một kết quả đóng. Không còn usage thuộc tenant trong kho hoạt động muộn hơn t0 + 7 ngày. |
| AC-013-03 | Refresh, test và inference lần lượt đang ngay trước mở I/O hoặc đã bắt đầu với handle đã đăng ký. | Cho close thắng trước gate rồi thử lịch close tới sau khi bắt đầu I/O. | Lịch thứ nhất có 0 lần gửi sau khóa. Lịch thứ hai yêu cầu abort từng loại. Completion cũ không commit token, cấu hình hay usage. Tenant khác vẫn hoạt động. Refresh chạy bằng fixture ở mốc có mở OAuth upstream. |

## FR-014

[Vận hành pilot và readiness](requirements.md#fr-014)

| ID | Given | When | Then |
|---|---|---|---|
| AC-014-01 | Tiến trình sống, DB chưa sẵn sàng. Sau đó DB phục hồi. | Kiểm tra liveness/readiness ở hai thời điểm. | Liveness báo sống. Readiness từ chối nhận traffic khi DB chưa sẵn sàng và cho nhận khi các điều kiện bắt buộc đạt. |
| AC-014-02 | Một instance/region, có key đã revoke. | Kiểm tra lockfile và digest, restart rồi thử key. | Bản phát hành truy về đúng image và lockfile, key đã revoke vẫn bị chặn trước upstream. |
| AC-014-03 | Dự toán hoặc hóa đơn có từng khoản VPS, Database/Redis và KMS theo tải pilot. | Cộng chi phí hạ tầng và vận hành để đối chiếu. | Có kết quả ≤20 USD/tháng hoặc ghi chưa đạt điều kiện vận hành. Ghi mức dùng quỹ hỗ trợ theo tuần để kiểm tra giả thuyết phục vụ 30 người. **Có điều kiện** theo stack, region và tải đã chọn. |

## FR-015

[Log, backup và khôi phục an toàn](requirements.md#fr-015)

| ID | Given | When | Then |
|---|---|---|---|
| AC-015-01 | Backup có trước lúc A đóng và trước lúc B thu hồi phiên, key và connection. B còn credential/key hợp lệ khác. | Restore, áp danh sách xóa và trạng thái thu hồi rồi thử login, phiên, key, credential và usage. | A không xuất hiện lại. Phiên/key đã revoke bị chặn, connection đã thu hồi không được dùng. Credential/key còn hợp lệ của B dùng đúng tenant. Ghi thời điểm dữ liệu và thời gian phục hồi theo nhóm. |
| AC-015-02 | Bản restore thiếu KMS hoặc không có thông tin xóa/thu hồi cần thiết. | Thử đưa hệ thống nhận traffic. | Readiness giữ trạng thái chưa sẵn sàng, có lý do vận hành có thể xử lý. |
| AC-015-03 | Fixture có log/backup hai phía mốc tạo + 30 ngày, và mục spool đã replay, đã loại bỏ hoặc chưa xác định commit. | Chạy vòng đời và replay. | Log/backup đến hạn bị xóa. Mục spool đã commit hoặc xác nhận loại bỏ được dọn ngay. Mục chưa xác định commit vẫn được giữ để đối soát. Log còn hạn không chứa raw content hoặc credential. |
| AC-015-04 | Backup còn key K được gọi A và B, alias X có hai đích. Sau backup owner bỏ B khỏi K, bỏ đích của X hoặc xóa X. Lệnh đã được xác nhận. Một key/alias khác và tenant khác giữ nguyên. | Restore backup cũ, áp các marker rồi thử list, call và fallback. Thử sau mỗi lần mất kết nối trước/sau xác nhận marker. | Bản dưới floor bị `review_required` trước readiness. K hoặc X bị chặn đúng phạm vi và 0 dispatch theo policy cũ. Scope khác tiếp tục hoạt động. Retry lệnh cùng ý định giữ cùng floor và chỉ báo thành công khi marker bền. |
| AC-015-05 | K và X bị `review_required`. Có grant cũ trỏ tới X và có alias mới cùng tên nhưng ID khác. | Owner xem trạng thái, thử xác nhận bản không hợp lệ rồi gửi policy/route đầy đủ hợp lệ, hoặc xác nhận xóa X. | Bản không hợp lệ không mở khóa. Bản hợp lệ được version lớn hơn floor và mở đúng scope. Alias mới không nhận quyền cũ. Key đã revoke vẫn bị chặn. |
| AC-015-06 | Có snapshot trước lệnh revoke. Fixture mất VPS ở ba điểm gồm chỉ có DB intent, object marker chưa công bố, và head đã công bố nhưng response chưa về. | Restore và thử lại thao tác với cùng ý định sau khi service lên. | Hai điểm đầu owner chưa có xác nhận thành công và có thể gửi lại. Điểm cuối marker được replay, quyền đã mất vẫn bị chặn. Không mở nếu không chứng minh được tính toàn vẹn tới head đã công bố. |

## Bằng chứng trước mỗi mốc

| Mốc | Bằng chứng cần |
|---|---|
| Pilot BYOK | Có kết quả ba client theo AC-008-01, quyền và nội dung theo AC-003-01–05, revoke theo AC-006-02–03, fallback AC-009-01–04, metering AC-010-01–03, và kết quả xóa/restore theo FR-012–FR-015. AC có điều kiện được khóa bằng contract hoặc giá trị đã duyệt cho tuyến tính năng tương ứng. |
| Mở OAuth upstream | Chứng minh cảnh báo, flow và cách ly theo FR-004, xác minh điều khoản theo từng phương thức/provider. Refresh phối hợp đa replica có bằng chứng riêng trước khi chạy đa replica. |
| Chọn code tái sử dụng | Nếu dùng lại helper/adapter, ghi danh sách file, dependency và notice cùng kết quả spike OD-08. Translator chỉ dùng để tham chiếu fixture. |
| Quota thương mại sau MVP | Mở bộ nghiệm thu riêng khi khóa OD-09, gồm tranh số dư, reserve trước dispatch, retry/chống trừ trùng, quyết toán, hết hạn hoặc hoàn khoản giữ, usage đến muộn, trần chi phí và quyền thương mại upstream. |
