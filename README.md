# Rouca

Rouca là gateway BYOK cho các công cụ AI. Workspace hiện có đặc tả Pilot và bộ công cụ phát triển local trước L0.

## Bắt đầu

Từ thư mục gốc, dùng Node.js 24, npm 11 và Docker Compose với Linux engine. Trên Windows PowerShell, dùng `npm.cmd` nếu chính sách thực thi chặn `npm.ps1`.

```powershell
npm ci
npm run check
npm run db:smoke
```

`check` xác thực format và Prisma schema. `db:smoke` dựng PostgreSQL riêng, áp migration thử hai lần, kiểm tra dữ liệu và dọn môi trường thử.

- [Môi trường, Docker và quy trình Prisma](docs/development.md)
- [Đặc tả, quyết định và phạm vi Pilot](docs/README.md)
- [Backlog L0–L7](docs/delivery/task-backlog.md#l0--gỡ-bất-định-trước-khi-xây)
- [Quy tắc AI coding](AGENTS.md)
