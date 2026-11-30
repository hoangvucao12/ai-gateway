# Nối MCP stdio với HTTP SSE

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

MCP bridge chuyển JSON-RPC giữa client và plugin preset chạy tiến trình con.

## Actor và điều kiện trước

Caller phải qua local-only guard và chọn plugin preset hợp lệ.

## Luồng thành công

1. GET `/api/mcp/{plugin}/sse` mở SSE và đăng ký session trên bridge. Khi chưa có process thích hợp, bridge spawn lệnh preset.
2. POST `/api/mcp/{plugin}/message` đọc JSON-RPC và gửi vào stdin, rồi trả 202. Output stdout được đọc theo dòng và gửi tới session SSE. Khi session cuối đóng, bridge dọn child.

## Luồng lỗi

- Plugin không được nhận dạng trả 404. JSON lỗi hoặc bridge chưa chạy có nhánh 500 ở POST. HTTP 202 chỉ xác nhận chuyển giao vào bridge.
- Chưa thấy retry bền, webhook hoặc replay cho JSON-RPC giữa hai lần connect.

## Tác động dữ liệu

- Bridge giữ process, buffer và session map trong RAM. Có side effect chạy tiến trình plugin. Không có transaction/queue SQLite cho phiên bridge.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [sse/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/mcp/%5Bplugin%5D/sse/route.js) | SSE session |
| [message/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/mcp/%5Bplugin%5D/message/route.js) | POST và 202 |
| [mcp/stdioSseBridge.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/mcp/stdioSseBridge.js) | Spawn, RPC và cleanup |
| [src/dashboardGuard.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/dashboardGuard.js) | Local-only gate |

## Kết quả kiểm chứng

Truy vết tĩnh. Không spawn plugin. Chưa thấy suite trực tiếp trong lần rà này.

## Câu hỏi chưa giải quyết

Nếu hai client cùng plugin gửi JSON-RPC, chúng tương quan response giữa các session thế nào?
