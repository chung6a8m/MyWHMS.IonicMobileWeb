# Kiểm chứng IMW-01B trên laptop

Chạy bằng Node/npm đã pin, Chromium đầy đủ của Playwright, Caddy 2.11.2 và publication `LaptopWinX64` của MyWHMS. Chuẩn bị workspace SQL Server LocalDB tổng hợp riêng theo [Backend baseline](../../../docs/engineering/BACKEND_BASELINE.md). Cần hai tài khoản thường ở hai kho riêng, trong đó tài khoản đọc có `Warehouse:View` và `MasterData:Read`, cùng một Draft tổng hợp có dòng đơn vị cơ sở ở mỗi kho.

## Origin thử nghiệm

Chạy `npm run dev` trên port 5174. Khởi động Caddy từ root repo trong terminal riêng, dùng cổng backend quan sát từ ứng dụng đang chạy.

```powershell
$env:IMW_DEV_ORIGIN = 'http://127.0.0.1:8081'
$env:IMW_DEV_BACKEND_PORT = '5181'
caddy validate --config Caddyfile.dev --adapter caddyfile
caddy run --config Caddyfile.dev --adapter caddyfile
```

Để kiểm tra HTTPS, chạy thêm một Caddy với `IMW_DEV_ORIGIN=https://127.0.0.1:8444`. Đặt `XDG_DATA_HOME` và `XDG_CONFIG_HOME` vào hai thư mục thử nghiệm riêng trước khi chạy Caddy HTTPS. Host MyWHMS cho profile này phải dùng publication đã kiểm tra cùng cấu hình khởi động trực tiếp `UseForwardedHeaders=True`, chỉ nghe loopback. Kiểm tra [giới hạn trial launcher chuẩn](../../../docs/engineering/DEPLOYMENT.md#4-https-cookie-và-login). [Caddy file locations](https://caddyserver.com/docs/conventions) · [Automatic HTTPS](https://caddyserver.com/docs/automatic-https).

## Chạy harness

Trong terminal riêng, lấy mật khẩu thử từ nguồn bảo mật cục bộ và đưa vào `IMW01B_WRITER_PASSWORD`, `IMW01B_READER_PASSWORD` tại thời điểm chạy. Không lưu giá trị vào shell history, git hay receipt. Hai ID là chứng từ tổng hợp do người chuẩn bị fixture quan sát từ backend.

| Biến | Giá trị |
|---|---|
| `IMW01B_WRITER_ORDER_ID`, `IMW01B_READER_ORDER_ID` | ID Draft dạng chuỗi cho từng kho. Bắt buộc. |
| `IMW01B_WRITER_USER`, `IMW01B_READER_USER` | Mặc định `demo-kho-tong`, `imw-reader`. |
| `IMW01B_WRITER_WAREHOUSE`, `IMW01B_READER_WAREHOUSE` | Mặc định `1`, `2`. |
| `IMW01B_ADMIN_PASSWORD`, `IMW01B_ADMIN_USER` | Mật khẩu quản trị workspace tổng hợp để chạy ca thu hồi và cấp lại grant kho. Tên tài khoản mặc định `admin`. |
| `IMW01B_HTTP_ORIGIN` | Mặc định `http://127.0.0.1:8081`. |
| `IMW01B_TLS_ROOT` | Đường dẫn chứng chỉ public `caddy/pki/authorities/local/root.crt` trong `XDG_DATA_HOME` của Caddy thử nghiệm. Có giá trị thì chạy HTTPS. |
| `IMW01B_HTTPS_ORIGIN` | Mặc định `https://127.0.0.1:8444`. |
| `IMW01B_UNAVAILABLE_ORIGIN` | Tùy chọn. Origin Caddy loopback riêng, cùng Vite nhưng upstream backend trỏ cổng đã kiểm tra không có listener. |

```powershell
npm run test:integration
```

Harness dùng Node để xác minh chuỗi chứng chỉ và tên máy với CA thử nghiệm, rồi pin public key của leaf trong tiến trình Chromium dùng riêng cho lượt chạy. Caddy bỏ bước cài CA vào hệ thống. Kết quả HTTPS áp dụng cho profile loopback và xác nhận cookie `Secure`, `SameSite`, path, CSRF và MVC return URL.

Ghi riêng SHA candidate, SHA và hash publication MyWHMS, binding của tiến trình, Node/npm, Caddy, Chromium và trạng thái từng profile. Harness kiểm tra thao tác đọc, đổi tài khoản và API từ chối quyền. Request Update kiểm tra phân quyền mang revision không hợp lệ và phục vụ ca từ chối trên cơ sở dữ liệu tổng hợp. Ca thu hồi dùng grant riêng của tài khoản đọc và cấp lại trong `finally`. Ca mất phiên xóa cookie auth của Chromium thử nghiệm rồi yêu cầu backend xác minh lại.
