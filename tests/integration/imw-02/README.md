# Kiểm chứng vòng đời đơn thật trên laptop

Chạy `npm run test:integration:lifecycle` với Node/npm đã pin, Chromium đầy đủ và Caddy dev HTTP loopback `http://127.0.0.1:8081`. Dùng lại publication và LocalDB **tổng hợp** theo [IMW-01B](../imw-01b/README.md). `IMW01B_HTTP_ORIGIN` có thể trỏ cổng loopback thử khác.

Đặt mật khẩu thử trong `IMW02_OPERATOR_PASSWORD` và `IMW01B_READER_PASSWORD` tại thời điểm chạy. Tên mặc định là `imw-lifecycle` và `imw-reader`, có thể đổi qua `IMW02_OPERATOR_USER` và `IMW01B_READER_USER`. Operator có `MasterData:Read` và các quyền kho View/Create/Update/Confirm/Cancel/Close tại đúng một kho. Reader có quyền đọc ở kho khác. Giữ thông tin đăng nhập ngoài git, shell history và receipt.

| Biến tùy chọn | Mặc định trong workspace mẫu |
|---|---|
| `IMW02_WAREHOUSE`, `IMW02_CUSTOMER`, `IMW02_UOM` | `1`, `1`, `1` |
| `IMW02_STOCKED_PRODUCT`, `IMW02_EMPTY_PRODUCT` | `1` có tồn khả dụng; `2` chưa có tồn |
| `IMW02_READER_ORDER_ID` | `4`, Draft ở kho của reader |

Harness tạo các Draft riêng, xác nhận đủ/thiếu hàng, thử hủy Draft, hủy đơn đã giữ hàng và đóng đơn. Một phiếu giao Draft tổng hợp được tạo ngay trước khi backend nhận Close để kiểm tra từ chối. Harness hủy phiếu đó trong `finally` rồi đọc lại đơn trước khi đóng. Ca cạnh tranh thực hiện Update qua API trong lúc POST Confirm đang dừng trước backend. Ca mất ACK cho phép Cancel commit thật rồi chặn phản hồi về trang. Điều hướng trong cùng document giữ khóa, lần Retrieve chủ động xác minh trạng thái hiện hành. Một ca riêng giữ ACK thật của Draft đã hủy đến khi tài khoản chỉ đọc đăng nhập MVC ở tab thứ hai.

Đối chiếu ID/revision đã in với `SalesOrder`, `SalesReservationClaim`, `InventoryReservation`, `InventoryBalance` và số dòng `InventoryLedger` trước/sau. Các thử nghiệm quyền dùng revision không thể trùng với Draft fixture, để probe không thay đổi đơn ngoài tập dữ liệu do harness tạo. Kết quả áp dụng cho origin và dataset đã ghi. Không xóa chứng từ đã tạo khi kết thúc.
