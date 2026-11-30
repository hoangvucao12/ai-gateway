# AGENTS.md · Rouca

Áp dụng ở thư mục gốc và toàn bộ workspace Rouca. Dùng tiếng Việt cho báo cáo và tài liệu nghiệp vụ. Giữ code, test, lệnh và định danh theo quy ước hiện có.

## Nguồn quyết định

1. Yêu cầu trực tiếp của chủ dự án và hợp đồng thực thi đã duyệt trong phạm vi được giao.
2. [Sổ OD mới nhất](docs/product/open-decisions.md), [FR](docs/product/requirements.md), [AC](docs/product/acceptance-scenarios.md) và [ma trận truy vết](docs/review/traceability-matrix.md).
3. [Kế hoạch và cổng G](docs/delivery/implementation-plan.md), [backlog](docs/delivery/task-backlog.md) và tài liệu được chỉ tới từ [mục lục](docs/README.md). Dùng OpenAPI cùng data model và background jobs khi chạm dữ liệu, commit, retry hoặc restore.
4. Implementation, schema và migration hiện có để xác định baseline, caller và gap. Các phương án ADR hoặc trường OpenAPI còn mở cần cổng duyệt tương ứng.

Khi nguồn xung đột hoặc thiếu quyết định ảnh hưởng quyền, contract hoặc dữ liệu, ghi `CONTRACT DEVIATION` và dừng phần phụ thuộc. Không tự chọn hợp đồng thực thi khác, tự đóng R03 hoặc sửa đặc tả để hợp thức hóa code cũ.

## Workflow và quyền

- Đọc [README](README.md), task, FR/AC và tài liệu kỹ thuật liên quan. Ghi `HEAD` và `git status --short` trước sửa. Ghi rõ nếu Git chưa có commit. Lần theo caller, schema và migration liên quan, giữ thay đổi của người khác.
- Task nhỏ sửa đúng lớp và kiểm hồi quy. Feature trong domain theo task/hợp đồng được giao. Domain mới, đổi kiến trúc hoặc chuyển đổi dữ liệu cần plan và hợp đồng duyệt trước. Hợp đồng ghi objective, baseline, chuyển đổi, phạm vi file, bất biến, AC, phép thử, migration/rollback và nguồn duyệt.
- Quyền dùng fixture và môi trường local không bao gồm production, cloud trả phí, deploy, commit, push, migration/backfill thật, seed quyền hay thao tác phá hủy dữ liệu hoặc Git. Không mở hoặc in `.env` thật. Dùng tên biến từ `.env.example`.
- Dùng diff nhỏ, tái sử dụng logic và dependency. Ưu tiên type an toàn, kiểm input ở biên, giữ tính nhất quán khi retry/concurrency. Chỉ comment lý do nghiệp vụ hoặc lý do test mà code chưa thể hiện.
- Dùng [$rouca-delivery](.agents/skills/rouca-delivery/SKILL.md) khi nhận spike, task milestone hoặc chuẩn bị hồ sơ nghiệm thu. Dùng skill có sẵn phù hợp cho migration, debug, UI hay browser khi cần. Đọc hướng dẫn trước khi dùng, tránh phụ thuộc skill cá nhân để chạy lệnh repo.

## Bất biến của Rouca

- Web admin và inference dùng principal riêng. Tenant lấy từ phiên hoặc gateway key đã xác thực. Scope mọi query, count, job và cache theo tenant. Với quan hệ dữ liệu tenant, kiểm ràng buộc ownership ở DB theo thiết kế đã duyệt. Dùng fixture A/B cho ca quyền chéo.
- Gateway key chỉ trả toàn bộ lúc cấp và chỉ lưu digest. BYOK theo version, mã hóa theo thiết kế KMS đã duyệt. Không log token, URL mang bí mật, prompt, completion hay payload thô. Dữ liệu test dùng fixture tổng hợp.
- Kiểm policy trước dispatch, kiểm lại trước attempt sau. Revoke chặn dispatch mới và yêu cầu hủy upstream trong giới hạn OD-03. Giữ JSON/SSE, backpressure, disconnect và terminal event theo profile đã duyệt từng client. Chỉ Chat có fallback chéo OpenAI/Gemini khi owner bật và đủ điều kiện.
- Giữ dấu xóa/thu hồi khi restore. Không tái tạo dữ liệu đã xóa từ backup, spool hoặc kết quả trễ. Đổi nhiều bảng giữ invariant trong transaction, side effect bên ngoài dùng định danh idempotency, không giữ transaction qua I/O.
- Redis, payment, quota thương mại, OAuth upstream và custom URL chỉ triển khai khi milestone hoặc quyết định riêng cho phép. Reuse từ 9router/Orca cần quyết định G2 và kiểm license/dependency theo phạm vi.

## Backend và Web khi vào implementation

- Theo layout và stack đã duyệt. Với NestJS, giữ controller mỏng, validation/serializer theo hợp đồng, service sở hữu policy, repository giữ truy vấn. Route quản trị mặc định cần phiên và đúng tenant. Giữ OpenAPI và fixture contract đồng bộ với quyết định đã duyệt.
- Với React/Vite, giữ server state trong lớp query, các màn hình có loading/empty/error/success, thao tác phá hủy có xác nhận và phản hồi. Dùng semantic HTML, token thiết kế, keyboard/focus, text qua i18n theo scope đã duyệt. Kiểm responsive và WCAG 2.2 AA trên các luồng web liên quan.
- Dùng spec hiện có trước. Tạo NestJS spec khi có nghiệp vụ nhiều nhánh, orchestration với nhiều dependency, helper thuần dùng chung hoặc yêu cầu rõ. Không thêm spec riêng cho DTO, wiring, config tĩnh hay controller chỉ delegate. Spec mới có comment `Tại sao cần test này: ...`. Khi bỏ qua spec cho thay đổi NestJS, báo `Skip test spec - <lý do>`.
- Tạo migration mới, giữ nguyên SQL đã chia sẻ. Đọc SQL, kiểm fresh DB và upgrade nếu có dữ liệu, ghi đường phục hồi. Dùng fixture cô lập cho ca fail, race, retry và backfill. [Quy trình Prisma](docs/development.md#quy-trình-prisma)

## Kiểm chứng và báo cáo

- Chạy kiểm chứng có thật trong package liên quan. Root trước L0 có `npm run check` và `npm run db:smoke`. Khi package ứng dụng có script, chạy lint/test/build và integration cho thay đổi HTTP/auth/DB. Browser contract cần Playwright trên Rouca. Tương thích inference cần fixture dương/âm và replay qua Rouca theo [kế hoạch kiểm chứng](docs/delivery/validation-plan.md).
- Auth, isolation, quyền, usage và migration cần kiểm ca từ chối hoặc lỗi phù hợp. Build không thay runtime evidence. Tài liệu cần kiểm format, link local, heading, fence và whitespace Git. Giữ nguyên assertions đã chốt.
- Báo `VERIFIED`, `PARTIALLY VERIFIED` hoặc `BLOCKED`, kèm task ID, file/hành vi, lệnh, cwd, exit code, AC → evidence, deviations, rủi ro và bước kiểm tra tay còn lại. Phân biệt kết quả trên fixture, local runtime và Pilot.
