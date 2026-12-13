# IMW-01C — Lưu và đối chiếu Draft trên backend

**LOCAL VERIFIED** trên laptop ngày 2026-12-14 (Asia/Bangkok). Mã runtime đã chạy `8f101420e8542a147e51ce5c8e4ce02cd2d63278`. Delta closeout chỉ gồm tài liệu.

## Môi trường

- Windows 11 x64 build 26300, Node 26.15.0/npm 11.21.3, Chromium 160.0.8195.19. Lockfile giữ SHA-256 `5d4cb7892a89b75516d67a803c61e2dba3be77241938924b29c859d8ed153d3a`.
- Tái sử dụng publication `03f70f882282daaafd5065207a0a6017d27d3df5` LaptopWinX64 và workspace `IMW_IonicTrial` từ [IMW-01B](IMW-01B.md). Backend PID 20868. Caddy 2.11.2 loopback 8081 cho các ca ghi. Chạy lại regression đọc qua 8081/8444 và upstream lỗi ở 8082.
- Dữ liệu tổng hợp. Writer kho 1, reader kho 2. Draft 2 có UOM quy đổi là đối chứng chỉ đọc.

## Kết quả

| Lệnh hoặc ca | Kết quả |
|---|---|
| Typecheck, ESLint, 76 unit test và hai Vite build | Exit 0. Test adapter bao gồm ACK hỏng, kết quả chưa rõ, CSRF và in-place login. Test controller kiểm tra đối chiếu chỉ mở khóa Update khi revision server tăng và đúng bản đã xem. |
| `npm run test:e2e` | 28/28 ở 360/390 CSS px cho fixture, shell, account và bfcache. |
| `npm run test:integration` | Bộ đọc IMW-01B chạy lại thành công trên HTTP/HTTPS. Reader, phạm vi kho, overlay, login cùng origin và Caddy 502 được kiểm chứng lại. |
| IMW-SAVE-04 | Tạo Draft 9 hai dòng, Update và xóa một dòng. Revision 1→2, giữ LineId 2 và đọc lại chuỗi decimal. Draft UOM quy đổi 2 giữ revision 1 và không phát sinh ghi. |
| IMW-SAVE-02 | Backend tăng Draft 9 đến revision 3 ở editor khác. Lệnh dùng revision 2 bị từ chối. Editor giữ input cho đến khi người dùng so sánh, xác nhận và tải revision hiện tại. |
| IMW-AUTH-01 và IMW-OFFLINE-01 | Offline trước Save tạo 0 dispatch và reconnect không replay. Xóa cookie auth tạo 401 thật, đăng nhập lại trong tab giữ bản nhập. Draft 10 chỉ tạo sau lần Save mới do người dùng bấm. |
| IMW-SAVE-01 | Backend tạo Draft 11 và response bị ngắt sau commit. Client giữ khóa outcome unknown khi đi Back/Forward. Tín hiệu ghi chỉ có một Create. |
| IMW-SAVE-03 | Đổi account trong tab khác khi preflight cũ đang chờ tạo 0 dispatch. Khi ACK của Create Draft 12 được giữ tới sau lúc đổi account, chỉ có một Create đã commit. Context mới chỉ có màn bị từ chối, không có input/toast/điều hướng của A. |
| SQL sau hai lần chạy live | Hai lượt thêm bốn Draft mỗi lượt. Lượt cuối là ID 9–12. Draft 9 revision 3 còn LineId 2, quantity `4.000000`, price `12345.000001`. Tổng Draft và ReservationOrderId đều null. Ledger, InventoryReservation, InventoryReservationOrder và SalesReservationClaim giữ số lượng `4/1/1/1`. |

## Closeout

- [Chạy lại ca Draft live](../../tests/integration/imw-01c/README.md). Tài khoản và DB thử giữ riêng. Hai lần kiểm chứng tạo dữ liệu tổng hợp được giữ lại cho đối chiếu.
- Mất ACK khi Create tiếp tục khóa trong tab vì backend chưa có receipt để xác định lệnh đó. Update chỉ có thể chọn server sau khi đọc revision đã tăng. Bằng chứng mất phiên là 401 do cookie auth của trình duyệt thử bị gỡ, khóa theo thời gian hết ticket chưa chạy.
- Phạm vi closeout laptop theo OWN-IMW-06. Hosted CI và thiết bị thật giữ trạng thái riêng. IMW-01D tiếp tục với artifact tĩnh, activate, rollback và stop/reopen.
