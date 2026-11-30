---
name: rouca-delivery
description: Use when taking a Rouca L0–L7 task, preparing gate evidence, or checking Rouca acceptance. Covers spike boundaries and milestone handoffs in this workspace.
---

# Giao việc Rouca

1. Đọc quy tắc ở [AGENTS.md](../../../AGENTS.md) và hàng task trong [backlog](../../../docs/delivery/task-backlog.md). Dùng [kế hoạch](../../../docs/delivery/implementation-plan.md) để xác định các cổng G liên quan.
2. Tìm FR và AC tương ứng trong [ma trận](../../../docs/review/traceability-matrix.md). Phân biệt quyết định đã chốt với phương án ứng viên trong [sổ OD](../../../docs/product/open-decisions.md) và [ADR](../../../docs/design/decisions.md).
3. Với spike L0, lưu fixture, giả định, kết quả loại phương án và câu hỏi cần duyệt. Với T0-1, đối chiếu đủ 5 SDK + 4 Claude Code + 4 Codex CLI từ [fixture R03](../../../docs/review/fixtures/r03-wire-shapes.json). Duyệt whitelist G1 mở implementation từng cửa. Chỉ evidence T4-4 qua Rouca mới cho phép đóng R03.
4. Với task implementation, triển khai phần được duyệt. Nếu một cổng còn mở, tiếp tục phần độc lập với fixture khi task cho phép. Dùng [runbook local](../../../docs/development.md) để tái lập môi trường và [kế hoạch kiểm chứng](../../../docs/delivery/validation-plan.md) để chọn phép thử đúng lớp.
5. Bàn giao task ID, baseline, fixture hoặc bản build, điều kiện thử, lệnh/cwd/exit code, kết quả theo AC và điều kiện còn thiếu. Ghi mức bằng chứng và người cần quyết định khi chuyển cổng.
