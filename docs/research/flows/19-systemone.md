# Gọi model quyết định SystemOne

**9router · `5ae63d22847e`** · [Danh mục và kiểm chứng chung](README.md)

## Tóm tắt

Endpoint SystemOne nhận `state` và model quyết định. Route có đường riêng ngoài chat.

## Actor và điều kiện trước

SDK có quyền model/payload SystemOne, provider có credential phù hợp.

## Luồng thành công

1. POST `/v1/systemone` kiểm tra JSON, key, `model` và `state`. Resolver tìm provider/model và có thể lấy `upstreamModelId` từ custom model. Handler kiểm tra payload theo model rồi áp quyền model đã resolve.
2. Chọn connection và refresh nếu cần. Core gọi adapter. Thành công trả response và ghi usage best effort nếu có. Lỗi phù hợp có thể loại account để thử account khác.

## Luồng lỗi

- Thiếu state/model hoặc sai payload trả 400. Key sai/policy chặn trả 401/403. Không có credential có nhánh 400. Các nhánh exhausted dùng lỗi đã gặp hoặc 503.
- Đọc custom config lỗi thì có nhánh dùng registry. Không coi mọi model SystemOne là cùng schema state.

## Tác động dữ liệu

- `kv` custom model có thể đổi mapping upstream. `providerConnections` giữ health/credential. `usageHistory` và tổng hợp có thể được ghi độc lập. Không có transaction xuyên gọi upstream.

## Bảng bằng chứng

| Bằng chứng | Điểm cần đọc |
|---|---|
| [systemone/route.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/v1/systemone/route.js) | POST |
| [handlers/systemone.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/handlers/systemone.js) | State, mapping, check quyền và usage |
| [unit/cloudflare-systemone.test.js](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/cloudflare-systemone.test.js) | Fixture model SystemOne |

## Kết quả kiểm chứng

Xem `cloudflare-systemone`. Chưa gọi model quyết định thật.

## Câu hỏi chưa giải quyết

Schema state/action nào ổn định giữa adapter, và chiến lược gọi SystemOne từ chat làm phát sinh thêm bao nhiêu lần gọi?
