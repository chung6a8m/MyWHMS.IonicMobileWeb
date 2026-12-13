# Chạy pilot IMW-04 trên laptop

Pilot dùng Windows, Chromium và dữ liệu tổng hợp trong LocalDB `IMW_IonicTrial`. Người vận hành chạy từ root repo bằng PowerShell 7.4+, Node 26.15.0/npm 11.21.3 và Caddy 2.11.2. Giữ [quyết định OWN-IMW-07](../../../docs/decisions/OWNER_DECISIONS.md#1-quyết-định-được-giao-trong-phiên-này) cùng [receipt IMW-03](../../../docs/acceptance/IMW-03.md) để đối chiếu hai artifact được giữ.

| Profile | Origin | Vai trò |
|---|---|---|
| HTTP tĩnh | `http://127.0.0.1:8091` | Đối chiếu routing, redirect, kiểu nội dung và cache |
| HTTPS tĩnh | `https://127.0.0.1:8445` | Kiểm tra TLS, đăng nhập, cookie, đọc đơn và recovery trong Chromium |
| MyWHMS trực tiếp | `http://127.0.0.1:5181` | Upstream loopback dùng chung của hai Caddy |

Writer mặc định `demo-kho-tong` ở kho 1 có `Warehouse:View/Create/Update` và `MasterData:Read`. Reader mặc định `imw-reader` ở kho 2 có `Warehouse:View` và `MasterData:Read`; dùng reader để kiểm tra quyền đọc giới hạn và cách ly tài khoản. Quyền thử ở backend vẫn là quyền nghiệp vụ MyWHMS hiện hữu. [Nguồn dữ liệu và cách chuẩn bị workspace tổng hợp](../imw-01b/README.md).

## 1. Chọn publication và activate

Chọn đường dẫn tuyệt đối đến Caddy đã đối chiếu phiên bản cho `$imwCaddy`. Pilot dùng workspace tổng hợp và hai artifact đã giữ trong các vị trí dưới đây. Dùng cùng giá trị đường dẫn trong từng terminal chạy lệnh tương ứng.

```powershell
$imwWorkspace = Join-Path $env:LOCALAPPDATA 'MyWHMS/IonicTrial'
$imwSettings = Get-Content -LiteralPath (Join-Path $imwWorkspace 'workspace.json') -Raw | ConvertFrom-Json
$imwRelease = Join-Path $imwWorkspace "runtime/$($imwSettings.Release)"
$imwPublish = Join-Path $imwRelease 'published'
$imwBackendManifest = Join-Path $imwRelease 'publish-provenance.json'
$imwPilotRoot = Join-Path (Get-Location).Path '.local/imw-04-pilot'
$imwOn = (Resolve-Path '.local/artifacts/imw03-on').Path
$imwOff = (Resolve-Path '.local/artifacts/imw03-off').Path
$imwOffBuildId = (Get-Content -LiteralPath (Join-Path $imwOff 'imw-manifest.json') -Raw | ConvertFrom-Json).buildId

npm run trial -- activate $imwOff $imwPilotRoot $imwPublish $imwBackendManifest
npm run trial -- activate $imwOn $imwPilotRoot $imwPublish $imwBackendManifest
```

Lượt đầu giữ release mặc định tắt để rollback. Lượt sau chọn release IMW-03 opt-in. Launcher xác thực provenance backend, checksum frontend và ghi build ID của phiên bản được kích hoạt. Ghi lại build ID của cả hai lượt và manifest SHA-256. `current/index.html` chứa marker của release đang phục vụ, `releases/<buildId>/` chứa artifact bất biến và `shared/assets/` chứa asset hash cho cả hai release. [Quy trình activate và rollback](../../../docs/engineering/DEPLOYMENT.md#6-stage-activate-rollback).

Nếu workspace còn host managed, dùng `Stop-Dev.ps1 -Workspace $imwWorkspace` từ checkout backend tương ứng. Trong terminal backend dành riêng cho pilot, chạy launcher trực tiếp của client. Launcher yêu cầu publication backend từ `03f70f882282daaafd5065207a0a6017d27d3df5`, `LaptopWinX64` framework-dependent, và bật `--UseForwardedHeaders=True` cho profile HTTPS. Profile này tắt background jobs và ClamAV để chạy fixture cục bộ.

```powershell
pwsh -NoProfile -File ./scripts/Start-ImwProxyBackend.ps1 -Workspace $imwWorkspace -Port 5181
```

Mở hai terminal Caddy riêng, mỗi terminal chạy một lệnh. Dùng cùng root tĩnh và publication đã chọn.

```powershell
# Terminal HTTP
npm run trial -- serve $imwCaddy $imwPilotRoot http://127.0.0.1:8091 5181 $imwPublish $imwBackendManifest

# Terminal HTTPS
npm run trial -- serve $imwCaddy $imwPilotRoot https://127.0.0.1:8445 5181 $imwPublish $imwBackendManifest
```

`serve` đối chiếu tiến trình thực sự nghe cổng 5181 với DLL đã xác minh. Cấu hình static bind `127.0.0.1` và đặt dữ liệu CA Caddy riêng trong `$imwPilotRoot/caddy-data`. Chờ cả hai listener hoạt động trước khi chạy harness. [Launcher backend](../../../scripts/Start-ImwProxyBackend.ps1) · [Caddy static](../../../Caddyfile.trial).

## 2. Chạy kiểm chứng pilot

Trong terminal harness, chỉ cấp mật khẩu tổng hợp trong thời gian chạy. Hai ID phải trỏ đến chứng từ mẫu của đúng kho. Mặc định là writer `13` và reader `4`; đổi ID nếu dùng workspace tổng hợp khác.

```powershell
npm exec -- playwright install chromium
# Tùy chọn cho smoke HTTP bằng WebKit trên laptop
npm exec -- playwright install webkit
$env:IMW04_WEBKIT = '1'

$env:IMW04_TLS_ROOT = (Resolve-Path -LiteralPath (Join-Path $imwPilotRoot 'caddy-data/caddy/pki/authorities/local/root.crt')).Path
$env:IMW04_WRITER_ORDER_ID = '13'
$env:IMW04_READER_ORDER_ID = '4'
$imwWriter = Get-Credential -UserName 'demo-kho-tong' -Message 'Writer tổng hợp của pilot'
$imwReader = Get-Credential -UserName 'imw-reader' -Message 'Reader tổng hợp của pilot'
try {
    $env:IMW01B_WRITER_USER = $imwWriter.UserName
    $env:IMW01B_WRITER_PASSWORD = $imwWriter.GetNetworkCredential().Password
    $env:IMW01B_READER_USER = $imwReader.UserName
    $env:IMW01B_READER_PASSWORD = $imwReader.GetNetworkCredential().Password
    npm run test:integration:pilot
} finally {
    Remove-Item Env:IMW01B_WRITER_PASSWORD, Env:IMW01B_READER_PASSWORD -ErrorAction SilentlyContinue
}
```

`IMW04_HTTP_ORIGIN` và `IMW04_HTTPS_ORIGIN` có thể chỉ định origin loopback khác nếu pilot đã khởi động ở cổng khác. Mặc định giữ đúng 8091 và 8445. Harness dùng Node để xác minh chuỗi TLS và địa chỉ loopback với CA public đã chọn, rồi pin SHA-256 của public key SPKI leaf đã xác minh cho riêng tiến trình Chromium thử. `skip_install_trust` giữ CA ngoài trust store hệ thống. Chỉ dùng `root.crt` public và ghi fingerprint vào receipt nếu cần đối chiếu. [Caddy local HTTPS](https://caddyserver.com/docs/automatic-https#local-https) · [Caddy data directory](https://caddyserver.com/docs/conventions#data-directory) · [Node TLS](https://nodejs.org/api/tls.html#tlscheckserveridentityhostname-cert).

Lưu kết quả từng ca theo origin, version browser, viewport CSS, client/build/manifest SHA, SHA và profile publication MyWHMS, PID, tên/ID database tổng hợp, fingerprint public và người chạy. Chromium và WebKit trong harness là bằng chứng laptop. Android Chrome và iOS Safari trên thiết bị thật, gồm CA trust, bàn phím, safe area, Back và khôi phục từ background, đều **NOT_VERIFIED**.

## 3. Rollback và dừng

Để chạy ca rollback tự động khi release on đang phục vụ và có hai artifact, dùng các giá trị ở bước 1 và `IMW04_TLS_ROOT` ở bước 2. Ca kiểm tra kiểm chứng asset hash của cả hai release, giữ tab nhập đang mở qua lần chuyển, mở tab mới ở chế độ mặc định tắt và bật lại để restore rõ ràng. Harness đưa profile về release on khi kết thúc.

```powershell
$env:IMW04_TRIAL_ROOT = $imwPilotRoot
$env:IMW04_BACKEND_PUBLISH = $imwPublish
$env:IMW04_BACKEND_MANIFEST = $imwBackendManifest
$env:IMW04_ON_ARTIFACT = $imwOn
$env:IMW04_OFF_ARTIFACT = $imwOff
node tests/integration/imw-04/rollback.mjs
```

Đối chiếu các lệnh chưa rõ kết quả trước khi chuyển profile về recovery tắt. Để diễn tập rollback trong lúc không có thao tác đang chạy, activate release off đã stage bằng chính build ID ghi ở bước 1. Đối chiếu marker đang phục vụ trên cả hai origin với build ID đó và thử tải một asset hash của release on vẫn còn trong `shared/assets`. Muốn tiếp tục pilot thì activate lại release on theo cùng cách.

```powershell
npm run trial -- activate (Join-Path $imwPilotRoot "releases/$imwOffBuildId") $imwPilotRoot $imwPublish $imwBackendManifest
curl.exe --cacert $env:IMW04_TLS_ROOT --fail --silent --show-error 'https://127.0.0.1:8445/im/index.html' |
    Select-String -Pattern 'name="imw-release"'
```

Khi kết thúc, dùng Ctrl+C ở hai terminal Caddy, sau đó ở terminal MyWHMS trực tiếp. Xác nhận các cổng đã dừng bằng `Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 8091,8445,5181 -State Listen -ErrorAction SilentlyContinue`. Giữ database, LocalDB workspace, CA của profile thử, release và shared assets để người vận hành mở lại và đối chiếu bằng chứng. Quy trình mở lại dùng cùng workspace và publication.
