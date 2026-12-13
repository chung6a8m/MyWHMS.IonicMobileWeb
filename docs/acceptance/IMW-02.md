# IMW-02 — Confirm, Cancel và Close đơn đã lưu

**LOCAL VERIFIED** trên laptop ngày 2026-12-14 (Asia/Bangkok). Mã runtime đã chạy `37518953ea651e877b886c8c3b40cc811397029f`. Delta closeout chỉ gồm tài liệu.

## Môi trường và phạm vi

Windows 11 x64 build 26300, Node 26.15.0/npm 11.21.3, Chromium 160.0.8195.19. Caddy dev HTTP 8081 chuyển live Vite ở 5178 và backend ở 5181. Tái sử dụng SQL LocalDB tổng hợp `IMW_IonicTrial` và publication LaptopWinX64 `03f70f882282daaafd5065207a0a6017d27d3df5` đã kiểm chứng ở [IMW-01B](IMW-01B.md). Backend managed PID 25204 từ [IMW-01D](IMW-01D.md).

Actor thử `imw-lifecycle` có kho 1 và quyền Warehouse View/Create/Update/Confirm/Cancel/Close cùng MasterData Read. Reader kho 2 dùng lại từ IMW-01B. Phiếu giao ở ca race được tạo/hủy qua API fixture với quyền phù hợp. UI Ionic cung cấp ba lệnh vòng đời đơn bán, không cung cấp thao tác phiếu giao.

## Kết quả

| Kiểm chứng | Kết quả |
|---|---|
| Typecheck, lint, 112 unit test, hai build Vite, browser regression | Exit 0. Browser fixture 28/28 ở 360/390 CSS px. |
| IMW-ACTION-01 Confirm | Đơn 27 từ Draft revision 1 sang Confirmed revision 2. Backend trả total `17.000000` và giữ `2.125000`. Bản nhập dirty khóa lệnh và đóng hộp xác nhận không gửi. Đơn 28 thiếu tồn giữ Draft revision 1, tổng null và không có reservation. |
| IMW-ACTION-02 Close và delivery | Tạo phiếu giao 8 ngay trước khi Close dispatch. Backend trả `SalesOrderPendingDeliveries`. Retrieve 503 tiếp tục giữ khóa. Sau khi hủy fixture delivery và đọc lại thành công, Close đưa đơn 27 đến revision 3, giải phóng `2.125000`. |
| IMW-ACTION-02 Cancel và conflict | Cancel Draft 29 ra revision 2 mà không tạo reservation. Cancel Confirmed 30 đến revision 3, giải phóng `3.000000`. Đơn 31 giữ revision 2 và quantity `2.000001` sau khi backend từ chối revision cũ. |
| IMW-G05 | Reader không thấy nút ghi và backend trả `AccessDenied`. Actor kho 1 không gửi được lệnh trên đơn thuộc kho 2 với `WarehouseScopeDenied`. |
| IMW-ACTION-03 | Cancel đơn 32 commit ở revision 3 rồi response bị ngắt. Khóa giữ qua rời và quay lại cùng document. Đối chiếu chỉ hiển thị bản hiện hành. Gửi một Cancel. Lệnh Cancel đơn 33 cũng chỉ gửi một lần. ACK được giữ đến sau khi tab khác đăng nhập reader và không tạo success UI ở context mới. |
| Đối chiếu SQL | Claim/Order/Line có Original đúng lượng giữ và Remaining 0 cho Close 27, Cancel 30/32. Released lần lượt `2.125000`, `3.000000`, `4.000000`. Draft bị thiếu tồn và Cancel từ Draft không có slot giữ. Kho 1/sản phẩm 1 giữ OnHand `80.000000`, Reserved `20.000000` từ fixture nền. Ledger vẫn có 4 dòng. |

[Cách chạy bộ tích hợp](../../tests/integration/imw-02/README.md). Các lượt thử đầu đã thực hiện giao dịch fixture nhưng gặp locator trùng do Ionic giữ DOM hoặc bài thử chạy cấp lại dữ liệu trước khi Retrieve kết thúc. Đã scope locator và chờ đúng read. Đơn 26 từ lượt dừng giữa ca được đóng bằng API với revision đã kiểm tra để không còn giữ tồn. Các record tổng hợp được giữ lại để đối chiếu.

Hosted CI và thiết bị thật có trạng thái riêng. Kế tiếp là IMW-03 cho recovery opt-in trên dataset tổng hợp.
