# Backend baseline và LaptopWinX64

## 1. Snapshot được chọn

Khảo sát ngày **2026-12-14 (Asia/Bangkok)**, repo [chung6a8m/MyWHMS](https://github.com/chung6a8m/MyWHMS) có default branch `main` tại:

**`03f70f882282daaafd5065207a0a6017d27d3df5`** — `docs: close WHMS-DEV-03C with Owner acceptance and merge CI evidence`.

Commit ngày 2026-12-12 16:11:36 UTC, tương ứng 23:11:36 UTC+07. [Commit cố định][baseline] · [Tree cố định][tree]. Đây là baseline source cho hồ sơ Ionic, thay các SHA khảo sát/merge cũ trong bộ tài liệu MobileWeb. Chọn current **main**, không tự dùng nhánh `v2` hoặc coi mọi nhánh mới hơn là baseline được nghiệm thu.

| Bằng chứng upstream đã đọc | Kết quả tại đúng SHA |
|---|---|
| [Foundation build/runtime smoke run 48995999312](https://github.com/chung6a8m/MyWHMS/actions/runs/48995999312) | Ubuntu 24.04 và Windows 2025 đều success |
| [G-VENDOR run 48995999338](https://github.com/chung6a8m/MyWHMS/actions/runs/48995999338) | Ubuntu và Windows đều success |
| Mobile API | `mobile-v1` đã có trong source; không cần tạo lại bootstrap |
| DEV-03C | BuildProfile LaptopWinX64 đã được triển khai; [closeout upstream][dev03c] giữ provenance gốc |

Hai workflow có **4/4 jobs upstream PASS**. Đây là bằng chứng backend đã có, không phải kiểm chứng mới trên laptop hoặc với client Ionic. Không sao chép status này sang IMW-01B/C/D.

## 2. Toolchain của backend

| Thành phần | Giá trị tại baseline |
|---|---|
| .NET SDK | **10.0.405**, `rollForward: disable`, không prerelease |
| Target | **net10.0** |
| Shared frameworks | **Microsoft.NETCore.App 10.0.16** và **Microsoft.AspNetCore.App 10.0.16** |
| Runtime roll-forward | **Disable** theo project |
| Backend Node/npm | **24.23.0 / 11.21.3** |
| Trial script | Windows x64, PowerShell **7.4+**, SQL Server Express LocalDB và `sqlcmd` theo hướng dẫn backend |
| Cổng trial mặc định | HTTP loopback **5000**; lấy giá trị thực tế từ trạng thái workspace |

Nguồn: [global.json][global], [project][project], [Node pin][backend-node], [package.json][backend-package], [laptop guide][trial-guide]. Có SDK không tự chứng minh máy có đúng shared runtime mà project yêu cầu: kiểm tra `dotnet --list-sdks` và `dotnet --list-runtimes` trước preparation.

Frontend dùng Node 26 riêng. `Initialize-Dev.ps1 -NodeDirectory` chọn thư mục chứa `node.exe` và `npm.cmd` đúng pin backend, rồi khôi phục PATH sau preparation. Không đổi pin backend sang26 trong task tài liệu này. Các terminal chạy build backend trực tiếp cũng phải chọn Node 24 đúng version. [Initializer][initialize].

Baseline main có nghiệp vụ SQL Server. Việc repo còn một số database runner không chứng minh app chạy PostgreSQL/SQLite; dự án Ionic chưa có gate cho các database đó.

## 3. Ý nghĩa chính xác của LaptopWinX64

**LaptopWinX64 là `BuildProfile` của scripts**, được định nghĩa ở [BuildProfiles.ps1][profiles]. Baseline không có `.pubxml` tương ứng. Dùng `-BuildProfile LaptopWinX64` trên script hỗ trợ; không thay thành `-p:PublishProfile=LaptopWinX64`.

| Thuộc tính | LaptopWinX64 |
|---|---|
| Configuration / framework | Release / net10.0 |
| RuntimeIdentifier | **win-x64** |
| SelfContained | **false** |
| NuGet lock riêng | `src/MyWHMS.Web/packages.laptop-win-x64.lock.json` |
| Restore state riêng | `src/MyWHMS.Web/obj/whms-laptop-win-x64/` |
| Provenance | Profile, RID, runtime, input/lock hashes và inventory publish được ghi bởi runner |

Chỉ thêm `-r win-x64 --self-contained false` vào một lệnh publish tùy ý không tái hiện lock/provenance/restore isolation của profile. Dùng runner hiện hữu. Backend CI và trường hợp bỏ tham số profile tiếp tục **Default**, kể cả Windows CI; không suy profile từ OS hoặc tên cấu hình Release.

Nếu đang có artifact đúng baseline, profile và qualification phù hợp thì tái sử dụng. Artifact Default có thể phục vụ kiểm chứng không bị ảnh hưởng nếu impact plan cho phép và receipt nói đúng profile; không gọi nó LaptopWinX64. Khi cần tạo/cập nhật publish cho laptop, ưu tiên LaptopWinX64 và không dựng lại chỉ vì thay React.

## 4. Chuẩn bị trial khi cần

Thực hiện tại checkout backend sạch và SHA đã chọn, theo [laptop workflow][laptop-workflow]. Các path dưới đây là ví dụ, không phải đường dẫn đã kiểm tra trên laptop Owner. Ưu tiên dùng workspace phù hợp đang có; chỉ tạo mới khi cần một trial riêng. Không khởi tạo đè workspace/data của phiên đang dùng.

```powershell
# Backend repository; Windows PowerShell 7.4+ (pwsh).
$ionicBackendWorkspace = 'C:\MyWHMS\IonicTrial'
$backendNode = 'C:\Tools\node-v24.23.0-win-x64'
& "$backendNode\node.exe" --version
& "$backendNode\npm.cmd" --version
dotnet --list-sdks
dotnet --list-runtimes

.\scripts\dev\Initialize-Dev.ps1 `
  -Workspace $ionicBackendWorkspace `
  -Instance 'MyWHMS_IonicTrial' `
  -Database 'MyWHMS_IonicTrial' `
  -Port 5000 `
  -NodeDirectory $backendNode `
  -BuildProfile LaptopWinX64

.\scripts\dev\Start-Dev.ps1 -Workspace $ionicBackendWorkspace -NoBrowser
.\scripts\dev\Get-DevStatus.ps1 -Workspace $ionicBackendWorkspace
```

`Start-Dev.ps1` chỉ nhận Workspace/NoBrowser; chạy lại published release đã chọn, không build C# vừa sửa và không nhận BuildProfile. Nếu cần nâng một workspace hiện hữu, dừng nó có kiểm soát, dùng cơ chế Update với backup/migration của backend rồi mở lại:

```powershell
.\scripts\dev\Stop-Dev.ps1 -Workspace $ionicBackendWorkspace
.\scripts\dev\Initialize-Dev.ps1 `
  -Workspace $ionicBackendWorkspace `
  -NodeDirectory $backendNode `
  -BuildProfile LaptopWinX64 `
  -Update
.\scripts\dev\Start-Dev.ps1 -Workspace $ionicBackendWorkspace -NoBrowser
```

Không chạy Update cho mọi vòng UI, không reseed hoặc đổi database để làm ca reopen PASS. Ghi current runtime SHA sau start, không lấy SHA checkout thay cho runtime. Nguồn tham số: [Initialize][initialize], [Start][start], [script guide][dev-guide].

## 5. Publication qualification riêng khi gate cần

Lệnh sau dành cho gate backend/publish thực sự cần thực thi, không bắt buộc cho mỗi thay đổi UI và chưa chạy trong IMW-00. Runner này **không có NodeDirectory**; chọn terminal có backend Node 24/npm11 trước:

```powershell
.\scripts\build\Invoke-BuildSmoke.ps1 `
  -ReportDirectory 'C:\MyWHMS\Evidence\IonicBackend-03f70f88' `
  -Qualification `
  -BuildProfile LaptopWinX64 `
  -RecordPhaseTimings
```

`ReportDirectory` bắt buộc, dùng vị trí mới cho qualification. Publication ở `<report>/published`, provenance ở `<report>/publish-provenance.json`. Không ghi đè evidence cũ. Với selection plan có profile, dùng `schemaVersion: 2` và từng artifact ghi `buildProfile` rõ; schema 1 nghĩa Default và không mang trường profile. [Build smoke][smoke] · [incremental qualification][incremental].

Trong workspace trial, trạng thái READY xác định Release và RuntimeCommit; cặp publication là `runtime/<Release>/published` và `runtime/<Release>/publish-provenance.json`. Đối chiếu process giữ cổng và DLL đang chạy với publication, hash tối thiểu DLL/deps/runtimeconfig và manifest. `Bootstrap` xác nhận contract/account, không thay thế đối chiếu binary/source provenance.

## 6. HTTPS qua Caddy: giới hạn cần giữ đúng

[Startup][startup] hỗ trợ `UseForwardedHeaders=True`, trusted forwarders qua cấu hình Serenity và antiforgery header `X-CSRF-TOKEN`. CSRF cookie lấy `Secure` theo `Request.IsHttps`; cần backend biết scheme công khai và chỉ tin proxy đúng.

**Trial launcher chuẩn xóa `UseForwardedHeaders` và các biến `ASPNETCORE_*` kế thừa** trong [DevRuntime][dev-runtime]. Đặt `$env:UseForwardedHeaders='True'` trước `Start-Dev.ps1` không làm nó thành profile HTTPS đã kiểm chứng.

Ở IMW-01B, HTTP loopback có thể dùng trial manager hiện tại để làm chức năng. HTTPS cần launch/configuration riêng có kiểm soát, dựa trên harness của source MobileWeb hoặc host direct được review, rồi kiểm tra login, scheme, Secure cookie, CSRF và return URL. Không sửa bytes của release đã có provenance hoặc hạ bảo vệ để cho test qua. Hồ sơ HTTPS phải ghi đúng host/config/process và dữ liệu tổng hợp. [Deployment](DEPLOYMENT.md) quản lý gate này.

## 7. Nâng baseline lần sau

Ghi old/new SHA và diff; kiểm tra DTO/auth/permissions/scope/schema/toolchain/build profile. Chọn test bị ảnh hưởng, đối chiếu artifact đã chạy, cập nhật API/fixtures/manifest/receipt đồng bộ. Bằng chứng kế thừa giữ tested SHA gốc, không gắn nhãn new HEAD PASS. Nếu thiếu backward compatibility thì khóa release hoặc mở companion đúng phạm vi; không sửa backend ngầm từ repo UI.

[baseline]: https://github.com/chung6a8m/MyWHMS/commit/03f70f882282daaafd5065207a0a6017d27d3df5
[tree]: https://github.com/chung6a8m/MyWHMS/tree/03f70f882282daaafd5065207a0a6017d27d3df5
[global]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/global.json
[project]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/MyWHMS.Web.csproj
[backend-node]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/.node-version
[backend-package]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/package.json
[trial-guide]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/docs/guides/LAPTOP-TRIAL-GUIDE.md
[profiles]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/scripts/build/BuildProfiles.ps1
[initialize]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/scripts/dev/Initialize-Dev.ps1
[start]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/scripts/dev/Start-Dev.ps1
[dev-guide]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/scripts/dev/README.md
[laptop-workflow]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/docs/engineering/LAPTOP_WORKFLOW.md
[smoke]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/scripts/build/Invoke-BuildSmoke.ps1
[incremental]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/docs/engineering/INCREMENTAL_REQUALIFICATION.md
[startup]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Initialization/Startup.cs
[dev-runtime]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/scripts/dev/DevRuntime.ps1
[dev03c]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/docs/acceptance/evidence/WHMS-DEV-03C-LAPTOP.md
