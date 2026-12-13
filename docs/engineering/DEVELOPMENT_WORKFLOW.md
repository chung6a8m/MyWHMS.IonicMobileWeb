# Quy trình phát triển trên Windows laptop

Hồ sơ IMW-00 ngày **2026-12-14**. Chưa có source runtime, package scripts hoặc CI của Ionic. Các lệnh frontend trong tài liệu là giao diện cần tạo ở increment tương ứng, không phải quickstart có thể chạy ngay hôm nay.

## 1. Tổ chức công việc vừa với laptop

Dùng một checkout frontend và backend phù hợp đang có, một dependency tree frontend, một workspace trial đã biết. Một coordinator điều phối build/publish, SQL và browser suite nặng; công việc đọc/spec/review có thể làm song song. Không tạo một backend, database hoặc node_modules cho từng agent.

| Mức | Tiến trình | Mục đích | Giới hạn bằng chứng |
|---|---|---|---|
| Mock UI | Vite + browser | Layout, Ionic routing, form và lỗi fixture | Không chứng minh auth/API/SQL thật |
| Live dev | MyWHMS + LocalDB hiện có + Vite + Caddy | Đọc/ghi thật, cùng origin, HMR | HTTP và HTTPS là hai profile phải ghi riêng |
| Static trial | MyWHMS + LocalDB + Caddy + artifact | Deep link, publish, rollback, stop/reopen | Không cần Vite; chưa tự chứng minh device/production |

Không bắt buộc Docker/WSL/native SDK để dùng Ionic web. Chưa có số đo RAM/disk/thời gian của client mới; không cam kết một ngân sách hiệu năng chưa đo. Ghi thời gian/dung lượng ở qualification đầu, cải tiến nếu có vấn đề thực tế.

## 2. Preflight toolchain

Frontend dùng **Node 26.15.0 / npm 11.21.3**, backend giữ **Node 24.23.0 / npm 11.21.3**, .NET SDK 10.0.405. [Dependencies](DEPENDENCIES.md) hướng dẫn terminal riêng; [Backend baseline](BACKEND_BASELINE.md) mô tả runtime 10.0.16 và script BuildProfile.

Kiểm tra `node --version`, `npm --version`, đường dẫn thực tế và lock hash trước clean install; trên Windows có thể dùng `Get-Command node,npm`. Chỉ `npm ci` khi đã có package/lock và dependency install chưa phù hợp. Không chạy install lại sau mỗi chỉnh sửa JSX.

Backend đã đúng baseline/profile và đang chạy thì tái sử dụng. Khi cần publish mới trên laptop, dùng **`-BuildProfile LaptopWinX64`** với runner được hỗ trợ; CI backend vẫn **Default**. `Start-Dev.ps1` chỉ mở publication đã chọn. Một source checkout mới không đổi runtime mà client đang gọi.

## 3. Hợp đồng npm scripts cần hiện thực

| Lệnh | Increment | Hành vi cần có |
|---|---|---|
| `npm ci` | IMW-01A | Cài đúng lockfile và engines; không force peers |
| `npm run dev:demo` | IMW-01A | Vite fixture tại `http://127.0.0.1:5174/im/`, mock có nhãn |
| `npm run dev` | IMW-01A/B | Live mode tại `/im/`; chưa có adapter/backend thì hiện chưa kết nối, không fallback fixture |
| `npm run typecheck` | IMW-01A | TypeScript strict, không emit |
| `npm run lint` | IMW-01A | Lỗi có ý nghĩa, import/hooks rules |
| `npm run test:unit` | IMW-01A | Vitest logic, contract, form/session/safe write state |
| `npm run test:e2e` | IMW-01A | Playwright demo/mock, routing/Ionic/form |
| `npm run test:e2e:contract` | IMW-01B | Live adapter trong browser với response fixture; ghi rõ không backend thật |
| `npm run test:integration` | IMW-01B/C | Harness backend thật + Caddy, profile/dataset được chỉ định; từ chối production không được giao |
| `npm run build:demo` | IMW-01A | `dist-demo`, mock được đánh nhãn và manifest mode demo |
| `npm run build` | IMW-01A/D | `dist`, live; manifest release đầy đủ ở IMW-01D |
| `npm run trial -- activate ...` | IMW-01D | Validate artifact/provenance, stage, đổi HTML có kiểm soát |
| `npm run trial -- serve ...` | IMW-01D | Validate Caddy/backend/artifact rồi foreground loopback |

Mode dùng Vite `--mode demo` / `--mode live` và env được kiểm soát; không đặt env bằng cú pháp chỉ chạy trên Unix trong package scripts. Mọi `VITE_*` là dữ liệu công khai. Không secret/password/connection string ở frontend.

## 4. Vòng dev khi IMW-01A đã có

Chọn Node 26 trong terminal frontend, `npm ci` một lần nếu cần, rồi `npm run dev:demo`. HMR phục vụ thay đổi UI. Trước PR chạy typecheck/lint và những ca hành vi bị ảnh hưởng; khi đổi dependencies/build/router chạy build và browser smoke tương ứng.

Playwright cần browser phù hợp version đã pin; `npm exec -- playwright install --only-shell chromium` là bước chuẩn bị dự kiến, không cài lại ở mọi lần test. Chạy suites chia sẻ server/cổng theo thứ tự, tránh nhiều browser nặng cạnh tranh laptop. Giữ mock label và không nhận password thật trong scenario selector.

## 5. Live dev khi IMW-01B đã có

1. Đọc [Backend baseline](BACKEND_BASELINE.md), xác nhận source/provenance/BuildProfile của runtime được chọn. Dùng `Get-DevStatus.ps1` với workspace hiện hữu; chỉ chuẩn bị/cập nhật nếu artifact thiếu hoặc không tương thích.
2. Khởi động MyWHMS bằng Start-Dev với workspace, lấy cổng thực tế. Backend dùng Node 24 khi preparation; frontend vẫn Node 26.
3. Chạy `npm run dev` trên loopback 5174 với `strictPort`. Caddy cùng origin proxy `/im` và `/im/*` sang Vite, phần backend giữ path.
4. Mở `/im/` qua Caddy, đăng nhập MVC, kiểm tra bootstrap/CSRF/account/kho. Không mở Vite trực tiếp rồi gọi backend khác origin để thay bằng chứng profile chuẩn.
5. Ghi command, client SHA, backend runtime SHA/profile, browser và origin. HTTPS có host configuration riêng; không giả định biến env qua được trial launcher.

[Deployment](DEPLOYMENT.md) có config dự kiến và routing matrix. Nếu đang chạy MobileWeb ở Caddy 8080, bổ sung nhánh `/im/` vào cấu hình hiện hữu có review hoặc dùng cổng riêng 8081; không mở Caddy thứ hai tranh cổng. Không bắt buộc chạy hai client cùng lúc.

## 6. Static trial khi IMW-01D đã có

Build live từ checkout sạch hoặc dùng artifact CI đúng SHA, kiểm tra manifest và backend publication. Activate vào thư mục trial riêng của Ionic; giữ `/m/` và artifact MobileWeb hiện hữu. Dừng Vite, chạy Caddy static và backend. Lưu một Draft tổng hợp, ghi ID/revision, stop/reopen cùng workspace để Retrieve lại; không reset dữ liệu.

Đổi release/rollback giữ assets cũ cho tab đang mở và không reload form tự động. Không xóa toàn bộ releases/cache để tiết kiệm disk trong lúc đang cần rollback hoặc evidence. Publication `win-x64`, framework-dependent cần shared runtime đúng pin; không gọi đó là artifact Linux/production đã được qualification.

## 7. Branch, PR và bằng chứng

Initial IMW-00 được giao commit hồ sơ vào repo chính. Các increment tiếp theo dùng một branch/PR rõ phạm vi và cập nhật receipt, roadmap, AGENTS theo sự thật. Chỉ merge/deploy khi task cho phép; không tự thêm vòng hỏi cho chỉnh sửa thông thường đã được giao.

Trước kiểm chứng, ghi impact plan: delta, candidate SHA, gate áp dụng, môi trường, evidence kế thừa và lý do. Sau kiểm chứng, ghi tested SHA thật, kết quả, lỗi, giới hạn. Docs-only delta sau runtime test được ghi tường minh; không sửa tested SHA cũ thành HEAD mới. CI/Owner acceptance/real device không thay nhau.

Chi tiết ở [Testing policy](TESTING_CI_POLICY.md), [Acceptance matrix](../acceptance/ACCEPTANCE_MATRIX.md) và [Evidence template](../acceptance/EVIDENCE_TEMPLATE.md).

## 8. Dung lượng và thu dọn

Giữ cache tải package hữu ích; không commit node_modules, dist, raw logs hoặc SQL data. Evidence tối thiểu gồm manifest/hash/command/output tổng hợp và trace cần giải thích lỗi, không phải ZIP toàn máy. Thu dọn chỉ outputs được xác định thuộc task; bảo toàn trial DB, backup, credential ngoài source, accepted evidence và release rollback. Không chạy lại toàn bộ qualification SQL/backend lịch sử để xác nhận một nhãn UI đổi.

## Nguồn

- [Workflow MobileWeb đã kế thừa](https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/docs/engineering/DEVELOPMENT_WORKFLOW.md).
- [Backend laptop workflow](https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/docs/engineering/LAPTOP_WORKFLOW.md).
- [Backend incremental requalification](https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/docs/engineering/INCREMENTAL_REQUALIFICATION.md).
