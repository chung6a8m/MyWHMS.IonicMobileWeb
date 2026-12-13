# IMW-01A — Nền tảng Ionic và luồng Draft mô phỏng

**LOCAL VERIFIED** trên laptop Windows ngày 2026-12-14 (Asia/Bangkok). Phạm vi gồm toolchain, build, router, DraftStore trong tab và nghiệp vụ Draft qua dữ liệu tổng hợp. Chỉ thị merge dựa trên laptop được ghi trong [Owner decisions](../decisions/OWNER_DECISIONS.md). Gate và ca chi tiết ở [Acceptance matrix](ACCEPTANCE_MATRIX.md).

## Định danh và môi trường

| Hạng mục | Giá trị |
|---|---|
| Commit triển khai và mã đã chạy | `3676c60b3da5c56614bce85247b4cd66c12eab32`. Delta closeout chỉ gồm tài liệu. |
| OS và toolchain | Windows 11 Home x64 build 26300, Node ZIP Windows x64 `26.15.0` từ release chính thức, npm `11.21.3`. Vite `8.4.2`, Ionic React/router `9.1.0`, React `19.3.1`, React Router `7.18.7`. |
| Node ZIP SHA-256 | `879421a4c4fc4c77a55c8e12ac1e1dadb3c4d4a52292d89d86a853468ba97f53` |
| Lock SHA-256 | `5d4cb7892a89b75516d67a803c61e2dba3be77241938924b29c859d8ed153d3a` |
| Manifest live và demo SHA-256 | Live `02b17b304b314d74a018e29f007de35a3c47a717d835ee6f4664565c24b6c3a1`; demo `6caf0b0030df6e79ce35d588f3790592372e24000ad5fe38eb161017d43a1c0c`. Schema 1, base `/im/`. |
| Browser | Playwright 1.66.0 Chromium đầy đủ 160.0.8195.19 ở 360/390 CSS px. Demo HTTP loopback 5174 và shell live HTTP loopback 5175. |
| Dataset/backend | Fixture tổng hợp của repo với account 101/202. MyWHMS/SQL Server/Caddy chưa chạy ở increment này. |

## Kết quả

| Kiểm chứng | Kết quả |
|---|---|
| IMW-TOOL-01 | `npm ci` và `npm ls --all` exit 0. Kiểm tra metadata chính thức cho bộ pin, bao gồm peer React Router 7.15+ của Ionic 9.1. `npm run typecheck` và `npm run lint` exit 0. |
| Contract, session, DraftStore, mask và save | `npm run test:unit` 26/26. Có Int64 max, dấu phẩy thập phân, độ chính xác, kho/quyền fixture, stale response, validation, double tap, offline, lost ACK và ACK của generation cũ. |
| Build live và demo | Cả hai build exit 0. Đối chiếu manifest, URL asset trong HTML, payload fixture vắng mặt ở live và endpoint test vắng mặt ở cả hai artifact. Bật fixture browser trên production build trả lỗi theo thiết kế. Live hiện trạng thái chưa kết nối và không gửi API. |
| IMW-NAV-01/02/03, IMW-OVERLAY-01/02, IMW-UI-01 | `npm run test:e2e` 26/26. Direct route/reload đúng base, giữ raw input qua Back/Forward, prompt của app, lookup focus/Escape/Back, đóng overlay cả inline lẫn của controller khi đổi account, viewport và vùng chạm. |
| IMW-AUTH-04/05 trong fixture | Hai nhánh cùng account và đổi account ở mỗi viewport trở về đúng document với `pageshow.persisted === true`. Mask đồng bộ có mặt trước suspend và khi restore, 30 frame probe không lộ input cũ ngoài context đã xác minh. |
| Luồng Draft fixture | Lookup cũ chậm không thay keyword hiện hành. Tạo/sửa hai dòng, chuẩn hóa payload và giữ giá trị lớn chính xác, xóa một dòng giữ LineId còn lại, tổng null hiển thị Chưa chốt. Create mất ACK có một commit mô phỏng và khóa còn khi quay lại editor. |

## Review và giới hạn

- Editor dùng một DraftStore immutable theo account/draft cho cả raw input và state của bản nhập. React Hook Form và Zod ở danh sách ứng viên, chưa cần vào graph này.
- Headless shell báo `BackForwardCacheDisabledForDelegate` ở probe kiểm soát. Suite chuyển sang Chromium đầy đủ và kiểm tra restore thật bằng CDP. Nhãn modal Ionic chuyển sang `aria-label` vì dialog role nằm trong shadow DOM. Sau invalidation, overlay cũ bị ẩn đồng bộ, đánh dấu không tái hiển thị và được dismiss.
- Vite báo chunk Ionic lớn hơn 500 kB sau minify. Hai build thành công, kích thước bundle theo output build; thời gian tải mạng thiết bị chưa đo.
- CI PR/main và điện thoại thật giữ trạng thái riêng. Local closeout áp dụng theo OWN-IMW-06. Xem kết quả CI và merge SHA trên PR. Kế tiếp là IMW-01B cho phiên, đọc live và Caddy dev.
