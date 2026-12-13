# MyWHMS.IonicMobileWeb

Client mobile web độc lập của [MyWHMS](https://github.com/chung6a8m/MyWHMS), dùng **Ionic React + React Router + TypeScript + Vite**, giữ **TanStack Query** cho dữ liệu server. Repo, build và artifact riêng; **Caddy cung cấp cùng origin** với backend.

## Trạng thái hiện tại

**IMW-01A** cung cấp ứng dụng mẫu Ionic, lockfile và workflow frontend. Dùng Node **26.15.0** và npm **11.21.3** để chạy trên laptop:

```powershell
npm ci
npm run dev:demo
```

Mở [http://127.0.0.1:5174/im/](http://127.0.0.1:5174/im/). Chế độ demo dùng dữ liệu tổng hợp trong bộ nhớ. Từ IMW-01B, `npm run dev` dùng bootstrap và API đọc cùng origin khi truy cập qua Caddy. [Hướng dẫn kiểm chứng live](tests/integration/imw-01b/README.md).

IMW-01C bổ sung Create/Update Draft thật, giữ bản nhập qua xác thực lại trong tab và khóa gửi khi mất ACK. [Hồ sơ IMW-01C LOCAL VERIFIED](docs/acceptance/IMW-01C.md).

IMW-01D cung cấp `npm run build:trial` và `npm run trial` cho phát hành tĩnh trên laptop. [Chạy trial và kiểm tra rollback](tests/integration/imw-01d/README.md).

Recovery sau reload mặc định tắt. Khi chạy trial với dữ liệu tổng hợp, bật `VITE_IMW_DRAFT_RECOVERY=true` để thử recovery IndexedDB 24 giờ. [Phạm vi IMW-03 LOCAL VERIFIED](docs/acceptance/IMW-03.md).

Pilot IMW-04 trên laptop kiểm chứng Caddy tĩnh HTTP/HTTPS và rollback giữa hai release. Android Chrome và iOS Safari trên thiết bị thật giữ `NOT_VERIFIED`. [Hồ sơ pilot](docs/acceptance/IMW-04.md) · [Cách chạy lại](tests/integration/imw-04/README.md).

Đã kế thừa và biên soạn lại bộ hồ sơ từ [MyWHMS.MobileWeb tại `d88e96b6`](https://github.com/chung6a8m/MyWHMS.MobileWeb/tree/d88e96b61aad551fbcf353a8b5f77e2e91f085bc), bắt đầu từ [DEPLOYMENT.md](https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/docs/engineering/DEPLOYMENT.md). Kết quả nghiệm thu của client cũ là tài liệu tham khảo, không phải bằng chứng runtime của client mới.

## Baseline và các thay đổi chính

| Hạng mục | Quy định trong repo này |
|---|---|
| UI và routing | Ionic React qua `@ionic/react`, `@ionic/react-router`; React Router. Loại bỏ Ant Design Mobile và TanStack Router khỏi stack mới. |
| Node frontend | **26.15.0 LTS**, npm **11.21.3**. `.node-version` và `package.json` ghi pin dùng khi chạy `npm ci`. |
| Backend hiện tại | MyWHMS `main` **`03f70f882282daaafd5065207a0a6017d27d3df5`**, hợp đồng **`mobile-v1`** đã có. |
| Publish backend trên laptop | Ưu tiên script **`-BuildProfile LaptopWinX64`**: Release, `win-x64`, `SelfContained=false`. CI backend tiếp tục **Default**. |
| Node backend | Giữ **24.23.0 / npm 11.21.3** theo baseline backend; dùng terminal/toolchain riêng hoặc `Initialize-Dev.ps1 -NodeDirectory`. |
| Đường dẫn | Mặc định kỹ thuật **`/im/`**, router `basename="/im"`; client cũ có thể giữ `/m/`. API và login vẫn ở URL gốc của backend. |
| Mẫu đầu tiên | Tra cứu, tạo/sửa/lưu/mở lại đơn bán Draft, dữ liệu tổng hợp; các bước live và trial tĩnh có gate riêng. |

Chi tiết phiên bản và nguồn: [Dependencies](docs/engineering/DEPENDENCIES.md). Backend, lệnh chính xác và giới hạn bằng chứng: [Backend baseline](docs/engineering/BACKEND_BASELINE.md).

## Đọc để triển khai

1. [Mục lục](docs/INDEX.md) và [quyết định/phạm vi](docs/decisions/OWNER_DECISIONS.md).
2. [Kiến trúc](docs/architecture/ARCHITECTURE.md), [màn mẫu bán hàng](docs/product/MOBILE_SALES_MVP.md), [routing và lifecycle Ionic](docs/engineering/IONIC_ROUTING_AND_UI.md).
3. [API](docs/engineering/API_CONTRACT.md), [phiên và bảo toàn bản nhập](docs/engineering/SESSION_AND_DRAFTS.md).
4. [Dev trên laptop](docs/engineering/DEVELOPMENT_WORKFLOW.md), [Caddy và phát hành](docs/engineering/DEPLOYMENT.md), [kiểm chứng/CI](docs/engineering/TESTING_CI_POLICY.md).
5. [Roadmap](docs/roadmap/ROADMAP.md), [ma trận nghiệm thu](docs/acceptance/ACCEPTANCE_MATRIX.md), [kế hoạch IMW-01A](docs/superpowers/plans/2026-12-14-ionic-foundation.md).

[Hồ sơ IMW-00](docs/acceptance/IMW-00.md) ghi kiểm tra tài liệu. [Hồ sơ IMW-01A LOCAL VERIFIED](docs/acceptance/IMW-01A.md) ghi các ca fixture trên laptop. [Bản đồ kế thừa](docs/engineering/INHERITANCE_MAP.md) giúp xác định nội dung giữ lại, thay thế và phải kiểm chứng lại.
