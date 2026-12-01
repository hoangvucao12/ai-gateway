# Thiết lập phát triển Rouca trước L0

`PRE-L0-SETUP` chuẩn bị môi trường tái lập để phân tích fixture và thử công cụ. Stack local là cấu hình thử cho T0-2. Backlog giao scaffold sản phẩm, readiness ứng dụng và migration dữ liệu nghiệp vụ cho T1-1 sau khi duyệt phần local của G3. [Kế hoạch và cổng G](delivery/implementation-plan.md) · [Backlog](delivery/task-backlog.md)

## Công cụ và bố cục

| Thành phần     | Cấu hình local                                                                                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js và npm | Baseline Node `24.15.0`, npm `11.12.1`. Dùng `.nvmrc` với trình quản lý phiên bản hỗ trợ trên máy của bạn. Manifest yêu cầu Node 24 và npm 11 từ các bản này trở lên.                             |
| Git            | Workspace mới dùng nhánh `main`. Kiểm `git status --short` trước khi sửa.                                                                                                                         |
| Docker Compose | Dùng Docker Desktop với WSL 2 và Linux containers trên Windows, hoặc Docker Engine/Compose tương đương.                                                                                           |
| PostgreSQL     | Image `17-bookworm` pin OCI digest trong [`compose.yaml`](../compose.yaml). DB dev ở `127.0.0.1:55432`. Named volume giữ dữ liệu qua `down` và restart. Healthcheck kiểm cổng DB trong container. |
| Prisma         | Prisma CLI `7.10.1`. [`prisma.config.ts`](../prisma.config.ts) đọc biến `DATABASE_URL` và [`prisma/schema.prisma`](../prisma/schema.prisma) khai báo datasource.                                  |
| Chất lượng     | `npm ci` dùng `package-lock.json`. `npm run check` chạy Prettier trên file setup và Prisma validate. `npm run db:smoke` kiểm migration trên PostgreSQL thật.                                      |
| AI coding      | [`AGENTS.md`](../AGENTS.md) là quy tắc workspace. Skill [`$rouca-delivery`](../.agents/skills/rouca-delivery/SKILL.md) nằm trong `.agents/skills/` và đi cùng repo.                               |

[Node.js LTS](https://nodejs.org/en/about/previous-releases) · [Docker Desktop trên Windows](https://docs.docker.com/desktop/setup/install/windows-install/) · [Prisma ORM 7](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production) · [Skills của Codex](https://learn.chatgpt.com/docs/build-skills)

`package.json` pin `effect@3.22.1` trong dependency của `@prisma/config` để áp bản vá đã công bố. Xem lại override khi nâng Prisma và chạy lại `npm audit` cùng migration smoke. [Advisory Effect](https://github.com/advisories/GHSA-7589-6fvf-x4pw)

## Khởi động và dừng

Mọi lệnh dưới đây chạy tại thư mục gốc. Trên Windows có thể dùng `npm.cmd` thay `npm`. Trên macOS/Linux dùng `cp -n .env.example .env` để tạo cấu hình local.

```powershell
node --version
npm --version
git --version
docker context show
docker info --format '{{.OSType}}'
docker compose version

npm ci
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
docker compose config --quiet
docker compose up -d --wait db
docker compose ps db
npm run check
npm run db:ping
```

Kỳ vọng Docker báo `linux`, `db` báo `healthy` và Prisma chạy được `SELECT 1` trên `rouca_dev`. Sau khi triển khai L1, chạy `npm.cmd run db:deploy` rồi `npm.cmd run journal:init` một lần cho kho local mới, sau đó `npm.cmd run dev` để khởi động một tiến trình NestJS + React/Vite cùng origin trên HTTPS loopback (`https://127.0.0.1:3000`, cert tự ký trong bộ nhớ cho lab khi `ROUCA_HTTPS=true`, kèm worker nền cùng process). Khi chạy lại hoặc restore, giữ kho journal đã công bố. Kho bị thiếu, head bị lỗi hoặc lùi dưới checkpoint làm readiness từ chối. Dùng `Ctrl+C` để dừng app và `docker compose down` để dừng container mà vẫn giữ volume dev. Trên máy Windows đã cài Docker Desktop, dùng `docker desktop start` nếu Docker engine đang tắt.

`.env.example` dùng giá trị công khai cho DB local, chỉ publish trên loopback. Giữ mọi credential thật ngoài repo. `ROUCA_DB_PORT` là cổng host. Khi cổng mặc định đã bận, sửa cả `ROUCA_DB_PORT` và cổng trong `DATABASE_URL` của môi trường local. Biến đã export trong shell được ưu tiên, vì vậy kiểm đúng môi trường bằng tên biến trước khi chạy lệnh kết nối DB.

| Dấu hiệu                              | Kiểm tra và xử lý                                                                                                    |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Docker thiếu Linux engine             | Khởi động Docker Desktop hoặc Engine, kiểm context và chạy lại `docker info --format '{{.OSType}}'`.                 |
| DB không `healthy`                    | Xem `docker compose ps db` và `docker compose logs --tail 60 db`. Kiểm cổng host và quyền truy cập volume.           |
| Prisma không kết nối                  | Kiểm `docker compose port db 5432`, DB health và nguồn cấu hình `DATABASE_URL`. Giữ URL ngoài log và báo cáo.        |
| Prisma không tạo được shadow database | Với migration dev, dùng PostgreSQL local có quyền tạo DB hoặc cung cấp shadow DB dành riêng qua cấu hình được duyệt. |
| `npm ci` báo sai engine               | Chọn Node 24/npm 11 theo manifest. Dùng lockfile hiện tại để cài lại.                                                |

## Quy trình Prisma

### Kiểm migration trước L0

```powershell
npm run db:smoke
```

Lệnh chạy với Docker context cục bộ, tạo Compose project/volume riêng, dùng cổng được cấp tự động và áp [migration fixture](../tests/fixtures/prisma/migrations/20261130000000_migration_probe/migration.sql) vào DB trống. Nó chèn một dòng, áp lại, kiểm status, đối chiếu dòng cùng lịch sử và xóa tài nguyên thuộc project thử. Kỳ vọng `Migration smoke OK`. Fixture không dùng `DATABASE_URL` của workspace và nằm ngoài đường `prisma/migrations/`.

### Tạo và triển khai migration nghiệp vụ sau G3

Sau khi task phê duyệt model, cập nhật `prisma/schema.prisma` và dùng DB dev cô lập. Chạy hai lệnh dưới đây từ thư mục gốc.

```powershell
npm run db:validate
npm run db:migrate -- --name ten_thay_doi --create-only
```

Đọc SQL được tạo trong `prisma/migrations/`, kiểm FK/index/unique theo thiết kế và soát lock, đổi kiểu, dữ liệu cũ, backfill, thời gian chạy. Sau khi review, chạy các lệnh sau trên DB dev cô lập:

```powershell
npm run db:migrate
npm run db:status
```

Kiểm `npm run db:deploy` thêm trên DB trống và trên bản fixture từ schema cũ khi có đường nâng cấp. `db:deploy` áp migration đã có. Khi thêm Prisma Client ở T1-1, cấu hình generator, dependency client/driver theo phiên bản được duyệt và chạy `prisma generate` riêng. Seed dùng fixture tổng hợp riêng theo task khi cần.

Mỗi đổi schema tạo migration mới. Với thay đổi nhiều bước, ghi trình tự mở rộng schema, backfill có thể chạy lại, chuyển caller rồi thu hẹp schema sau khi kiểm dữ liệu. Trước khi áp lên môi trường thật, cần duyệt DB đích, snapshot có thể restore, kế hoạch forward-fix và loại thay đổi phải phục hồi dữ liệu. Migration đã áp được sửa bằng migration mới hoặc runbook xử lý lỗi đã duyệt. `migrate reset`, `db push` và `migrate resolve` không thuộc đường deploy chuẩn. [Tạo migration](https://www.prisma.io/docs/cli/v7/migrate/dev) · [Quy trình phát triển và triển khai](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/development-and-production)

## Dùng AI coding cho L0

Mở Codex ở root và gọi `$rouca-delivery` khi nhận task. Skill dẫn tới task, cổng quyết định, fixture và evidence tương ứng. Bắt đầu bằng [T0-1](delivery/task-backlog.md#l0--gỡ-bất-định-trước-khi-xây), dùng fixture R03 đã lọc và ghi bằng chứng cho đủ 13 request. Các task L0 và cấu hình Pilot được nghiệm thu theo [kế hoạch kiểm chứng](delivery/validation-plan.md).

Các skill dưới đây bổ trợ khi có trên máy. Dùng `AGENTS.md` và các lệnh repo để tái lập quy trình trên máy khác.

| Khi làm việc                                    | Skill                                        |
| ----------------------------------------------- | -------------------------------------------- |
| Schema và backfill có đường nâng cấp            | `caveman:migration`                          |
| Lỗi chưa rõ nguyên nhân hoặc hồi quy            | `superpowers:systematic-debugging`           |
| Kiểm hợp đồng browser từ khi có web             | `playwright-cli`                             |
| Kiểm lệnh, exit code và evidence trước bàn giao | `superpowers:verification-before-completion` |

## Điều kiện nghiệm thu setup

| Điều kiện                | Lệnh hoặc kiểm tra                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------------------------- |
| Deps tái lập từ lockfile | `npm ci` thành công tại root.                                                                           |
| Cấu hình hợp lệ          | `npm run check` và `docker compose config --quiet` thành công.                                          |
| DB dev dùng được         | `docker compose up -d --wait db` báo healthy, `npm run db:ping` chạy được qua Prisma.                   |
| Migration có thể replay  | `npm run db:smoke` thành công, fixture được áp đúng một lần và tài nguyên thử được dọn.                 |
| Bàn giao cho agent       | `README.md`, `AGENTS.md` và skill trỏ tới tài liệu Rouca hiện có, có hướng dẫn cổng G, test và báo cáo. |
