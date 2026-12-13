# Kiểm chứng ghi Draft thật trên laptop

Chạy `npm run test:integration:draft` với Node/npm đã pin và Chromium đầy đủ của Playwright. Dùng HTTP loopback Caddy ở `http://127.0.0.1:8081` và MyWHMS `LaptopWinX64` đã chuẩn bị theo [IMW-01B](../imw-01b/README.md). Cổng Caddy có thể đổi bằng `IMW01B_HTTP_ORIGIN`.

Harness tạo đơn thật trong workspace LocalDB **tổng hợp**. Dùng lại `IMW01B_WRITER_PASSWORD` và `IMW01B_READER_PASSWORD` từ nguồn bảo mật cục bộ. Tên tài khoản mặc định là `demo-kho-tong` và `imw-reader`, có thể đổi qua `IMW01B_WRITER_USER` và `IMW01B_READER_USER`. Writer cần quyền đọc danh mục, đọc/tạo/sửa Draft và grant kho. Reader có quyền đọc tại kho riêng.

Fixture `ReadyToOperate` cung cấp khách `Bán lẻ mẫu 1` và sản phẩm `Nước suối 350 ml`, `Nước suối 500 ml`. Điều chỉnh tên bằng `IMW01C_CUSTOMER`, `IMW01C_PRODUCT_A`, `IMW01C_PRODUCT_B` nếu bộ dữ liệu khác. `IMW01C_UNSUPPORTED_ORDER_ID` là ID Draft tổng hợp có đơn vị quy đổi, mặc định `2` trong workspace lần đầu.

- Ca conflict dùng một Update qua API thật trên chính đơn vừa tạo để thay revision. Editor giữ nguyên input và chỉ nhận dữ liệu server khi xác nhận.
- Ca mất ACK lấy phản hồi Create thành công từ MyWHMS rồi cắt phản hồi về trang. Harness lấy ID từ phản hồi đã chặn để đối chiếu Retrieve. UI tiếp tục khóa và không tự gửi lại khi quay về editor.
- Ca hết phiên chủ động gỡ cookie auth trong Chromium rồi thử Save. Backend trả 401 và bản nhập giữ nguyên khi đăng nhập lại trong tab. Ca này mô phỏng mất credential, không thay bằng chứng ticket tự hết hạn theo thời gian.
- Ca đổi tài khoản giữ một lần preflight hoặc một ACK thật cho tới khi tài khoản khác đã đăng nhập MVC trong tab thứ hai.

Trước và sau lần chạy, đối chiếu `InventoryLedger`, `InventoryReservation`, `InventoryReservationOrder` và `SalesReservationClaim` trên cùng database. Các dòng `PASS` in ID/revision tổng hợp để kiểm tra `SalesOrder.State`, `SalesOrder.Revision`, `SalesOrder.ReservationOrderId` và `SalesOrderLine`. Giữ những đơn đã tạo để đối chiếu. Chạy những script này tuần tự trên cùng Vite/Caddy, ghi SHA và publication thực tế theo [mẫu bằng chứng](../../../docs/acceptance/EVIDENCE_TEMPLATE.md).
