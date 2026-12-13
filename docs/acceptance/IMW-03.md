# IMW-03 — Recovery opt-in bằng IndexedDB

**LOCAL VERIFIED** trên laptop ngày 2026-12-14 (Asia/Bangkok). Mã runtime và hai artifact được build ở checkout sạch `13173865a29b8a7c5cf5792ea7adfaeaded65079`. Recovery mặc định tắt. Phạm vi bật thử là dữ liệu tổng hợp và nội dung chưa lưu trong 24 giờ.

## Định danh và môi trường

| Hạng mục | Giá trị |
|---|---|
| Artifact mặc định tắt | Build `86fdc467d532af52c48567e68ea6b4b1b2b297d9cbce756170dec1e42791004c`. Manifest SHA-256 `c93a5b9cd00b20f351a350590ff34053400ce5409ad0b7fa0789beeaa7a7f9e2`. |
| Artifact opt-in | Build `190d05716e092481b5fe31e02cb8b1687d69569d0afd7db648d536da151ca361`. Manifest SHA-256 `8ac480428d01b17ad88dd48c3ef86f27d3247be6667b7a8cb50fad353aa83b9d`. |
| Toolchain | Windows 11 x64 build 26300, frontend Node 26.15.0/npm 11.21.3, Chromium 160.0.8195.19. Lockfile giữ pin IMW-01A. |
| Backend/dataset | Publication LaptopWinX64 `03f70f882282daaafd5065207a0a6017d27d3df5` theo [IMW-01B](IMW-01B.md). Managed PID 25204, SQL LocalDB `IMW_IonicTrial`, Caddy HTTP 8081, Vite 5178. Writer kho 1, writer kho 2 và actor vòng đời của [IMW-02](IMW-02.md). |

## Kết quả

| Kiểm chứng | Kết quả |
|---|---|
| Typecheck, ESLint, unit, browser regression | Exit 0, 122/122 unit và 28/28 browser fixture ở 360/390 CSS px. Cả hai Vite build và hai trial build hoàn tất. Manifest/HTML có cờ đúng. Artifact IMW-01D cũ vẫn qua validator với recovery tắt. |
| Flag mặc định tắt | Chromium live reload bản nhập và xác nhận namespace IndexedDB không được tạo, input không được restore. |
| IMW-RECOVERY-01 | Opt-in giữ chuỗi thô `0,` và restore sau lựa chọn của đúng owner. Writer kho 2 dùng được editor của mình mà không nhìn thấy bản kho 1. Đơn 38 được Retrieve mới với revision 2 và khóa bản local revision 1. Đơn 39 kiểm tra thu hồi/cấp lại warehouse grant thật trước khi restore. |
| IMW-RECOVERY-02/05 | Timestamp hết hạn đúng 24 giờ, aging fixture kiểm tra tombstone. Hai Chromium tab thử CAS khi có cùng version gốc, giữ RAM của tab bị conflict và bảo vệ bản/tombstone ở storage khỏi ghi lại từ tab cũ. |
| IMW-RECOVERY-03 | Fault injection từ chối giao dịch pending marker trước Create. Có 0 mutation và input còn trong RAM. Record schema lạ khóa restore và Save. |
| IMW-RECOVERY-06 | Backend commit Create 40 rồi ACK bị ngắt. Qua reload và xóa bản nhập, marker vẫn khóa tạo lại. Update 41 và Cancel 42 cũng thoát tab khi chưa nhận ACK, mỗi lệnh có một dispatch và chỉ dùng revision hiện tại sau thao tác đối chiếu rõ ràng. |
| IMW-RECOVERY-04 | ACK Update 43 được xác thực rồi dọn marker local bị lỗi. UI xác nhận kết quả server và cho thử dọn lại local với đúng operation ID. Không phát sinh Update lần hai. |
| SQL đọc lại | Đơn 40 rev1 quantity `6.123456`, đơn 41 rev2 quantity `9.123456`, đơn 42 Cancelled rev2 và đơn 43 rev2 quantity `8.123456`. Các fixture 38–43 không giữ tồn và ledger vẫn 4 dòng. |

[Chạy lại kiểm chứng](../../tests/integration/imw-03/README.md). Profile opt-in dùng origin/browser storage riêng trong suite và DB tổng hợp. LocalDelete/xóa nội dung giữ marker. Việc xóa toàn bộ storage của origin có thể làm mất cả input lẫn dấu đối chiếu. Không có receipt backend để nhận diện một Create mất ACK.

Phạm vi closeout laptop theo OWN-IMW-06. Hosted CI, production retention và thiết bị thật giữ trạng thái riêng. Kế tiếp là hồ sơ pilot laptop IMW-04.
