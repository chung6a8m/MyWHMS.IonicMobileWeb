# IMW-01D — Trial tĩnh, rollback và mở lại

**LOCAL VERIFIED** trên laptop ngày 2026-12-14 (Asia/Bangkok). Artifact được build từ checkout sạch tại `231152f169571b4b1a0ee1550dfcbab7eede5f56`. Delta closeout chỉ gồm tài liệu.

## Định danh

| Hạng mục | Giá trị |
|---|---|
| Release A / manifest SHA-256 | `b1ced23edd4c4210042f4f8b62b1f3e8f342d6d592ca50f539f61db955a3f914` / `d61a41060ac6dc56770860ece5f0de6252b3b48d5674ec5d575f12265faaff12` |
| Release B / manifest SHA-256 | `caddf59f8cf17e61e2c9056727440901e95b69001ba706cfc42ce4cf48205e25` / `30db8cfca58132a0ebc56831dc403a00eaca7d4864591b330ffcc561a7d613dc` |
| Frontend build | Node 26.15.0/npm 11.21.3, lock SHA-256 `5d4cb7892a89b75516d67a803c61e2dba3be77241938924b29c859d8ed153d3a`. Mỗi inventory có 9 file cùng kích thước và SHA-256 riêng. |
| Backend và SQL | Baseline `03f70f882282daaafd5065207a0a6017d27d3df5`, release `b141864d58d242ecafc13fb874773b27`, LaptopWinX64. Manifest/DLL đối chiếu theo [IMW-01B](IMW-01B.md). DB tổng hợp `IMW_IonicTrial`, ID `f39a60ddafae4d219bfe88b7fa59f48e`. |
| Laptop | Windows 11 x64 build 26300, Caddy 2.11.2, Chromium 160.0.8195.19. Static HTTP loopback 8091 và MyWHMS loopback 5181. |

## Kiểm chứng

| Ca hoặc lệnh | Kết quả |
|---|---|
| Typecheck, lint, unit | Exit 0, 82/82 unit. Browser regression 28/28 ở 360/390 CSS px tại `66917aac6a10adadd93fd787546debc8fa8bfcf9`. Delta sau đó đổi launcher/build, bỏ theo dõi `.local` trong Vite và tăng assertion của bài thử static. |
| Hai lượt `npm run build:trial` | Build và verify hai manifest thành công. Hai release có JS hash khác nhau. Builder từ chối ghi đè output A và manifest A giữ nguyên hash. |
| IMW-ROUTE-01 | `node tests/integration/imw-01d/static-trial.mjs` exit 0. Redirect giữ query. Navigation GET/HEAD và index chọn no-store, assets đúng MIME và immutable nếu tồn tại, asset JS/CSS/SVG/WOFF2 thiếu trả 404. Root MVC giữ trang login và bootstrap 401 JSON. |
| IMW-REL-01 / G09 | Từ chối artifact hỏng và shared asset collision mà không đổi entry đang phục vụ. Activate B, hai bộ asset vẫn tải được. Tab cũ nhận báo có bản mới, giữ nguyên chuỗi `0,` và cùng document. Rollback dùng release A đã giữ và báo bản mới tự biến mất. Response fixture sai contract khóa Save cho tới khi khôi phục entry hợp lệ. Sự kiện lỗi tải asset hiện thông báo và tiếp tục cùng document. |
| IMW-REL-02 | Lưu Draft `13`, revision `1`, quantity `3.125001`. Dừng Caddy và managed backend, xác minh cả hai listener đã dừng. Mở backend và Caddy lại cùng release và database. PID backend đổi 6560→25204. `static-trial.mjs reopen` đăng nhập mới và Retrieve đúng ID/revision/state/quantity. |

## Closeout

Lần đầu publish artifact bằng directory rename gặp `EPERM` trên Windows sau khi Vite đã build. Builder đổi sang tạo output riêng theo chế độ không ghi đè, ghi manifest sau cùng và xác thực lại. Vite bỏ theo dõi `.local`. Launcher thử lại lỗi giữ file có thời hạn trong lúc activate. HTML entry vẫn thay nguyên tử sau khi assets sẵn sàng.

[Chạy build, activate và mở lại](../../tests/integration/imw-01d/README.md). HTTPS loopback dev được chứng minh riêng ở IMW-01B. Static HTTPS và thiết bị thật chưa thuộc lượt này. Hosted CI theo dõi riêng theo OWN-IMW-06. Kế tiếp là IMW-02 với ba lệnh vòng đời trên backend.
