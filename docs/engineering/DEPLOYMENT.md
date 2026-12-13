# Triển khai độc lập qua Caddy cùng origin

Kế thừa [DEPLOYMENT của MobileWeb tại d88e96b6][source-deployment], biên soạn lại cho Ionic ngày **2026-12-14**. IMW-01B đã kiểm chứng Caddy dev HTTP/HTTPS loopback. IMW-01D đã kiểm chứng artifact tĩnh, activate, rollback và mở lại trên HTTP loopback. [IMW-01B receipt](../acceptance/IMW-01B.md) · [IMW-01D receipt](../acceptance/IMW-01D.md).

## 1. Topology và đường dẫn

Một origin là cùng scheme + hostname + port. SPA dùng relative URL bắt đầu `/Services/` và `/Account/`; không gọi cổng MyWHMS trực tiếp từ browser. Mặc định mới **`/im/`** tránh trùng MobileWeb **`/m/`**. Backend MVC và client cũ giữ nhánh hiện hữu.

| Request | Dev | Static trial/release | Quy tắc |
|---|---|---|---|
| `/im` | Vite hoặc Caddy redirect | Caddy redirect `/im/` | Giữ query; GET/HEAD |
| `/im/assets/*` | Vite | Asset store Ionic | Đúng MIME; file thiếu 404, không HTML |
| `/im/` và mobile deep link | Vite | `index.html` Ionic | Chỉ GET/HEAD nhận HTML được SPA fallback |
| `/Services/*`, `/Account/*` | Backend | Backend | Giữ path, method/body/status/cookie/session headers |
| `/m/*` nếu cùng host đã có MobileWeb | Nhánh đã cấu hình | Nhánh đã cấu hình | Không bị matcher Ionic chiếm |
| MVC/esm/DynamicData/uploads còn lại | Backend | Backend | Không rewrite thành SPA |

Vite `base: '/im/'`, IonReactRouter `basename='/im'`; definitions dùng `/sales/orders/...` không thêm `/im` lần nữa. `handle_path` của Caddy bỏ prefix: chỉ dùng ở nhánh file static cần ánh xạ `/im/assets` thành `/assets`, **không** dùng khi proxy Vite/API cần giữ nguyên path. [Caddy handle_path][handle-path] · [Vite base][vite-base] · [Ionic router][ionic-navigation].

Static shell có thể tải trước login, nhưng dữ liệu chỉ hiện sau bootstrap/account binding. Artifact không chứa cookie, secret hoặc dữ liệu doanh nghiệp. Chọn Ionic không tự bật service worker/PWA.

## 2. Caddy dev từ IMW-01B

Mặc định Vite Ionic `127.0.0.1:5174`, `strictPort=true`. Backend lấy cổng thực tế từ workspace, ví dụ 5000. Caddy dev standalone mặc định `http://127.0.0.1:8081`. [Caddyfile.dev](../../Caddyfile.dev) là cấu hình đã kiểm chứng.

```caddyfile
{
    admin off
    persist_config off
    auto_https disable_redirects
    local_certs
    skip_install_trust
}

{$IMW_DEV_ORIGIN:http://127.0.0.1:8081} {
    bind 127.0.0.1

    @ionic path /im /im/*
    handle @ionic {
        reverse_proxy 127.0.0.1:{$IMW_DEV_VITE_PORT:5174}
    }

    handle {
        reverse_proxy 127.0.0.1:{$IMW_DEV_BACKEND_PORT:5000}
    }
}
```

Bản standalone chuyển `/m/` về backend như các URL ngoài Ionic. Khi ghép hai SPA trên cùng host, giữ rule `/m`/`/m/*` của MobileWeb, validate và chạy regression hai base path. Chọn cổng loopback riêng cho mỗi profile đang hoạt động và ghi origin trong receipt.

Để chạy dev bằng Node đã pin và Caddy từ một terminal riêng:

```powershell
# Frontend terminal uses Node 26.15.0 / npm 11.21.3.
npm run dev
# Separate Caddy terminal; replace backend port with observed runtime port.
$env:IMW_DEV_BACKEND_PORT = '5000'
caddy validate --config Caddyfile.dev --adapter caddyfile
caddy run --config Caddyfile.dev --adapter caddyfile
```

Mở `http://127.0.0.1:8081/im/` để kiểm tra cùng origin. Caddy proxy WebSocket HMR tới Vite và `strictPort` giữ cổng dev đã chọn. Kiểm tra login assets, redirects, deep links, errors và HMR trên public origin. [Vite server][vite-server] · [Caddy reverse_proxy][reverse-proxy].

## 3. Backend và LaptopWinX64

Backend target là **03f70f882282daaafd5065207a0a6017d27d3df5**, mobile-v1. [Backend baseline](BACKEND_BASELINE.md) là nguồn duy nhất cho toàn bộ lệnh preparation/update, SDK/runtime và Node 24 riêng. Laptop publication mới ưu tiên **`-BuildProfile LaptopWinX64`**, Release, `win-x64`, `SelfContained=false`; CI backend giữ Default.

`Start-Dev.ps1 -Workspace ... -NoBrowser` chạy published release đã chọn. Khi client test backend mới, đọc RuntimeCommit/provenance, không suy runtime từ git HEAD của thư mục source. Không thêm BuildProfile vào Start-Dev hoặc dùng `.pubxml` chưa tồn tại.

Frontend source changes không đòi backend publish lại. Artifact Default hiện có chỉ được reuse với scope/evidence hợp lệ và ghi đúng profile; không đổi nhãn thành LaptopWinX64. Profile laptop cũng không tự qualification Linux hoặc VPS.

## 4. HTTPS, cookie và login

Đường login mặc định `/Account/Login?returnUrl=%2Fim%2F`; return URL phải là path nội bộ đã kiểm tra. Đăng nhập xong cần bootstrap version/account rồi mới render nghiệp vụ. Native MVC login assets và dynamic routes phải tiếp tục đi về backend.

Backend baseline dùng `.AspNetAuth`, CSRF cookie `CSRF-TOKEN`, POST header `X-CSRF-TOKEN`; token issuance phụ thuộc host nhìn nhận `Request.IsHttps`. TLS termination ở Caddy phải chuyển đúng scheme và backend chỉ tin hop proxy cấu hình. Bootstrap và session errors `no-store`; không cache API có cookie. [Startup][backend-startup] · [Session context][backend-session].

**Không có một lệnh env đơn giản đã qualification cho trial HTTPS.** `Get-TrialEnvironment` xóa `UseForwardedHeaders` và `ASPNETCORE_*` kế thừa trước khi start backend. Vì thế set biến rồi gọi Start-Dev không chứng minh forwarded HTTPS. Ở IMW-01B phải tạo launch/config được kiểm soát theo harness nguồn hoặc direct host được review, dùng publication bất biến, ghi config/arguments/provenance và kiểm chứng thực tế. Không chỉnh trực tiếp release có manifest. [DevRuntime][backend-runtime] · [Source live harness](https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/tests/integration/mw-01b/README.md).

Profile đã chạy ở IMW-01B dùng [Start-ImwProxyBackend.ps1](../../scripts/Start-ImwProxyBackend.ps1) với workspace LocalDB tổng hợp có tiền tố `IMW_`. Launcher đối chiếu publication và bật forwarded headers cho host trực tiếp. Cấu hình Caddy thử dùng XDG data/config riêng và tắt tự lưu. [Lệnh và ca kiểm chứng](../../tests/integration/imw-01b/README.md).

| Profile | Có thể chứng minh sau khi chạy | Chưa tự chứng minh |
|---|---|---|
| HTTP loopback 8081 | Login/API/session/form, cùng origin | Secure cookie, HTTPS, CA thiết bị |
| HTTPS loopback 8444 | TLS qua Caddy, forwarded scheme, cookie Secure, trust browser được cấu hình | Điện thoại/LAN hoặc public host |
| LAN HTTPS | Truy cập từ thiết bị và trust CA thực tế | Production role/data/host nếu chưa cùng môi trường |

Caddy `skip_install_trust` tránh tự cài CA. CA trust là bước được quản lý ở máy/browser/device thử; không gọi `ignoreHTTPSErrors` là bằng chứng tin cậy certificate. Giữ một hostname trong mỗi profile; không trộn localhost/127.0.0.1/LAN giữa login và API. Điện thoại coi localhost là chính nó; profile device phải dùng tên/IP laptop truy cập được, bind/firewall/TLS theo phạm vi đã giao.

## 5. Artifact và manifest ở IMW-01D

Build live có output `dist`, demo `dist-demo`. Artifact live tên `mywhms-ionic-mobile-<clientSha>`. Không activate demo vào profile live. Manifest frontend là hợp đồng mới dự kiến `schemaVersion: 1`, tách với schema provenance backend; ít nhất chứa:

| Trường | Nội dung |
|---|---|
| clientCommit, dirty, buildId | Full SHA, clean checkout cho release, ID build duy nhất |
| mode, basePath, apiContractVersion | live, `/im/`, mobile-v1 |
| nodeVersion, npmVersion, lockSha256 | Toolchain thực tế và lock hash |
| backendTargetCommit | Full source SHA nhắm tới; runtime receipt xác nhận cặp thật |
| files | Relative path, SHA-256 và size của từng file frontend cần phục vụ |

Một manifest tin cậy phải đến từ quy trình build được kiểm chứng; hash riêng lẻ không chứng minh tác giả hoặc quyền phát hành. Không có secret/connection string trong manifest hoặc `VITE_*`.

**Ionic asset gate:** nguồn MobileWeb có whitelist JS/CSS với pattern hash riêng. Không chép nguyên whitelist đó rồi bỏ SVG/Ionicons/font/image mà bundle Ionic thực sự cần. Build inventory phải liệt kê các loại asset hợp lệ của graph đã pin, verify bytes/MIME/path và từ chối file ngoài allowlist; public file/sourcemap chỉ thêm có chủ đích. Ưu tiên import icon data để bundler xử lý, không dựa vào URL icon runtime chưa có trong artifact. Mỗi file thiếu phải404, kể cả SVG/font/chunk; không fallback HTML hoặc trả immutable cho error. [Source Caddy trial][source-static].

## 6. Stage, activate, rollback

Layout dự kiến nằm ngoài checkout, cùng ổ đĩa cục bộ cho các thao tác activate đã qualification:

| Vị trí | Vai trò |
|---|---|
| `releases/<buildId>/` | Artifact/manifest đã validate, bất biến |
| `shared/assets/` | Tập assets của các release được giữ cho tab cũ |
| `current/index.html` | Entry HTML đang phục vụ |
| Receipt vận hành | Client/backend SHA, hash, process, origin, thời điểm và người chạy |

Launcher cần làm theo thứ tự:

1. Validate mode/base/schema, clean source và hash inventory frontend; validate publication/provenance backend theo [baseline](BACKEND_BASELINE.md), target revision/contract/profile.
2. Stage vào release mới; collision cùng asset path khác bytes phải dừng. Không sửa release cũ.
3. Thêm assets trước, chỉ đổi HTML sau khi tất cả file sẵn sàng. Chọn phương thức thay file atomic trong giới hạn filesystem được qualification; Windows file lock phải fail/retry có chủ ý, không bỏ qua lỗi.
4. Serve/activate ghi buildId/checksums và receipt, giữ process Caddy; verify endpoint/health qua public origin.
5. Rollback bằng activate release trước đã giữ, sau khi kiểm tra backend hiện tại còn tương thích. Không rollback DB để quay UI.

Từ checkout sạch, chạy `npm run build:trial -- <thư-mục-output-mới> <client-sha>`. Lệnh này tạo manifest đầy đủ cho trial. `npm run build` vẫn giữ build live thông thường dùng trong frontend CI. Chạy activate và serve với cùng publication MyWHMS:

```powershell
$ionicTrial = 'C:/MyWHMS/IonicMobileTrial'
$backendPublish = 'C:/path/to/runtime/release/published'
$backendManifest = 'C:/path/to/runtime/release/publish-provenance.json'
$backendPort = 5000
$caddy = 'C:/Tools/caddy/caddy.exe'
npm run trial -- activate .local/imw-01d-a $ionicTrial $backendPublish $backendManifest
npm run trial -- serve $caddy $ionicTrial http://127.0.0.1:8091 $backendPort $backendPublish $backendManifest
# Rollback only to a retained compatible release:
npm run trial -- activate "$ionicTrial/releases/<previousBuildId>" $ionicTrial $backendPublish $backendManifest
```

Caddyfile static cần nhánh riêng assets, HTML navigation và backend. `Cache-Control: no-store` cho HTML; assets hợp lệ có hash dùng immutable. Cho GET/HEAD navigation Accept HTML fallback, chặn path file/API ngoài nhánh. Manifest public nếu cần build-check phải được serve rõ no-store, không trông chờ SPA rewrite trả JSON. Tên file manifest và cache behavior phải cùng schema/tests.

Giữ release và shared assets phục vụ tab cũ suốt trial. Sau này mới thiết kế retention/cleanup theo usage; không xóa assets của tab cũ ngay sau deploy. UI báo có bản mới khi foreground/poll theo chính sách, cho người dùng hoàn tất lưu rồi chủ động reload. Missing chunk hiển thị lỗi/recovery, giữ draft store; không reload trang tự động.

## 7. Đối chiếu tiến trình và stop/reopen

File provenance xác nhận publication trên đĩa; cần liên kết nó với process thực sự giữ cổng MyWHMS. Với trial manager, Get-DevStatus READY cho Release, RuntimeCommit, URL và PID; dùng `Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort <port> -State Listen` đối chiếu OwningProcess. Với host trực tiếp, đối chiếu DLL path/arguments và hash tại publication. Chỉ ghi thông tin cần thiết; không đổ command line có secret vào receipt.

Ca trial: lưu Draft, ghi ID/revision/payload tổng hợp, dừng Caddy và host theo cơ chế của từng process, mở lại cùng workspace/database/releases, login và Retrieve đúng đơn. PID mới là bình thường; database mới/reseed không chứng minh reopen. Ghi lại publication/current buildId và context sau restart. Nháp chưa lưu có giới hạn riêng ở [Session and drafts](SESSION_AND_DRAFTS.md).

## 8. Routing và release matrix bắt buộc

| Nhóm | Ca cần chạy |
|---|---|
| Base/redirect | `/im`, query string, slash, deep link ID lớn, reload và not-found |
| Assets | JS/CSS/Ionic icons/font thực tế, asset thiếu, MIME và cache; không HTML giả |
| Backend | Login assets, bootstrap, List/Retrieve, 401/403 hoặc JSON denial/409, backend unavailable |
| Cùng tồn tại | `/m/` nếu đã cấu hình vẫn đúng, MVC root không bị thay |
| Dev | WebSocket HMR cùng origin, strictPort và stop/start |
| HTTPS | Cookie Path/Domain/SameSite/Secure, forwarded scheme/trust, CSRF, return URL không lặp redirect |
| Release | Lazy chunk của tab cũ sau activate, collision, corrupt inventory, rollback, build-change notice |
| Dữ liệu | Dirty draft giữ trong tab, unknown-outcome lock không reset, stop/reopen bản đã lưu |

Chỉ đánh PASS cho environment và artifact đã chạy. Node 26 laptop, HTTP loopback, HTTPS loopback, thiết bị thật và production là các gate riêng. [Acceptance matrix](../acceptance/ACCEPTANCE_MATRIX.md) · [Evidence template](../acceptance/EVIDENCE_TEMPLATE.md).

[source-deployment]: https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/docs/engineering/DEPLOYMENT.md
[source-static]: https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/Caddyfile.trial
[handle-path]: https://caddyserver.com/docs/caddyfile/directives/handle_path
[reverse-proxy]: https://caddyserver.com/docs/caddyfile/directives/reverse_proxy
[vite-base]: https://vite.dev/config/shared-options#base
[vite-server]: https://vite.dev/config/server-options
[ionic-navigation]: https://ionicframework.com/docs/react/navigation
[backend-startup]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Initialization/Startup.cs
[backend-session]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Common/Authentication/SessionContext.cs
[backend-runtime]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/scripts/dev/DevRuntime.ps1
