# R03 · Spike tương thích ba client

**30/11/2026.** Ba client thật kết nối HTTP/SSE tới stub trên loopback từ môi trường tạm với credential tổng hợp. Stub trả văn bản và tool call cố định. SDK gọi hàm giả lập, Claude Code đọc tệp tổng hợp bằng Read, Codex CLI gọi một tool MCP cục bộ chỉ trả marker cố định. Fixture lưu tên header, đường dẫn trường, kết quả Ajv 2020 và kết quả đóng kết nối. [Fixture](fixtures/r03-wire-shapes.json) · [OpenAPI](../design/api.yaml)

| Client và model gửi trong wire | Đã chạy với stub | Khớp request schema hiện tại |
|---|---|---|
| OpenAI JS SDK 6.9.1 · `gpt-4o` | JSON, SSE có usage, vòng function call và hủy bằng AbortController. | **5/5**. |
| Claude Code 2.1.325 · `claude-sonnet-4-6` | Text qua SSE, vòng Read có tool result, Ctrl+C qua ConPTY làm đóng kết nối trước khi server gửi event cuối. | **0/4**. |
| Codex CLI 0.172.0 · `gpt-5.4` | Text qua SSE, vòng MCP có tool result, Ctrl+C qua ConPTY làm đóng kết nối trước khi server gửi event cuối. | **0/4**. |

**Cách đọc.** 13 request gồm lượt trả tool result của từng client. Tất cả vòng tool đã hoàn tất với stub. Codex CLI báo thiếu model metadata cho provider cục bộ nhưng hoàn tất lượt text và tool. Việc mock chấp nhận payload chỉ chứng minh wire của phiên bản đã thử. Ajv kiểm schema request, còn Rouca, auth upstream, và tính hợp lệ với provider thật cần nghiệm thu theo AC-008-01/02. OpenAPI ghi 422 cho capability ngoài contract. Spike đo schema mismatch, chưa đo một response 422 do Rouca phát.

## Danh sách trường để quyết định whitelist

| Giao diện | Quan sát | Xử lý đề xuất trước khi khóa |
|---|---|---|
| Chat | Trong mẫu dùng `messages`, `model`, `stream`, `stream_options.include_usage` và function tools. | Giữ mẫu hiện tại cho SDK đã pin. Thử riêng các tham số còn lại của OD-07 và nhánh Gemini trước khi công bố. |
| Messages | Thêm `context_management`, `metadata`, `output_config`, `thinking` ở cấp gốc. Có `cache_control` trong system block và message content block. Thấy tên header `anthropic-version`, `anthropic-beta` và header session của CLI. | Định nghĩa schema theo cấu trúc từng khối. Phiên bản/beta đi qua adapter policy. Tách metadata vận hành của client khỏi payload có ý nghĩa với Anthropic. Quyết riêng trường nào được chuyển đi, trường nào loại theo quy tắc công bố và trường nào gây từ chối. |
| Responses | Thêm `client_metadata`, `include`, `parallel_tool_calls`, `prompt_cache_key`, `reasoning`. Lượt tool có `input[].namespace` và tool dạng namespace trong profile thử. | Xác minh cú pháp và semantics native của reasoning/include, cache và namespace. Test vòng tool đủ hai lượt. Header session/thread dùng cho quan sát thử, không dùng làm quyền tenant. Giữ quyết định hiện có về dữ liệu lưu bằng metadata tối thiểu. |

Chỉ chốt whitelist sau khi phân loại đường dẫn bắt buộc của tác vụ, schema từng trường, header nào được chuyển tới provider và dữ liệu nào phải bỏ trước logging. Không suy từ một trường đã thấy rằng mọi giá trị hay mọi tool type đều được hỗ trợ. [OD-01/07](../product/open-decisions.md)

## Kiểm chứng

- Từ `D:\orca+9router`, chạy Node 24.15.0 với `$env:TEMP/rouca-r03-spike/capture.cjs`, hai đường dẫn client đã pin, `design/api.yaml` và module YAML từ môi trường kiểm chứng. Runner khởi tạo loopback, diễn tập 10 lượt người dùng/SDK và kiểm tra 13 request quan sát được. Exit `0`. Kiểm chứng gồm ba lượt có tool result, ba lần đóng trước event cuối, hai Ctrl+C thật và tám mismatch schema từ hai CLI.
- Tác vụ đại diện được chuẩn hóa ở mức text/SSE, một lượt local tool và hủy. Không quan sát traffic của tài khoản thật. Mở khóa R03 đòi hỏi contract test trên phiên bản/model được công bố sau khi cập nhật validator/adapter đúng với whitelist đã duyệt. [Kịch bản FR-008](../product/acceptance-scenarios.md#fr-008)
