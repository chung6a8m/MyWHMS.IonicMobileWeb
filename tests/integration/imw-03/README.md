# Kiểm chứng khôi phục IndexedDB trên laptop

Chạy Chromium đầy đủ với Node/npm đã pin. Dùng cùng publication MyWHMS, Caddy và LocalDB tổng hợp từ [IMW-01B](../imw-01b/README.md). Vite live chạy riêng với `VITE_IMW_DRAFT_RECOVERY=true`. Caddy mặc định HTTP loopback `http://127.0.0.1:8081`, có thể chọn origin loopback khác bằng `IMW01B_HTTP_ORIGIN`.

Nạp mật khẩu thử vào `IMW01B_WRITER_PASSWORD`, `IMW01B_ADMIN_PASSWORD` và `IMW02_OPERATOR_PASSWORD` từ nguồn bí mật cục bộ. Để kiểm tra chủ bản nhập, có thể cấp `IMW03_OTHER_WRITER_PASSWORD` cho tài khoản khác đã được cấp quyền tạo Draft ở kho khác. Tên mặc định `demo-kho-ban` có thể đổi qua `IMW03_OTHER_WRITER_USER`. Nếu dùng reader thì cấp `IMW01B_READER_PASSWORD` và tên tùy chọn `IMW01B_READER_USER`. Đổi tên writer, admin và operator lifecycle qua `IMW01B_WRITER_USER`, `IMW01B_ADMIN_USER` và `IMW02_OPERATOR_USER`.

```powershell
npm run test:integration:draft-recovery
```

Runner dùng browser context mới cho mỗi nhóm ca. Ca thu hồi kho dùng đúng grant tổng hợp của writer rồi cấp lại trong `finally`. Ca TTL sửa `expiresAt` của snapshot tổng hợp đang kiểm tra. Ca lỗi storage chỉ tiêm lỗi trong Chromium vào ghi marker hoặc ghi tombstone. Ca mất ACK thực hiện Create thật rồi chặn phản hồi sau commit. Đối chiếu output ID/revision sau lượt chạy và giữ chứng từ để kiểm tra. Mật khẩu, cookie và token không được in ra.

Có thể chạy riêng `owner`, `revision`, `scope`, `expiry`, `two-tabs`, `pending-failure`, `schema-failure`, `lost-ack`, `update-reconcile`, `lifecycle-reconcile` hoặc `cleanup-failure` để điều tra lỗi. Ca hai tab giữ hai document hiển thị qua một test hook trình duyệt để hai lần sửa thật đi vào IndexedDB. Khi chuyển sang Vite live với cờ bị bỏ, chạy ca mặc định riêng.

```powershell
npm run test:integration:draft-recovery -- flag-off
```

Kết quả thuộc profile Chromium laptop với dữ liệu tổng hợp. Hành vi xóa toàn bộ site data, ngừng tiến trình hệ điều hành khi đang ghi hoặc retention production có phạm vi kiểm chứng riêng.
