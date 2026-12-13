# Kiểm chứng trial tĩnh IMW-01D

Dùng frontend Node/npm đã pin, Chromium đầy đủ, Caddy và workspace LocalDB tổng hợp đã kiểm chứng ở [IMW-01B](../../../docs/acceptance/IMW-01B.md). Chọn publication LaptopWinX64 đang chạy theo `Get-DevStatus.ps1`. Ghi lại release, commit, PID và database trước và sau khi mở lại.

## Build và serve

Từ checkout sạch, chọn hai thư mục output mới dưới `.local` và tạo hai artifact live:

```powershell
$imwClientCommit = git rev-parse HEAD
npm run build:trial -- .local/imw-01d-a $imwClientCommit
npm run build:trial -- .local/imw-01d-b $imwClientCommit
npm run trial -- activate .local/imw-01d-a $imwStaticWorkspace $imwBackendPublish $imwBackendManifest
npm run trial -- serve $imwCaddy $imwStaticWorkspace http://127.0.0.1:8091 5181 $imwBackendPublish $imwBackendManifest
```

`$imwStaticWorkspace` là thư mục trial tĩnh riêng. `$imwBackendPublish` là thư mục `published` trong release MyWHMS đã chọn. `$imwBackendManifest` là `publish-provenance.json` bên cạnh thư mục đó. `$imwCaddy` chỉ đến binary đã kiểm tra. Truyền cổng backend thực tế nếu khác 5181. Chạy lệnh serve trong terminal riêng.

## Kiểm chứng trên cùng origin

Trong terminal chạy browser, đặt `IMW01D_RELEASE_A` và `IMW01D_RELEASE_B` vào hai output, `IMW01D_TRIAL_ROOT` vào root trial tĩnh, `IMW01D_BACKEND_PUBLISH` và `IMW01D_BACKEND_MANIFEST` vào cùng đường dẫn đã dùng lúc activate. `IMW01D_ORIGIN` mặc định là `http://127.0.0.1:8091`. Lấy mật khẩu synthetic writer từ nguồn bảo mật cục bộ và chỉ cấp vào `IMW01B_WRITER_PASSWORD` lúc chạy. `IMW01B_WRITER_USER` mặc định `demo-kho-tong`.

```powershell
node tests/integration/imw-01d/static-trial.mjs
```

Harness kiểm tra navigation, MIME và cache, từ chối artifact hỏng, activate, giữ assets cả hai release, rollback và raw input qua cùng document. Ca không tương thích dùng response fixture ở riêng request kiểm tra phiên bản. Sau khi rollback, harness lưu một Draft thật và in ID/revision tổng hợp.

Dừng Caddy trong terminal serve rồi dùng `Stop-Dev.ps1` cho workspace backend thử. Mở lại qua `Start-Dev.ps1 -NoBrowser` và lệnh `trial -- serve` với cùng release/store và origin. Đặt `IMW01D_SAVED_ID`, `IMW01D_SAVED_REVISION` từ output lượt trước:

```powershell
node tests/integration/imw-01d/static-trial.mjs reopen
```

Lượt mở lại kiểm tra đăng nhập mới và Retrieve đúng ID, revision, trạng thái Draft và số lượng. Giữ mọi release đã stage, shared assets và database cho đối chiếu.
