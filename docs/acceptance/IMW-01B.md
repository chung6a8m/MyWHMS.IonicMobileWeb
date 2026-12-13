# IMW-01B — Phiên, đọc live và Caddy dev

**LOCAL VERIFIED** trên laptop ngày 2026-12-14 (Asia/Bangkok). Chế độ live dùng cookie MyWHMS, bootstrap, CSRF cùng origin và đọc đơn/danh mục thực. Quyền ghi trong live bắt đầu ở IMW-01C.

## Định danh

| Hạng mục | Giá trị |
|---|---|
| Commit triển khai và mã đã chạy | `52a2a9b25d28d3f5f45af6db21a3f9f47803c917`. Delta closeout chỉ gồm tài liệu. |
| Backend source và runtime | `03f70f882282daaafd5065207a0a6017d27d3df5`, `mobile-v1`, release `b141864d58d242ecafc13fb874773b27`, LaptopWinX64 Release net10.0/win-x64 framework-dependent, runtime 10.0.16. |
| Publish SHA-256 | Manifest `2addc0f5569889300bb504123274d663df9d9fdafc3cdbce5b1360b3bb007190`. DLL `52edbc3b42d1e8e2584a1dfde965ffcced5e75e701cde281eca1677592844503`. Deps `358ed199cde12b60c4bc5521abb5083ba700c998b8522a8032f98f829b9c8f37`. Runtimeconfig `6d840a17dd162f164365bdeb9fd50c0912cad3ab1627d8b3df8df6db5118f908`. |
| Tiến trình và dữ liệu | Backend PID 20868 tại 127.0.0.1:5181 được đối chiếu với publication. SQL Server LocalDB 15.0.4382.1, workspace riêng `IMW_IonicTrial`, dataset `ReadyToOperate` với hai Draft fixture 3/4, một writer kho 1 và một reader kho 2. |
| Laptop | Windows 11 x64 build 26300, frontend Node 26.15.0/npm 11.21.3, backend build Node 24.23.0/npm 11.21.3/.NET SDK 10.0.405. Chromium 160.0.8195.19, Caddy 2.11.2. Caddy ZIP đối chiếu checksum SHA-512, binary SHA-256 `a785124fd7f140fc58cb70009b7b0e25b1ac4ec33df1dbcc32b6ef4f58ec7ec1`. |
| Origin | HTTP 8081, HTTPS 8444, profile upstream ngừng phục vụ 8082. Vite live ở 5178, cấu hình mặc định vẫn dùng 5174. |

## Kết quả

| Lệnh hoặc nhóm ca | Kết quả |
|---|---|
| `npm run typecheck`, `npm run lint`, `npm run test:unit`, hai build Vite | Exit 0, 45/45 unit. Lockfile không đổi so với IMW-01A. |
| `npm run test:e2e` và `npm run test:e2e:contract` | 26/26 regression trước khi thêm file contract. File mới 2/2 ở 360/390 CSS px. B đổi kho/quyền trong HTTP fixture, A response về muộn không hiện trong DOM. |
| IMW-ROUTE-01 | Qua Caddy HTTP và HTTPS, `/im` giữ query, navigation trả HTML đúng, JS/CSS/SVG có MIME đúng, missing asset/API thiếu giữ lỗi, MVC login assets hoạt động. HMR nhận `connected` qua cùng origin. Profile 8082 trả 502 cho backend và vẫn mở shell. |
| IMW-G03/G04 | MVC login trở về deep link, cookie/CSRF hiện hành và expected-account qua backend thật. Anonymous 401, CSRF lỗi 400, account mismatch 409. List/Retrieve/catalog hoạt động với precision và ID chuỗi. |
| IMW-AUTH-02, IMW-SCOPE-01/02 | Đăng nhập account khác ở tab thứ hai che overlay và nội dung cũ. Reader thấy kho được cấp và backend từ chối ghi. Xóa grant của chính reader trong trial khiến chi tiết đang mở bị che, backend từ chối Retrieve. Grant được cấp lại và kiểm tra lại. Xóa cookie auth trong Chromium trả 401 thực và che dữ liệu; elapsed ticket expiry chưa chạy. |
| IMW-TLS-01 | Launcher xác minh hash và dùng host loopback kiểm soát với forwarded headers. Node xác minh chain/tên máy với CA riêng, Chromium pin leaf trong process thử, cookie Secure qua 8444. Trust store hệ thống và CA điện thoại giữ trạng thái riêng. |

## Closeout

- [Cách chạy lại kiểm chứng live](../../tests/integration/imw-01b/README.md). CA trial và quyền trong dataset chỉ áp dụng cho các process tổng hợp.
- Tạo mới publication exact baseline vì cache chỉ có bản cũ. Lần seed đầu nhận `AuthenticationError` trước khi seed; đặt thông tin đăng nhập ngẫu nhiên cho admin của đúng database tổng hợp bằng hasher đã đối chiếu source rồi chạy lại thành công. Mật khẩu chỉ lưu trong file DPAPI local.
- Lần chạy Caddy HTTP đầu ghi đè autosave mặc định của Caddy trong hồ sơ Windows. Chưa tìm được bản sao để phục hồi chính xác. Cấu hình được sửa với `persist_config off`; các lượt kiểm chứng cuối dùng XDG data/config riêng.
- Lần đầu lấy TLS peer từ HTTP socket đã bị đóng. Xác minh lại qua TLS handshake riêng. Nhóm ca trên đều PASS trong lần chạy kiểm chứng cuối.
- Hosted CI và real-device có trạng thái riêng theo OWN-IMW-06/07. Kế tiếp là IMW-01C với Create/Update/Retrieve thật và đối chiếu khi mất ACK.
