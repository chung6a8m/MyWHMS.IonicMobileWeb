# Mục lục triển khai IonicMobileWeb

Ngày lập: **2026-12-14 (Asia/Bangkok)**. **IMW-00: DOCUMENTED**. **IMW-01A đến IMW-04: LOCAL VERIFIED** trên laptop. Xem roadmap và receipt để biết phạm vi được kiểm chứng ở mỗi increment.

## Hồ sơ nền tảng

| Tài liệu | Dùng khi nào |
|---|---|
| [Owner decisions](decisions/OWNER_DECISIONS.md) | Xác định quyết định đã được giao, mặc định kỹ thuật và phạm vi cần chốt sau |
| [Inheritance map](engineering/INHERITANCE_MAP.md) | Truy nguồn MobileWeb, nội dung kế thừa/thay thế, giới hạn tái sử dụng bằng chứng |
| [Architecture](architecture/ARCHITECTURE.md) | Ranh giới repo/UI/backend, topology cùng origin và cấu trúc source dự kiến |
| [Mobile Sales MVP](product/MOBILE_SALES_MVP.md) | Luồng nghiệp vụ, field được hỗ trợ, hành vi UI và điều kiện chỉ đọc |
| [Ionic routing and UI](engineering/IONIC_ROUTING_AND_UI.md) | IonPage/outlet, cached pages, navigation, modal, form, focus, keyboard |
| [Dependencies](engineering/DEPENDENCIES.md) | Node 26, Ionic/React Router compatibility, pinning, upgrade và qualification |

## Phát triển và triển khai

| Tài liệu | Dùng khi nào |
|---|---|
| [Backend baseline](engineering/BACKEND_BASELINE.md) | SHA hiện tại, mobile-v1, BuildProfile LaptopWinX64, Node backend riêng |
| [API contract](engineering/API_CONTRACT.md) | DTO, endpoint, precision, permission, ACK và error taxonomy |
| [Session and drafts](engineering/SESSION_AND_DRAFTS.md) | Account generation, CSRF, draft ownership, mất ACK và khôi phục |
| [Development workflow](engineering/DEVELOPMENT_WORKFLOW.md) | Vòng lặp mock/live/trial trên Windows, npm script tương lai, kiểm chứng theo ảnh hưởng |
| [Deployment](engineering/DEPLOYMENT.md) | Caddy `/im/`, cùng origin, HTTPS, manifest, phát hành/rollback và stop/reopen |
| [Testing and CI](engineering/TESTING_CI_POLICY.md) | Gate phù hợp từng loại thay đổi, CI dự kiến, tính đúng của evidence |

## Triển khai theo increment

| Tài liệu | Nội dung |
|---|---|
| [Roadmap](roadmap/ROADMAP.md) | IMW-00, IMW-01A/B/C/D, IMW-02/03/04 và phụ thuộc |
| [Acceptance matrix](acceptance/ACCEPTANCE_MATRIX.md) | Ca chấp nhận, mức bằng chứng và trạng thái |
| [IMW-01A implementation plan](superpowers/plans/2026-12-14-ionic-foundation.md) | Task/file/interface/check cho foundation, mock và Ionic lifecycle |
| [IMW-00 receipt](acceptance/IMW-00.md) | Phạm vi tài liệu, kiểm tra đã chạy và phần chưa kiểm chứng |
| [IMW-01A receipt](acceptance/IMW-01A.md) | Toolchain Windows, artifacts live/demo, mock Draft, Chromium và bfcache |
| [IMW-01B receipt](acceptance/IMW-01B.md) | Phiên và đọc live qua Caddy HTTP/HTTPS, backend LaptopWinX64 và quyền kho |
| [IMW-01C receipt](acceptance/IMW-01C.md) | Lưu Draft thật, reauthentication, revision conflict, mất ACK và SQL |
| [IMW-01D receipt](acceptance/IMW-01D.md) | Artifact tĩnh, Caddy trial, activate, rollback và mở lại Draft đã lưu |
| [IMW-02 receipt](acceptance/IMW-02.md) | Confirm/Cancel/Close trên backend, giữ hàng, phiếu giao, quyền kho và mất ACK |
| [IMW-03 receipt](acceptance/IMW-03.md) | Khôi phục opt-in bằng IndexedDB, cùng owner/kho, 24 giờ, nhiều tab và khóa chưa rõ |
| [IMW-04 receipt](acceptance/IMW-04.md) | Pilot laptop HTTP/HTTPS, quyền, Chromium/WebKit và rollback; thiết bị thật giữ NOT_VERIFIED |
| [Evidence template](acceptance/EVIDENCE_TEMPLATE.md) | Mẫu receipt cho increment tương lai; không điền PASS trước khi chạy |

## Cách đọc trạng thái và nguồn

`DOCUMENTED` nghĩa là đã ghi đặc tả/kế hoạch. `PLANNED` chưa thực hiện. `NOT_VERIFIED` chưa có bằng chứng ở môi trường nêu ra; `BLOCKED` phải ghi nguyên nhân cụ thể. `PASS` chỉ áp dụng cho command/case thực tế với SHA và environment tương ứng. `OWNER_ACCEPTED` cần chỉ thị nghiệm thu riêng, không suy từ việc người dùng yêu cầu lập tài liệu.

Nguồn kế thừa cố định: [MobileWeb `d88e96b61aad551fbcf353a8b5f77e2e91f085bc`](https://github.com/chung6a8m/MyWHMS.MobileWeb/tree/d88e96b61aad551fbcf353a8b5f77e2e91f085bc). Backend mới: [MyWHMS `03f70f882282daaafd5065207a0a6017d27d3df5`](https://github.com/chung6a8m/MyWHMS/tree/03f70f882282daaafd5065207a0a6017d27d3df5). Không dùng chữ “hiện tại” để tự động theo một nhánh đang thay đổi: nâng baseline bằng delta review và kiểm chứng có phạm vi.
