# IMW-04 — Pilot trên laptop

**LOCAL VERIFIED** ngày 2026-12-14 (Asia/Bangkok). Pilot chạy cùng origin trên loopback với dữ liệu tổng hợp. Codex vận hành trên laptop của Owner. [Phạm vi được giao theo OWN-IMW-07](../decisions/OWNER_DECISIONS.md#1-quyết-định-được-giao-trong-phiên-này).

## Môi trường và bản phát hành

| Hạng mục | Định danh |
|---|---|
| Mã kiểm chứng | `17eb7196f73b41ebcb318884f9ebd71d60462344` |
| Mã client đang phục vụ | `13173865a29b8a7c5cf5792ea7adfaeaded65079` của IMW-03. IMW-04 bổ sung harness và quy trình vận hành. |
| Artifact thử opt-in | Build `190d05716e092481b5fe31e02cb8b1687d69569d0afd7db648d536da151ca361`, manifest SHA-256 `8ac480428d01b17ad88dd48c3ef86f27d3247be6667b7a8cb50fad353aa83b9d`. |
| Artifact rollback mặc định tắt | Build `86fdc467d532af52c48567e68ea6b4b1b2b297d9cbce756170dec1e42791004c`, manifest SHA-256 `c93a5b9cd00b20f351a350590ff34053400ce5409ad0b7fa0789beeaa7a7f9e2`. |
| Backend | MyWHMS `03f70f882282daaafd5065207a0a6017d27d3df5`, `mobile-v1`, `LaptopWinX64` framework-dependent, .NET 10.0.16. Publication `b141864d58d242ecafc13fb874773b27`, manifest SHA-256 `2addc0f5569889300bb504123274d663df9d9fdafc3cdbce5b1360b3bb007190`, DLL SHA-256 `52edbc3b42d1e8e2584a1dfde965ffcced5e75e701cde281eca1677592844503`. Listener trực tiếp PID `22428` ở cổng 5181 có forwarded headers. |
| Host và proxy | Windows 11 Home x64 build 26300, PowerShell 7.7.0, Node 26.15.0/npm 11.21.3, Caddy 2.11.2. Hai listener tĩnh dùng chung `.local/imw-04-pilot` tại `http://127.0.0.1:8091` và `https://127.0.0.1:8445`. |
| TLS | CA của Caddy lưu riêng, fingerprint SHA-256 `3C:9D:D0:E3:D1:A0:6E:5A:6B:B8:A1:2E:3D:9F:C6:8A:EB:CA:38:AB:56:C1:B1:97:19:1E:56:72:E1:64:D9:50`. Node xác minh chuỗi TLS và địa chỉ IP, Chromium pin SPKI của leaf cho tiến trình thử. CA thử nằm ngoài trust store hệ thống. |
| Dữ liệu và quyền | LocalDB instance/database `IMW_IonicTrial`, generation `f39a60ddafae4d219bfe88b7fa59f48e`. Writer `demo-kho-tong` đọc đơn 13 kho 1 và có quyền tạo/sửa Draft của kho. Reader `imw-reader` đọc đơn 4 kho 2, chỉ có quyền xem kho và đọc danh mục. |

## Kết quả

| Ca | Bằng chứng |
|---|---|
| G02/G08/G09, Chromium 160.0.8195.19 | PASS ở HTTP 360 × 844 và HTTPS 390 × 844 CSS px. Deep link giữ query qua MVC login, bootstrap trả đúng account/warehouse và read POST mang CSRF cùng header expected-account. Cookie auth HttpOnly, cả auth và CSRF SameSite=Lax, bật Secure ở HTTPS. Hai origin trả cùng marker build; HTML có `no-store`. |
| G05/G11, Chromium | PASS khi reader thay tài khoản ở tab thứ hai. Backend từ chối reader kho 2 đọc đơn kho 1 với `DocumentUnavailable`. UI ẩn thao tác ghi và loại overlay, bản nhập và điều khiển restore của tài khoản cũ sau khi quay lại tab. |
| G08/G11/G12, Chromium | PASS cho bố cục không tràn ngang, đích chạm thêm dòng tối thiểu 44 CSS px, `inputmode=decimal`, focus qua overlay và Escape, Back/Forward cùng tài liệu, và nhập `0,` bằng bàn phím. Sau reload, chuỗi thô chỉ xuất hiện khi chọn khôi phục. |
| WebKit 27.2 trên Windows | PASS smoke HTTP ở 390 × 844 CSS px cho đăng nhập thật, đọc đơn của reader và giao diện chỉ xem. |
| G10, rollback qua HTTPS | PASS cho opt-in → mặc định tắt → opt-in. Khi marker đổi, tab cũ giữ `0,` và khóa Save. Tab mới ở release mặc định tắt không hiển thị khôi phục. Một asset hash từ mỗi release trả bytes khớp SHA-256 và cache `immutable`. Khi bật lại opt-in, tab cũ giữ nguyên document; reload và chọn restore giữ `0,`. |
| Dữ liệu và regression | Harness Chromium, WebKit và rollback ghi nhận 0 POST ghi nghiệp vụ. Đối chiếu SQL giữ 43 đơn và 4 dòng ledger. Typecheck, ESLint và 122/122 unit test exit 0 ở mã kiểm chứng. |

[Cách chạy lại và rollback](../../tests/integration/imw-04/README.md). Hai artifact giữ nguyên định danh kiểm chứng tại [IMW-03](IMW-03.md). Ca routing, MIME, SPA fallback đầy đủ và restart giữ dữ liệu dùng bằng chứng gốc của [IMW-01D](IMW-01D.md). Bằng chứng bfcache Chromium fixture giữ SHA tại [IMW-01A](IMW-01A.md). Bằng chứng giao dịch vòng đời giữ SHA và dữ liệu tại [IMW-02](IMW-02.md).

## Phạm vi sau closeout

Android Chrome và iOS Safari trên thiết bị thật, gồm `IMW-DEVICE-01` và `IMW-DEVICE-02`, giữ **NOT_VERIFIED**. Phạm vi này gồm trust CA trên thiết bị, bàn phím OS, safe area, điều hướng hệ thống, bfcache/background và giới hạn storage trên thiết bị. Chế độ recovery mặc định tắt. Pilot bật recovery riêng cho dữ liệu tổng hợp. Hai listener Caddy và host MyWHMS của pilot đã dừng; LocalDB, hai artifact, CA thử và log kiểm chứng cục bộ được giữ để mở lại. Hosted CI có trạng thái riêng theo run/SHA theo OWN-IMW-06.
