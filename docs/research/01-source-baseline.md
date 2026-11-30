# Baseline mã nguồn và môi trường local của Rouca

**Bước 2 · PARTIALLY VERIFIED.** Đã xác minh phiên bản nguồn và khởi tạo SQLite của 9router. Smoke test HTTP của gateway và chạy Orca vẫn chờ dependencies. 9router là đối tượng chạy chính, Orca là nguồn tham chiếu cho giai đoạn sau. [Đề cương khảo sát](00-research-brief.md)

## Phiên bản nguồn

| Checkout | Remote `origin` cho fetch và push | Branch | Commit | Phiên bản khai báo | Working tree |
|---|---|---|---|---|---|
| `9router/` | `https://github.com/decolua/9router.git` | `master` | `5ae63d22847e07042e235b40e1d926b65e509013` | App và CLI `0.5.123` | Sạch |
| `orca/` | `https://github.com/stablyai/orca.git` | `main` | `af4977136de15245e13794bc3afb85d854aeef5e` | Desktop `1.4.214`, mobile `0.0.1`, cloud `0.0.0` | Sạch |

Ghi nhận từ checkout local ngày 28/11/2026. Các URL chỉ giữ scheme, host và đường dẫn repo. Commit là mốc tái hiện mã nguồn. Phiên bản package và image có thể khác nếu cài từ registry hoặc dùng tag `latest`. [Manifest 9router](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/package.json) · [CLI](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/cli/package.json) · [Manifest Orca](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/package.json) · [Mobile](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/mobile/package.json) · [Cloud](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/cloud/package.json)

## Giấy phép và điểm cần xác minh

- **9router** khai báo MIT ở repo gốc. CLI cũng có MIT với dòng copyright riêng. Không thấy tệp `NOTICE` được Git theo dõi ở checkout này. Khi dùng mã nguồn hoặc phần đáng kể, văn bản MIT yêu cầu kèm thông báo bản quyền và giấy phép tương ứng. [LICENSE gốc](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/LICENSE) · [LICENSE CLI](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/cli/LICENSE)
- **Orca** khai báo MIT ở repo gốc. Tài liệu website đi kèm notice cho Geist theo SIL OFL 1.1. Các thành phần như ripgrep và crate đi kèm, theme/plugin, grammar và module native mobile có tệp giấy phép hoặc notice riêng. [LICENSE gốc](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/LICENSE) · [Thông báo bên thứ ba](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/docs/site/THIRD_PARTY_NOTICES.md) · [Notice ripgrep](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/resources/licenses/ripgrep/RUST-CRATE-NOTICES.txt) · [Theme Orca](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/resources/plugins/launch/stablyai.orca-vscode-default-themes/LICENSE) · [Expo audio](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/mobile/packages/expo-two-way-audio/LICENSE)
- **Cần đối chiếu trước khi tái sử dụng.** Chốt danh sách file, dependency và binary thực sự đưa vào Rouca, nhất là font, icon/logo, thương hiệu và sidecar như Headroom hoặc FFmpeg nếu đóng gói lại. Kiểm tra điều khoản từng upstream đối với OAuth, tài khoản cá nhân, free tier, định tuyến cho người dùng khác và gói quota thương mại. Các tệp LICENSE ở đây là căn cứ về mã nguồn tại hai commit. Quyền với dịch vụ upstream và thành phần bên thứ ba cần căn cứ riêng. [Dockerfile 9router](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/Dockerfile) · [Compose 9router](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/docker-compose.yml) · [Tài liệu cloud Orca](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/cloud/README.md)

## Điều kiện môi trường

| Phần | Runtime và công cụ khai báo | Storage, cache, queue và dịch vụ ngoài |
|---|---|---|
| **9router app và CLI** | Node `>=20.18.1`. `.nvmrc` và Docker dùng `22.23.4`. npm theo manifest, README và Docker, không có `packageManager` pin phiên bản. Repo không theo dõi lockfile của app, CLI hoặc tests. App khai báo Next `^16.4.6`, React `19.2.4`. Có script Bun tùy chọn. | SQLite local tại `$DATA_DIR/db/data.sqlite`, kèm backup và dữ liệu runtime trên filesystem. Driver có `bun:sqlite`, `better-sqlite3`, `node:sqlite` và `sql.js`. Có trạng thái/cache và tác vụ nền trong tiến trình. Đường chạy cơ bản không đòi Redis, broker queue hay object storage riêng. Provider, cloud sync, catalog `models.dev`, Headroom và SearXNG phụ thuộc tính năng bật. Cài/build cần registry và có thể cần tải font Inter qua `next/font/google`. |
| **Orca desktop** | Node major `24`, pnpm `12.18.0` có hash trong `packageManager`, Bun `1.4.4` theo tài liệu dev, Electron `45.4.1`. Windows cần Python 3 và Visual Studio Build Tools với workload C++ cho addon native. | Profile local và SQLite cho orchestration trong `orchestration.db`. Desktop dev không cần PostgreSQL, Redis hoặc broker riêng. Agent CLI, Git/SSH và cloud relay phụ thuộc tính năng dùng. |
| **Orca mobile** | Cùng pnpm `12.18.0`, tài liệu yêu cầu Node `24+`. Expo `~58.0.22`, React Native `0.88.1`. Vòng dev có Expo Metro, Android/iOS tùy công cụ hoặc thiết bị. | Ghép nối desktop hoặc dùng mock WebSocket local cho dữ liệu giả lập. Metro dùng `8081` và RPC/mocked WebSocket dùng `6768` theo README. |
| **Orca cloud** | Manifest Node `>=24 <27`, `.node-version` và Docker relay/push `24.22.2`, pnpm `12.18.0`. Desktop, mobile và cloud có ba `pnpm-lock.yaml` riêng, cùng `lockfileVersion: '9.0'`. | Relay và push dùng SQLite cho local/test và PostgreSQL cho cấu hình triển khai. Push giữ hàng đợi delivery trong kho dữ liệu, tích hợp APNs/FCM khi cấu hình. Relay có issuer/JWKS và các dịch vụ triển khai ngoài tùy role. Hạ tầng production và hosted connectors có phần nằm ngoài checkout public. |

Nguồn runtime và storage. [`.nvmrc` 9router](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/.nvmrc) · [Hướng dẫn cài 9router](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/gitbook/content/en/getting-started/installation.md) · [SQLite driver](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/driver.js) · [Orca Development](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/docs/development.md) · [Bun pin](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/config/.bun-version) · [Orca orchestration DB](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/src/main/runtime/orchestration/db/orchestration-db-file.ts) · [Orca Desktop lock](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/pnpm-lock.yaml) · [Mobile README](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/mobile/README.md) · [Mobile lock](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/mobile/pnpm-lock.yaml) · [Cloud README](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/cloud/README.md) · [Cloud lock](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/cloud/pnpm-lock.yaml) · [Relay Dockerfile](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/cloud/apps/relay/Dockerfile) · [Push Dockerfile](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/cloud/apps/push/Dockerfile)

### Biến môi trường

| Phạm vi | Biến và mục đích | Yêu cầu cho smoke local |
|---|---|---|
| 9router lưu trữ và bind | `DATA_DIR` chọn thư mục SQLite và runtime. `PORT`, `HOSTNAME` chọn cổng và bind theo chế độ chạy. `NODE_ENV` phân biệt dev/production. | Đặt `DATA_DIR` mới, ghi được, đường dẫn tuyệt đối hợp lệ trên Windows. Bind loopback và chọn cổng bằng tham số CLI trong hướng dẫn dưới. Dev script tự chọn chế độ. |
| 9router xác thực | `JWT_SECRET` ký phiên dashboard, `INITIAL_PASSWORD` dùng cho lần đăng nhập đầu khi chưa có mật khẩu đã lưu, `API_KEY_SECRET` ký key phát hành, `MACHINE_ID_SALT` tạo định danh ổn định, `AUTH_COOKIE_SECURE` bật cookie `Secure` khi dùng HTTPS. | Các biến có giá trị mặc định hoặc cơ chế fallback. Hướng dẫn dùng giá trị sinh riêng cho phiên thử. Cookie `Secure` để mặc định cho HTTP loopback. `REQUIRE_API_KEY` xuất hiện trong README và mẫu, nhưng chưa thấy đường đọc biến này trong runtime tại commit. App dùng `settings.requireApiKey`, mặc định bật. |
| 9router logging và tác vụ nền | `ENABLE_REQUEST_LOGS`, `OBSERVABILITY_ENABLED` cấu hình logging/quan sát theo fallback của app. `NEXT_TELEMETRY_DISABLED`, `MODEL_CATALOG_SYNC`, `DISABLE_BACKGROUND_TOKEN_REFRESH` điều khiển telemetry Next, đồng bộ catalog và lịch refresh token. | Tắt các hoạt động này cho smoke tối thiểu. |
| 9router tích hợp | `BASE_URL`, `CLOUD_URL` dùng cho cloud sync và callback. `NEXT_PUBLIC_BASE_URL`, `NEXT_PUBLIC_CLOUD_URL` là cấu hình public tương thích cũ. `HEADROOM_URL`, `SEARXNG_URL`, `HTTP_PROXY`, `HTTPS_PROXY`, `ALL_PROXY`, `NO_PROXY` dành cho các tích hợp và outbound tùy chọn. | Không cần cho smoke. Không kết nối provider, SSO hoặc dịch vụ ngoài. |
| Orca desktop và mobile | `ORCA_DEV_USER_DATA_PATH` chọn profile dev, `ORCA_BACKGROUND_LAUNCH=1` chạy ẩn, `ORCA_DEV_RENDERER_PORT` và `REMOTE_DEBUGGING_PORT` đặt cổng. `ORCA_DEV_SEED_PROFILE` hoặc `--seed-profile` yêu cầu sao chép profile. `ORCA_MOBILE_WS_URL` dùng cho script RPC. `MOCK_NATIVE_CHAT`, `MOCK_FORKED_CHATS`, `MOCK_CHAT_AGENT`, `MOCK_SERVER_KEY_FILE` điều khiển fixture mock. | Đặt profile mới và chạy ẩn khi smoke desktop. Seed, tài khoản Orca và pairing thật không cần. |
| Orca cloud | Relay yêu cầu `ORCA_RELAY_ASSIGNMENT_SIGNING_KEY` tối thiểu 32 byte ở cấu hình local mặc định. `ORCA_RELAY_DATA_DIR` chọn SQLite, `DATABASE_URL` chọn PostgreSQL, `ORCA_RELAY_TEST_POSTGRES_URL` bật test PostgreSQL riêng. `PORT`, `ORCA_RELAY_ROLE`, `ORCA_RELAY_PUBLIC_URL`, `ORCA_RELAY_CELL_URL`, `ORCA_RELAY_AUTH_ISSUER`, `ORCA_RELAY_AUTH_AUDIENCE`, `ORCA_RELAY_JWKS_URL` cấu hình mạng, role và auth. Push dùng `ORCA_PUSH_MODE`, `ORCA_PUSH_PUBLIC_URL`, `ORCA_PUSH_DATA_DIR`, `ORCA_PUSH_DATABASE_URL` và cấu hình APNs/FCM theo chế độ. | Test local ưu tiên SQLite. Với relay khởi động độc lập, sinh signing key cho lần chạy. APNs, FCM, IAM và database triển khai nằm ngoài smoke. |

Danh sách tập trung vào biến liên quan tái hiện local. Giá trị cấu hình cloud theo role nằm trong schema của từng app. [Mẫu env 9router](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/.env.example) · [Data dir](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/dataDir.js) · [Settings](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/settingsRepo.js) · [Catalog sync](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/modelCatalog/sync.js) · [Token refresh](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/sse/services/backgroundTokenRefresh.js) · [Orca Development](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/docs/development.md) · [Relay config](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/cloud/apps/relay/src/config.ts) · [Push config](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/cloud/apps/push/src/config.ts)

## Hướng dẫn chạy và tác động của lệnh

### 9router từ mã nguồn

Chạy trong checkout riêng ở commit đã ghi, với thư mục dữ liệu trống và cổng `20127` còn rảnh. Các lệnh PowerShell sau dùng cho phiên thử mới. `npm install` tải dependencies, có thể chạy lifecycle script của package và build addon native. Nó ghi `node_modules/` và có thể tạo `package-lock.json`. Lưu lockfile tạo ra hoặc cây phiên bản nếu cần lặp lại đúng bộ dependencies của lần thử. [Manifest](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/package.json) · [Hướng dẫn cài](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/gitbook/content/en/getting-started/installation.md)

```powershell
npm install --no-audit --no-fund
$env:DATA_DIR = (New-Item -ItemType Directory -Path (Join-Path ([IO.Path]::GetTempPath()) ('rouca-9router-' + [guid]::NewGuid().ToString('N')))).FullName
$env:JWT_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"
$env:API_KEY_SECRET = node -p "require('node:crypto').randomBytes(32).toString('hex')"
$env:INITIAL_PASSWORD = node -p "require('node:crypto').randomBytes(24).toString('hex')"
$env:NEXT_TELEMETRY_DISABLED = '1'
$env:MODEL_CATALOG_SYNC = 'off'
$env:DISABLE_BACKGROUND_TOKEN_REFRESH = '1'
$env:ENABLE_REQUEST_LOGS = 'false'
$env:OBSERVABILITY_ENABLED = 'false'
npm run dev -- --hostname 127.0.0.1
```

- **Build và start.** Cùng cấu hình trên, dùng `npm run build`, sau đó `npm run start -- --hostname 127.0.0.1`. Build tạo `.next/`, `postbuild` chép các asset cho standalone. `start` chạy wrapper `custom-server.js`. Dev và production đều có thể tạo file runtime khi khởi động hoặc chạm endpoint. [Scripts](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/package.json) · [Postbuild](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/scripts/copy-standalone-assets.mjs) · [Custom server](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/custom-server.js)
- **Migration và seed.** App không khai báo script migrate hoặc seed độc lập. Lần đầu truy cập DB, driver tạo DB, chạy migration và đồng bộ schema. Trỏ vào thư mục cũ có thể nhập legacy JSON, tạo backup khi đổi schema và dọn backup cũ. Dùng thư mục mới để tránh tác động tới hồ sơ đang sử dụng. [Driver](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/driver.js) · [Migration](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/migrate.js)
- **Test.** Cài dependencies cả root và `9router/tests`. Trong `9router/tests`, chạy `npm install --no-audit --no-fund` rồi `npm test -- unit/cached-token-usage.test.js` để bắt đầu bằng fixture token. `npm test` chạy tập suite mà Vitest tìm được, có cả nhóm provider smoke thật. [Manifest tests](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/package.json) · [Vitest config](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/vitest.config.js) · [Test fixture](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/tests/unit/cached-token-usage.test.js)
- **Docker.** Từ checkout, `docker build -t rouca-9router-baseline:5ae63d22 .` dùng registry npm và Alpine để build. Sau đó chạy image với publish `127.0.0.1:20128:20128`, dữ liệu container mới và biến thử nghiệm tương đương. Dockerfile cài FFmpeg, chép standalone và thư viện lazy runtime. Entrypoint đổi ownership của các thư mục data mount. Compose hiện dùng hai image `latest`, đọc `.env`, kéo Headroom và có volume đặt tên, nên baseline dùng image build từ checkout và data riêng. Lệnh cài CLI toàn cục và lệnh publish không cần cho tái hiện source. [Dockerfile](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/Dockerfile) · [Compose](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/docker-compose.yml) · [Hướng dẫn Docker](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/DOCKER.md)

### Smoke HTTP tối thiểu của 9router

Từ cửa sổ PowerShell thứ hai khi server đã sẵn sàng, gọi hai endpoint public trên loopback. Ca này dùng DB mới, không cần provider hoặc SDK bên ngoài. [Health route](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/health/route.js) · [Auth status](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/app/api/auth/status/route.js)

```powershell
$base = 'http://127.0.0.1:20127'
$health = Invoke-RestMethod "$base/api/health" -TimeoutSec 10
$auth = Invoke-RestMethod "$base/api/auth/status" -TimeoutSec 10
if ($health.ok -ne $true -or $auth.authenticated -ne $false) { throw 'Smoke failed' }
```

Kỳ vọng cả hai trả HTTP `200`, `health.ok=true`, `authenticated=false` và `db/data.sqlite` xuất hiện trong `DATA_DIR` đã chọn. Kiểm tra file vì auth status có thể trả cấu hình fallback nếu đọc DB gặp lỗi. Nếu chạy bằng Docker, dùng cổng host `20128`. Ca trên xác minh app lắng nghe và đọc được trạng thái local. Gọi model, streaming, key validation và usage cần ca riêng với upstream mô phỏng. Dừng server bằng `Ctrl+C`.

### Orca desktop, mobile và cloud

| Thư mục | Lệnh và tác động | Cách kiểm chứng khi có toolchain |
|---|---|---|
| `orca/` | `pnpm install --frozen-lockfile`, `pnpm -C mobile install --frozen-lockfile`, `pnpm dev`. Cài đặt chạy lifecycle, có thể thiết lập Git hooks và build addon native. Dev build workspace, tạo output và ghi profile. Đặt `ORCA_DEV_USER_DATA_PATH` vào thư mục trống và `ORCA_BACKGROUND_LAUNCH=1`. `pnpm test` build workspace/addon trước khi chạy Vitest. | Chờ dòng `ORCA_DEV_INSTANCE`, kiểm tra `out/dev-instance.json` và renderer loopback của chính instance. Dùng profile mới. `pnpm dev:seed-profile` và `pnpm dev:fresh` cần đọc tùy chọn seed trước khi dùng vì có thể lấy project, SSH target và phiên đăng nhập từ profile có sẵn. |
| `orca/mobile/` | `pnpm install --frozen-lockfile`, `pnpm start`, `pnpm test`. `postinstall` sinh asset WebView và locale. `pnpm mock-server` chạy WebSocket với fixture. Lệnh build native có thể cài app lên thiết bị. | Dùng Expo hoặc emulator kết nối mock server local, kiểm tra thấy workspace mẫu và trạng thái phiên. Không cần credential thật. |
| `orca/cloud/` | `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm test`, hoặc `pnpm dev` để chạy relay. Build có bước dọn/tạo `dist/` theo package. Test mặc định chạy SQLite. Chỉ đặt `ORCA_RELAY_TEST_POSTGRES_URL` khi dùng PostgreSQL thử nghiệm riêng. Có package áp schema PostgreSQL, chạy từ đường khởi tạo phù hợp với service. Không có seed chung ở root cloud. | Chạy test SQLite với cấu hình local. Trong môi trường cô lập, relay có thể dùng signing key sinh cho lần chạy và kiểm tra `/health`. Tách kiểm chứng này khỏi kết nối host, push và triển khai cloud. |

Orca tự lưu và nâng cấp dữ liệu profile trong runtime. Lần chạy thử dùng profile riêng thay vì seed từ hồ sơ đã đăng nhập. [Contributor setup](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/.github/CONTRIBUTING.md) · [Dev profile](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/docs/development.md) · [Quy tắc chạy ẩn](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/AGENTS.md) · [Mobile mock](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/mobile/README.md) · [Cloud scripts](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/cloud/package.json) · [PostgreSQL schema package](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/cloud/packages/postgres-schema/src/index.ts) · [Relay health](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/cloud/apps/relay/src/app.ts)

## Kết quả thực tế

| CWD | Lệnh hoặc phép kiểm tra | Exit | Bằng chứng |
|---|---|---:|---|
| `D:\orca+9router` | `node --version`, `npm.cmd --version`, `corepack.cmd --version`, `git --version` | `0` mỗi lệnh | Windows 26H2 build `26300`, `win32/x64`. Node `24.15.0`, npm `11.12.1`, Corepack `0.34.6`, Git `2.54.0.windows.1`. Docker, pnpm shim và Bun không có trong PATH. Python và trình biên dịch C++ cũng chưa thấy trong PATH. |
| `D:\orca+9router` | `curl.exe -q --noproxy '*' --silent --show-error --head --connect-timeout 4 --max-time 6 https://registry.npmjs.org/next` | `7` | Kết nối trực tiếp tới registry bị từ chối hoặc không thiết lập được. |
| `D:\orca+9router\9router` | `node -e` kiểm tra `require.resolve('next/dist/bin/next')`, `npm.cmd cache ls next` | `1`, `0` | `MODULE_NOT_FOUND`. Không có `node_modules` hoặc `.next` trong checkout. npm cache hiện tại không liệt kê bản ghi Next. |
| `D:\orca+9router\9router` | `node --input-type=module -` với đoạn kiểm tra SQLite qua stdin | `0` | Nạp `getAdapter()` thật với alias `@/` trỏ tới `src/`. Trong `DATA_DIR` tạm, driver `node:sqlite` áp migration `1`, kiểm tra các bảng `settings`, `apiKeys`, `providerConnections`, `usageHistory`, ghi một giá trị giả lập và đọc lại sau khi đóng/mở DB. Đã xóa thư mục tạm. |
| `D:\orca+9router\orca` | `corepack.cmd pnpm --version` với `COREPACK_ENABLE_NETWORK=0` | `1` | Lần đầu `EPERM` tại cache mặc định. Lần thử với cache tạm ghi được báo cần tải `pnpm-12.18.0.tgz`. Không có dependencies Orca desktop, mobile hay cloud. |
| `D:\orca+9router\9router` và `D:\orca+9router\orca` | `git branch --show-current`, `git log -1`, `git remote get-url`, `git status --porcelain=v1`, `git diff --check HEAD` | `0` mỗi lệnh | Branch, commit và remote như bảng baseline, working tree sạch. Cấu hình `safe.directory` dùng theo từng lệnh để Git đọc checkout thuộc tài khoản khác. |

Chưa chạy HTTP smoke 9router, suite Vitest, Electron/Expo hoặc cloud/Docker. Kết quả SQLite chỉ chứng minh thành phần lưu trữ với Node trên máy hiện tại. Các lần kiểm tra dùng dữ liệu giả lập hoặc metadata công khai và không dùng secret hay dữ liệu production.

### Tái hiện phép kiểm tra SQLite ngoại tuyến

Chạy từ `9router/` bằng Node `24.15.0`. Đoạn kiểm tra dùng SQLite tích hợp, ánh xạ alias như cấu hình dev và chỉ ghi trong thư mục tạm được tạo cho lần chạy.

```powershell
@'
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const parent = fs.realpathSync(os.tmpdir());
const scratch = fs.mkdtempSync(path.join(parent, 'rouca-source-baseline-'));
process.env.DATA_DIR = scratch;
registerHooks({ resolve(specifier, context, next) {
  const target = specifier.startsWith('@/')
    ? pathToFileURL(path.resolve('src', specifier.slice(2))).href : specifier;
  return next(target, context);
} });
let db;
try {
  const { getAdapter } = await import('./src/lib/db/driver.js');
  const { DATA_FILE } = await import('./src/lib/db/paths.js');
  const { createNodeSqliteAdapter } = await import('./src/lib/db/adapters/nodeSqliteAdapter.js');
  assert.equal(DATA_FILE, path.join(scratch, 'db', 'data.sqlite'));
  db = await getAdapter();
  assert.equal(db.driver, 'node:sqlite');
  const tables = ['settings', 'apiKeys', 'providerConnections', 'usageHistory'];
  for (const table of tables) assert(db.get('SELECT name FROM sqlite_master WHERE name = ?', [table]));
  assert.equal(db.get('SELECT value FROM _meta WHERE key = ?', ['schemaVersion']).value, '1');
  db.run('INSERT INTO _meta(key, value) VALUES(?, ?)', ['rouca_smoke', 'synthetic']);
  db.close();
  db = await createNodeSqliteAdapter(DATA_FILE);
  assert.equal(db.get('SELECT value FROM _meta WHERE key = ?', ['rouca_smoke']).value, 'synthetic');
  console.log('PASS node:sqlite, migration 1, 4 tables, persistent reopen');
} finally {
  db?.close();
  assert.equal(path.dirname(fs.realpathSync(scratch)), parent);
  assert(path.basename(scratch).startsWith('rouca-source-baseline-'));
  fs.rmSync(scratch, { recursive: true });
}
'@ | node --input-type=module -
```

## Khác biệt giữa tài liệu và môi trường

- GitBook 9router ghi Node `20.0.0+`. Manifest yêu cầu `>=20.18.1`, còn `.nvmrc` và Docker pin `22.23.4`. Máy có `24.15.0`, đủ ngưỡng manifest nhưng driver chọn `node:sqlite` và bỏ qua `better-sqlite3` từ Node 24. SQLite đã được kiểm tra trên nhánh driver của máy hiện tại. [Hướng dẫn cài](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/gitbook/content/en/getting-started/installation.md) · [Manifest](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/package.json) · [Driver](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/driver.js)
- README và CLI thường dùng `20128`. Scripts chạy source pin `20127`. `DATA_DIR` mặc định trên Windows là `%APPDATA%\9router` hoặc đường dẫn Roaming tương ứng. README mô tả mặc định Unix `~/.9router`. Docker checkout tạo symlink `/root/.9router` tới `/app/data-home`, còn DB chính nằm ở `/app/data`. `REQUIRE_API_KEY` trong mẫu cần đối chiếu với setting runtime trước khi dùng làm bằng chứng cấu hình. [README 9router](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/README.md) · [CLI](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/cli/cli.js) · [Data dir](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/dataDir.js) · [Dockerfile](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/Dockerfile) · [Settings](https://github.com/decolua/9router/blob/5ae63d22847e07042e235b40e1d926b65e509013/src/lib/db/repos/settingsRepo.js)
- Orca desktop chấp nhận Node major `24` hiện có. Cloud pin `24.22.2`. pnpm và Bun theo hướng dẫn chưa có trên PATH. Các script desktop/mobile/cloud có bước build hoặc toolchain khác nhau, nên một lần khởi động desktop không xác minh được các phần còn lại. [Orca Development](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/docs/development.md) · [Cloud Node pin](https://github.com/stablyai/orca/blob/af4977136de15245e13794bc3afb85d854aeef5e/cloud/.node-version)

## Các trở ngại còn lại

1. Cần môi trường có registry hoặc cache dependencies đã chuẩn bị và quyền ghi cache để chạy smoke HTTP 9router. Do checkout thiếu lockfile, cùng commit vẫn có thể giải ra cây npm khác nhau. Khi build, kiểm tra cả yêu cầu tải font và binary theo nền tảng.
2. Để xác minh Orca, cần pnpm `12.18.0`, Bun `1.4.4` và addon toolchain cho Windows. Docker cho đường build/test theo container và công cụ thiết bị cho mobile được kiểm tra riêng khi đưa vào phạm vi chạy.
3. Còn phải xác nhận thông báo giấy phép của các thành phần thực sự được chọn và điều kiện API/OAuth/free/managed của upstream trước khi chốt phương án tái sử dụng cho Rouca.
