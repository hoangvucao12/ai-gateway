# Hồ sơ T0-2 · Chọn cấu hình local, stack ADR và dự toán Pilot 30 ngày

**Trạng thái bằng chứng:** `VERIFIED` (dự toán định lượng trên báo giá công khai ngày `2026-11-30` cho `ap-southeast-1` Singapore và đã chạy baseline DB/check local). **Chờ duyệt G3** từ Chủ dự án cho stack, journal/KMS identity và cấu hình Pilot.

**Ngữ cảnh kiểm chứng:**

- Repo Rouca: `HEAD` `251acf60e24b13e635c2ff8c45fe03e25a4fff1b`.
- Công cụ baseline local đã chạy đạt: Node `24.15.0`, npm `11.12.1`, Docker Engine `linux` / Docker Compose `v5.7.0`, PostgreSQL `17-bookworm`, Prisma `7.10.1` (`npm.cmd run check` exit `0`, `npm.cmd run db:smoke` exit `0` — `Migration smoke OK`).
- Người thực hiện: Agent (L0 spike) · Người duyệt G3 đề xuất: Chủ dự án (sau khi Ops trình số đo và dự toán).

---

## 1. Bảng đối chiếu ADR-01–06 và ADR-08–10 (Cấu hình tham chiếu vs Thay thế)

| ADR                                | Cấu hình tham chiếu (đề nghị G3)                                                 | Lựa chọn thay thế                                                                  | Hệ quả RAM, Restore, Vận hành & Chi phí                                                                                                                                                                                                                          | Trạng thái baseline local                                                           |
| ---------------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **ADR-01 · Ranh giới deploy**      | Modular monolith, 1 process HTTP + worker                                        | Tách gateway / control plane / worker riêng                                        | Tách sớm thêm đồng bộ revoke/policy xuyên process, tăng RAM và công deploy/giám sát. Monolith giữ 1 registry abort handle trong RAM.                                                                                                                             | Chưa có code `src/` (mở ở T1-1 sau G3).                                             |
| **ADR-02 · Web & backend**         | TypeScript + NestJS + React/Vite (cùng origin)                                   | Next.js full stack                                                                 | Next.js ghép handler inference với lifecycle framework web, cần kiểm chứng proxy buffering/abort kỹ hơn. NestJS + Vite phục vụ static gọn, adapter SSE tách biệt.                                                                                                | Đề nghị giữ NestJS + React/Vite cho T1-1.                                           |
| **ADR-03 · DB & ownership**        | PostgreSQL 17 đồng vị trí trên cùng VPS (Config A)                               | Managed PostgreSQL (Config B) hoặc SQLite                                          | **Managed PG** ($15/tháng riêng DB) làm tổng vượt trần $20/tháng (~$32.49). **SQLite** đơn giản nhưng thiếu khóa hàng `SKIP LOCKED`, composite FK kiểm soát contention tốt và đường nâng cấp. Co-located PG giữ RAM chặt trong 2 GB (cần đo đỉnh lúc `pg_dump`). | **Đã chạy local:** `npm run db:smoke` pass trên PG `17-bookworm` + Prisma `7.10.1`. |
| **ADR-04 · Giao việc nền**         | Transactional outbox trong PostgreSQL + lease có thế hệ                          | Timer RAM hoặc broker Redis riêng                                                  | Timer RAM mất việc khi restart; Redis thêm RAM và chi phí/điểm phục hồi mới không cần cho 30 người.                                                                                                                                                              | Thiết kế sẵn trong `background-jobs.md` (T1-2).                                     |
| **ADR-05 · Session & virtual key** | Opaque session DB + virtual key băm 1 chiều + receipt idempotency                | JWT stateless hoặc lưu ciphertext key                                              | JWT làm revoke phụ thuộc TTL/blacklist; lưu ciphertext trái quy tắc chỉ trả key một lần.                                                                                                                                                                         | Chưa triển khai (L1/L2).                                                            |
| **ADR-06 · Connection & egress**   | Tách definition, candidate/active revision, ciphertext KMS, 1 egress guard       | Cho phép mọi URL công cộng ngay ngày đầu                                           | Mở custom URL ngày đầu tăng diện tích SSRF/redirect; Pilot khóa 3 provider dựng sẵn dùng API key.                                                                                                                                                                | Đề nghị giữ cố định cho G3.                                                         |
| **ADR-08 · Metering**              | Intent `prepared` trước dispatch, finalize theo ID, spool cục bộ bền             | Log best-effort hoặc materialized rollup sớm                                       | Best-effort làm mất số liệu khi DB rớt; rollup tăng chỗ phải đồng bộ xóa 90 ngày/đóng tài khoản.                                                                                                                                                                 | Chưa triển khai (L3/L5).                                                            |
| **ADR-09 · Xóa & chống hồi sinh**  | Journal append-only ngoài VPS (S3 `ap-southeast-1` có Versioning/Object Lock)    | Chỉ dựa vào snapshot DB hoặc vô hiệu mọi key khi restore                           | Snapshot DB không chứa lệnh revoke sau T; vô hiệu toàn bộ key làm gián đoạn tenant hợp lệ (B).                                                                                                                                                                   | Độc lập về hạ tầng; kiểm nghiệm logic ở **T0-4**.                                   |
| **ADR-10 · Hạ tầng & backup**      | **Config A:** Lightsail 2 GB IPv4 Singapore + PG đồng vị trí + KMS + S3 off-host | **Config B:** Lightsail Managed PG ($15) hoặc EC2 `t4g.small` (~$22+ kèm EBS/IPv4) | Config A đạt **$15.99/30 ngày** (kể cả VAT 10% giả định), vừa khít ngân sách ≤$20. Config B ($32.49) và EC2 (> $20) đều vượt trần.                                                                                                                               | Đề nghị **Config A** cho Pilot.                                                     |

_(Ghi chú: ADR-07 adapter Chat xử lý riêng ở T0-3 / G2; ADR-11/12 thuộc R01/R02 trong data-model)._

---

## 2. Giả định tải Pilot (30 người dùng, kỳ 30 ngày, `ap-southeast-1` Singapore)

| Thông số giả định                              | Tải cơ sở (Baseline) | Tải stress 10× (Sensitivity) | Ghi chú                                                                             |
| ---------------------------------------------- | -------------------: | ---------------------------: | ----------------------------------------------------------------------------------- |
| Số người dùng tối đa                           |                   30 |                           30 | Trần đã chốt OD-02                                                                  |
| Request / người / ngày                         |                  100 |                        1,000 | Tổng 90,000 req/30d (cơ sở) hoặc 900,000 req/30d (stress)                           |
| Số lần KMS decrypt / request                   |                    1 |                            1 | Giả sử không cache DEK trong RAM (mức chi phí trần; có cache ngắn hạn còn thấp hơn) |
| KMS wrap/test/backup/tháng                     |                1,000 |                        1,000 | Tổng KMS: 91,000 (cơ sở) hoặc 901,000 (stress)                                      |
| Journal marker mới/tháng                       |                5,000 |                       20,000 | Mỗi marker gồm một PUT object và một PUT head. 30 PUT khác cho backup hằng ngày.    |
| Journal đọc/đối soát (`GET`)/tháng             |               10,000 |                       10,000 | Readiness / restore / reconcile                                                     |
| Dung lượng backup trung bình trên S3 (30 ngày) |                15 GB |                        30 GB | 30 bản `pg_dump` nén giữ quay vòng ≤30 ngày (~0.5–1 GB/ngày)                        |
| Egress tổng ra Internet/tháng                  |                25 GB |                        25 GB | Nằm sâu trong gói 3 TB của Lightsail                                                |
| Email khôi phục (`AWS SES`)/tháng              |                  300 |                          300 | ~10 email/người/tháng                                                               |
| Thuế VAT ước tính trên hóa đơn AWS             |                  10% |                          10% | Khoản nhạy cảm tùy pháp nhân/địa chỉ thanh toán AWS tại VN                          |

---

## 3. So sánh chi phí 30 ngày: Cấu hình A vs Cấu hình B (`ap-southeast-1`)

**Ngày tra giá:** `2026-11-30` · **Đơn vị:** USD / 30 ngày.

| Hạng mục                               | Gói & Đơn giá (Singapore `ap-southeast-1`)                                                                                                                                                          | Nguồn tra cứu                                                                                                                                      | Đã gộp trong VPS?              | Config A (Co-located PG) | Config B (Managed PG 1 GB) |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | -----------------------: | -------------------------: |
| **Compute + IPv4 + SSD + Transfer**    | AWS Lightsail Linux/Unix 2 GB RAM, 2 vCPU, 60 GB SSD, 3 TB transfer, Static IPv4: **$12.00/tháng**                                                                                                  | [Gói Lightsail](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-bundles.html) (`2026-11-30`)                               | Có (60 GB, 3 TB, 1 IPv4)       |               **$12.00** |                 **$12.00** |
| **PostgreSQL 17**                      | Config A: chạy cùng VPS (đã tính trong $12). Config B: Lightsail Managed PostgreSQL Standard 1 GB RAM / 1 vCPU / 40 GB SSD / 100 GB transfer: **$15.00/tháng**                                      | [Giá Lightsail Managed DB](https://aws.amazon.com/lightsail/pricing/) (`2026-11-30`)                                                               | Config A: Có · Config B: Không |                **$0.00** |                 **$15.00** |
| **Data transfer overage**              | Lightsail $0.12/GB ngoài 3 TB (25 GB ≪ 3 TB). Managed DB $0.12/GB ngoài 100 GB.                                                                                                                     | [Lightsail Data Transfer](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-data-transfer-allowance.html) (`2026-11-30`) | Có (trong 3 TB)                |                **$0.00** |                  **$0.00** |
| **AWS KMS (CMK storage)**              | 1 Customer Managed Key: **$1.00/tháng** (nếu bật auto-rotate năm 1–2 cộng $1/lần quay, tối đa +$2)                                                                                                  | [Giá AWS KMS](https://aws.amazon.com/kms/pricing/) (`2026-11-30`)                                                                                  | Không                          |                **$1.00** |                  **$1.00** |
| **AWS KMS (API requests)**             | Miễn phí 20,000 req đầu/tháng toàn cầu; vượt ngưỡng **$0.03 / 10,000 req** symmetric. Baseline 91,000 req → 71,000 tính phí = $0.213                                                                | [Giá AWS KMS](https://aws.amazon.com/kms/pricing/) (`2026-11-30`)                                                                                  | Không                          |                **$0.21** |                  **$0.21** |
| **Object Store Backup & Journal (S3)** | S3 Standard `ap-southeast-1`: **$0.025/GB-tháng** × 15 GB = $0.375; PUT (marker + head) **$0.005/1k** × 10.03k = $0.05015; GET **$0.0004/1k** × 10k = $0.004; Egress S3 ≤100 GB/tháng miễn phí = $0 | [Giá S3, chọn Asia Pacific (Singapore)](https://aws.amazon.com/s3/pricing/) (`2026-11-30`)                                                         | Không                          |                **$0.43** |                  **$0.43** |
| **Email khôi phục (AWS SES)**          | `ap-southeast-1` Essentials mặc định tài khoản mới: $0 cố định + **$0.16 / 1,000 email** × 300 = $0.048 (À la carte $0.10/1k)                                                                       | [Giá AWS SES](https://aws.amazon.com/ses/pricing/) (`2026-11-30`)                                                                                  | Không                          |                **$0.05** |                  **$0.05** |
| **Giám sát & Log**                     | Log cấu trúc JSON xoay vòng ≤30 ngày trên 60 GB SSD VPS + probe miễn phí ngoài                                                                                                                      | Thiết kế `security-operations.md`                                                                                                                  | Có (đĩa VPS)                   |                **$0.00** |                  **$0.00** |
| _Tổng AWS trước thuế_                  |                                                                                                                                                                                                     |                                                                                                                                                    |                                |               **$13.69** |                 **$28.69** |
| **Thuế VAT AWS (giả định 10%)**        | Khoản dự phòng thuế/phí xuyên biên giới (cần kiểm xác nhận billing AWS)                                                                                                                             | Độ nhạy tài chính                                                                                                                                  | Không                          |                **$1.37** |                  **$2.87** |
| **Domain phân bổ tháng**               | Cloudflare Registrar `.com` ~$11.17/năm ÷ 12 = $0.93/tháng                                                                                                                                          | [Cloudflare Registrar](https://pricing.registrar.cloudflare.com/) (`2026-11-30`)                                                                   | Không                          |                **$0.93** |                  **$0.93** |
| **TỔNG DỰ TOÁN 30 NGÀY**               | Công thức `20 − Tổng`                                                                                                                                                                               | `node docs/review/l0/T0-2/calculate-budget.mjs`                                                                                                    |                                |               **$15.99** |                 **$32.49** |
| **Dư / Vượt trần $20.00**              |                                                                                                                                                                                                     |                                                                                                                                                    |                                |            **Dư +$4.01** |           **Vượt -$12.49** |

**Kiểm tra biến thể & độ nhạy tải:**

- **Config B-min** (hạ VPS xuống Lightsail 1 GB IPv4 `$7.00` + Managed PG `$15.00`): tổng vẫn **$26.99/30 ngày** (**vượt trần -$6.99**), và 1 GB RAM thiếu an toàn cho Node/NestJS + build/restore.
- **Tải tăng 10×** (30 người × 1,000 req/ngày = **900,000 req/30 ngày**, 1 KMS decrypt mỗi req, 30 GB backup, 20,000 markers, 10% VAT): Config A lên **$19.24/30 ngày**, còn dư **+$0.76** dưới trần $20. Cùng tải với một lần xoay KMS tính phí đủ kỳ (`--billedKmsRotations 1`) lên **$20.34**, vượt $0.34.
- **EC2 `t4g.small` (2 GiB ARM, `ap-southeast-1`)** nếu dùng để có sẵn IMDSv2 IAM Role: chỉ tiền compute `$0.0212/giờ × 730 ≈ $15.48` chưa kể EBS + IPv4 (~$3.65/tháng) đã vượt $20.

### Tách riêng quỹ giờ vận hành (Mục tiêu 8–10 giờ / tuần)

| Hoạt động vận hành tuần                     | Config A (Co-located PG) | Config B (Managed PG) | Ghi chú                                                                         |
| ------------------------------------------- | -----------------------: | --------------------: | ------------------------------------------------------------------------------- |
| Trực & xử lý sự cố integration/client       |              4.0–5.0 giờ |           4.0–5.0 giờ | Tương đương nhau                                                                |
| Theo dõi backup, kiểm watermark S3, log lỗi |                  1.5 giờ |               1.0 giờ | Config A tự chạy timer `pg_dump` + upload S3                                    |
| Vá OS / PostgreSQL security updates & drain |              1.5–2.0 giờ |           0.5–1.0 giờ | Managed DB bớt công vá DB nhưng vượt ngân sách tiền                             |
| Phản hồi owner (recovery / review_required) |              1.0–1.5 giờ |           1.0–1.5 giờ | Theo quỹ Pilot                                                                  |
| **Tổng giờ/tuần**                           |         **8.0–10.0 giờ** |       **6.5–8.5 giờ** | Config A nằm trong giới hạn 8–10 giờ/tuần nếu tự động hóa backup/restore script |

---

## 4. Cấp Identity KMS cho VPS và điều kiện đo thực địa trên host mục tiêu

### 4.1. Vấn đề Identity KMS trên Lightsail (Phát hiện quan trọng cho G3)

- **Hiện trạng:** Amazon Lightsail chạy trên tài khoản/VPC cô lập của Lightsail và **không hỗ trợ gán trực tiếp EC2 IAM Instance Profile (IMDSv2)** để lấy credential ngắn hạn như EC2 thông thường.
- **Các đường giải quyết:**
  1. **Đề nghị ưu tiên (ngắn hạn, $0 phí AWS):** Dùng **AWS IAM Roles Anywhere** kết hợp **self-managed PKI Trust Anchor** (CA riêng giữ offline/an toàn, cấp X.509 cert cho VPS Lightsail, dùng `aws_signing_helper` lấy STS temporary credentials ngắn hạn, chỉ cấp quyền `kms:Encrypt`, `kms:Decrypt`, `kms:GenerateDataKey` cho 1 CMK có điều kiện `EncryptionContext` và `s3:PutObject`/`GetObject` theo prefix journal). **Tránh dùng AWS Private CA** vì AWS Private CA tốn $50–$400/tháng.
  2. **Phương án dự phòng nếu Ops chưa duyệt PKI tự quản:** Scoped IAM User access key lưu ở biến môi trường tách quyền (chỉ quyền tối thiểu KMS/S3, xoay định kỳ), nhưng **vi phạm ưu tiên danh tính ngắn hạn** trong `security-operations.md` nên chỉ dùng nếu Chủ dự án/Ops chấp nhận ngoại lệ tạm trong Pilot.
- **Ai cấp quyền & còn thiếu gì:** **Ops + Chủ dự án** (tài khoản AWS root/admin) tạo Trust Anchor, IAM Role, CMK key policy và S3 bucket policy (tách quyền ghi append-only của app khỏi quyền xóa/lifecycle của Ops). **Bằng chứng còn thiếu trước G3 mở hạ tầng:** thử nghiệm `aws_signing_helper` + STS KMS call thật từ 1 instance Lightsail lab (hoặc xác nhận lựa chọn identity).

### 4.2. Điều kiện phải đo thực địa trên host mục tiêu (trước T7-1 / mở Pilot)

1. **RAM đỉnh lúc backup:** Đo RSS của process NestJS/Node + PostgreSQL 17 + `pg_dump | gzip | openssl/age` dưới tải đồng thời SSE (mục tiêu tổng RAM sử dụng < 1.6 GB trên VPS 2 GB, có swap dự phòng hoặc `work_mem` giới hạn).
2. **Số connection DB và stream SSE đồng thời:** Giới hạn pool Prisma/PG (`connection_limit`) phù hợp 1 process, đo giới hạn file descriptor (`ulimit -n`) và số stream SSE mở cùng lúc của 30 user.
3. **Diễn tập RPO 24 giờ / RTO 8 giờ:** Kiểm thời gian tải snapshot S3, giải mã, chạy replay journal đến high-water head và mở `/health/ready` trên VPS sạch.

---

## 5. Điểm dừng bàn giao T0-2

```text
Task / FR / AC: T0-2 · FR-014, FR-015, liên quan FR-004–006, FR-010 (AC-014-03 mức dự toán)
Baseline Rouca, version fixture hoặc commit nguồn: HEAD 251acf60e24b13e635c2ff8c45fe03e25a4fff1b · tra giá công khai 2026-11-30 (ap-southeast-1)
Bước cuối đã kiểm chứng / trạng thái: Chạy npm.cmd run check, npm.cmd run db:smoke (exit 0) và calculate-budget.mjs cho tải baseline, tải 10x và tải 10x có một lần xoay KMS tính phí · VERIFIED ở mức dự toán và baseline công cụ DB local (chờ đo thực địa VPS + xác nhận billing/KMS ở G3).
Lệnh đã chạy / cwd / exit code:
  1) npm.cmd run check | cwd: D:\orca+9router\rouca | exit 0
  2) npm.cmd run db:smoke | cwd: D:\orca+9router\rouca | exit 0 (Migration smoke OK)
  3) node docs/review/l0/T0-2/calculate-budget.mjs | cwd: D:\orca+9router\rouca | exit 0
  4) node docs/review/l0/T0-2/calculate-budget.mjs --reqPerUserPerDay 1000 --journalMarkersPerMonth 20000 --backupAvgGb 30 | cwd: D:\orca+9router\rouca | exit 0
Ca dương, ca âm / kết quả kỳ vọng và thực tế / file bằng chứng:
  - Config A (Lightsail 2GB IPv4 + PG17 đồng vị trí + KMS + S3 + SES + VAT 10% + domain): $15.99/30 ngày (dư +$4.01) ở tải cơ sở; $19.24/30 ngày (dư +$0.76) ở tải 10x.
  - Config B (Lightsail 2GB + Managed PG 1GB): $32.49/30 ngày (vượt trần -$12.49); Config B-min (VPS 1GB + Managed PG): $26.99/30 ngày (vượt -$6.99) -> loại khỏi ngân sách $20.
  - File bằng chứng: docs/review/l0/T0-2/report.md, docs/review/l0/T0-2/calculate-budget.mjs.
Cổng / đề nghị / người quyết định / nguồn duyệt nếu có:
  - G3 (phần stack local & ngân sách): Duyệt stack TypeScript/NestJS/React-Vite/PostgreSQL 17 cho T1-1, chọn Config A cho Pilot, và chọn phương án identity KMS (IAM Roles Anywhere self-PKI vs ngoại lệ tạm).
  - Người quyết định: Chủ dự án (Ops trình dự toán). Nguồn duyệt: chưa có.
Sai lệch, rủi ro hoặc phần cần kiểm tay:
  - Tải 10x có xoay KMS: node docs/review/l0/T0-2/calculate-budget.mjs --reqPerUserPerDay 1000 --backupAvgGb 30 --journalMarkersPerMonth 20000 --billedKmsRotations 1 | cwd: D:\orca+9router\rouca | exit 0 | Config A $20.34, vượt trần $0.34.
  - Thuế VAT AWS (10% giả định) và tỷ giá/phí chuyển đổi ngoại tệ phụ thuộc tài khoản billing thực tế.
  - Lightsail không có IMDSv2 IAM Role; cần Ops xác nhận cơ chế cấp cert IAM Roles Anywhere hoặc đổi phương án identity.
  - Chưa đo RAM đỉnh lúc chạy pg_dump trên VPS 2 GB thật (chỉ mới chạy DB smoke local).
Bước đầu tiên cho phiên sau / đầu vào / kết quả cần nhìn thấy:
  - Nếu G3 duyệt nền local (TypeScript/NestJS/React-Vite/PostgreSQL 17): bắt đầu T1-1 khởi tạo scaffold và liveness/readiness.
  - Trước G3 mở hạ tầng Pilot: Ops kiểm tra hóa đơn thử / thuế AWS VN và thử nghiệm IAM Roles Anywhere -> KMS Decrypt trên 1 VPS lab.
```
