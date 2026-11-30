# Tài liệu dự án Rouca

Bộ tài liệu này tập hợp yêu cầu sản phẩm, đặc tả nghiệp vụ, thiết kế kỹ thuật, nghiệm thu và bằng chứng khảo sát cho Rouca. Trạng thái các quyết định và kết quả kiểm chứng được cập nhật theo hồ sơ đến ngày **30/11/2026**.

## Bắt đầu từ đây

| Cần biết | Tài liệu |
|---|---|
| Ai dùng Rouca, giá trị sản phẩm và mục tiêu phát hành | [PRD](product/prd.md) · [Phạm vi MVP](product/mvp-scope.md) |
| Hành vi bắt buộc và cách kiểm thử | [Yêu cầu FR-001–FR-015](product/requirements.md) · [63 kịch bản Given/When/Then](product/acceptance-scenarios.md) · [Ma trận FR → API → dữ liệu → job → nghiệm thu](review/traceability-matrix.md) |
| Quyết định đã chốt, đề xuất và việc còn mở | [Sổ quyết định sản phẩm](product/open-decisions.md) · [Lựa chọn kỹ thuật và hệ quả](design/decisions.md) |
| Ranh giới module, request lifecycle và mục tiêu vận hành | [Kiến trúc](design/architecture.md) · [Bảo mật và vận hành](design/security-operations.md) |
| Hợp đồng tích hợp và dữ liệu | [OpenAPI 3.1](design/api.yaml) · [Mô hình dữ liệu](design/data-model.md) · [Job nền, callback và phục hồi](design/background-jobs.md) |
| Rủi ro triển khai và bằng chứng tương thích | [Review đặc tả](review/spec-review.md) · [Spike R03](review/r03-client-spike.md) · [Fixture request đã lọc](review/fixtures/r03-wire-shapes.json) |
| Kết quả khảo sát 9router và Orca | [Đề cương](research/00-research-brief.md) · [Baseline nguồn](research/01-source-baseline.md) · [Bản đồ codebase](research/02-codebase-map.md) · [35 luồng được khảo sát](research/flows/README.md) · [Phát hiện xuyên suốt](research/03-cross-cutting-findings.md) · [Đánh giá dự án nguồn](research/04-source-assessment.md) |
| Tài liệu đầu vào | [Sổ quyết định A1–E7](references/Rouca-Quyet-dinh-da-chot.docx) · [Product Concept v1.0](references/SaaS-AI-Gateway-Product-Concept-v1.0.docx) |

## Phạm vi Pilot hiện hành

- Rouca phục vụ developer cá nhân tại Việt Nam. Web quản trị dùng GitHub OAuth và một owner cho mỗi tenant. Pilot BYOK giới hạn 30 người, ngân sách hạ tầng và vận hành tối đa 20 USD/tháng, hỗ trợ 8–10 giờ/tuần.
- Mở API key upstream của OpenAI, Anthropic và Gemini. Ba giao diện là Chat Completions, Messages và Responses. Fallback chéo OpenAI ↔ Gemini chỉ áp cho Chat Completions nếu owner bật theo alias. OAuth upstream và custom URL có mốc mở riêng.
- Gateway key chỉ lưu hash, đọc được giá trị đầy đủ lúc cấp. Grant xác định theo tenant, key, catalog và giao diện. Usage giữ 90 ngày. Sau khi đóng tài khoản, xóa credential khỏi kho hoạt động ngay và xóa usage trong tối đa 7 ngày. Log và backup giữ tối đa 30 ngày.
- Quota thương mại, thanh toán tích hợp, mobile, team/project và agent thuộc các mốc sau Pilot. [Chi tiết trong sổ quyết định](product/open-decisions.md)

## Thứ tự ưu tiên khi đọc

1. Dùng quyết định sản phẩm mới nhất để xác định hành vi Pilot. Bảng cập nhật sau review trong sổ quyết định thay thế các lựa chọn cũ tương ứng trong Word hoặc phần lịch sử. [Sổ quyết định](product/open-decisions.md)
2. Dùng FR và Given/When/Then để xác định hợp đồng nghiệp vụ. Đọc OpenAPI cùng mô hình dữ liệu và job khi một thao tác có commit, retry hoặc hiệu lực sau restore. [Yêu cầu](product/requirements.md) · [Nghiệm thu](product/acceptance-scenarios.md) · [Ma trận truy vết](review/traceability-matrix.md)
3. Dùng phần cập nhật đầu báo cáo review để xem tình trạng sau khi chốt Pilot. Phần kết quả review ban đầu ghi lịch sử phát hiện. **R03 còn mở** ở whitelist và contract test qua Rouca cho Claude Code và Codex CLI. Số đo hiện có từ client thật qua stub cục bộ. Các kịch bản runtime của Rouca vẫn cần nghiệm thu trên implementation. [Review](review/spec-review.md) · [Spike R03](review/r03-client-spike.md)
4. Dùng khảo sát nguồn để tra bằng chứng và đánh giá tái sử dụng. Các liên kết mã nguồn trỏ tới commit khảo sát ghi trong baseline. Đường dẫn máy và lệnh trong báo cáo mô tả môi trường thử tại thời điểm khảo sát. [Baseline nguồn](research/01-source-baseline.md) · [Phương án tái sử dụng](research/04-source-assessment.md)
