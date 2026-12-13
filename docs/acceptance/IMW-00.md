# IMW-00 — Khởi tạo bộ tài liệu triển khai

Ngày thực hiện: **2026-12-14 (Asia/Bangkok)**. Phạm vi: **DOCUMENTED**; không có runtime client hoặc laptop qualification trong increment này.

## 1. Authorization và đầu ra

Owner yêu cầu kế thừa bộ khung từ MyWHMS.MobileWeb, xây repo chính MyWHMS.IonicMobileWeb, đổi sang Ionic React + React Router, Node 26 phù hợp laptop, nâng backend baseline và ưu tiên LaptopWinX64; soạn đầy đủ hồ sơ và commit vào repo chính. Chỉ thị đó là authorization cho công việc tài liệu và commit hiện tại, không phải nghiệm thu chức năng chưa được triển khai.

Repo đích được kiểm tra ở đầu phiên là trống, default branch dự kiến main. Hồ sơ gồm README/AGENTS, mục lục, decisions, architecture, product spec, API/session/Ionic/dependencies, backend baseline, development/deployment/testing, roadmap, acceptance matrix/template, inheritance map và plan IMW-01A. Các file editor/git/node pin và PR template phục vụ triển khai kế tiếp.

Repo chưa có package.json/lockfile, app source, Caddy launcher, tests hoặc workflow runtime. Các ví dụ command tương lai được gắn increment rõ; không khẳng định npm scripts đã chạy được.

## 2. Nguồn và identities đã đối chiếu

| Nguồn | Identity / ý nghĩa |
|---|---|
| Khung MobileWeb | `d88e96b61aad551fbcf353a8b5f77e2e91f085bc`, main tại thời điểm khảo sát; [Deployment gốc][source] và docs liên quan |
| Backend mới | `03f70f882282daaafd5065207a0a6017d27d3df5`, main; [baseline và CI upstream](../engineering/BACKEND_BASELINE.md) |
| API | mobile-v1 đã có; controller/DTO/session source tại backend SHA trên |
| Node ứng viên | 26.15.0 LTS / npm 11.21.3 theo release/tag chính thức; chưa runtime qualification ở laptop |
| UI/router ứng viên | Ionic 9.1.0 / React Router7.18.7; peer metadata được đối chiếu; [Dependencies](../engineering/DEPENDENCIES.md) |
| Backend laptop | Script BuildProfile LaptopWinX64: Release, win-x64, SelfContained=false; backend Node 24.23 riêng; CI Default |

Bằng chứng backend Foundation/G-VENDOR có 4/4 jobs success tại baseline là upstream evidence, không là execution Ionic. Các closeout MW-* cũ giữ original source/runtime SHA và không được đổi thành IMW-*.

## 3. Review và chỉnh sửa trong quá trình lập hồ sơ

| Điểm review | Điều chỉnh đã ghi trong spec |
|---|---|
| React Router version | Chọn version 7 nằm trong peer range Ionic 9; không dùng latest tùy ý |
| Dirty navigation | Không dựa vào useBlocker data-router trong IonReactRouter; DraftStore cấp app giữ input qua Back/Forward |
| Ionic cache/overlay | Boundary che dữ liệu, đóng overlays, reset outlet và bỏ response cũ |
| Bfcache | Mask đồng bộ trước suspend, kiểm chứng actual pageshow.persisted; không bảo đảm OS snapshots |
| Raw input | Giữ cả chuỗi lỗi/đang nhập dở; validation chỉ quyết định payload |
| Modal accessibility | Ghi aria-label cho dialog Ionic 9 và ca accessible name |
| MVC session notification | Channel MyWHMS.Session dùng chuỗi changed; không payload object riêng |
| Inactive account | Phân biệt Login InactivatedAccount với protected API AccountInactive/NotLoggedIn |
| Backend publication | Dùng BuildProfile của runner; không invent .pubxml hoặc tham số Start-Dev |
| HTTPS | Trial launcher lọc env; cần host config và actual cookie/scheme qualification riêng |
| Static Ionic assets | Không giữ whitelist JS/CSS cũ khi app thực tế cần icon/font/ảnh khác |

Đã có review độc lập về dependency/routing và backend/contract, sửa các điểm cụ thể trên; đây là document/source review, không là review runtime code chưa tồn tại.

## 4. Kiểm tra tài liệu

| Check | Kết quả |
|---|---|
| Đối chiếu chỉ thị người dùng với decision register/spec/plan | REVIEWED |
| Đọc source cố định, version metadata và command parameters | REVIEWED |
| Review chéo các điểm Ionic và backend | REVIEWED; findings đã cập nhật |
| Liên kết nội bộ/reference, path nguồn immutable | PASS: 124 lượt link nội bộ hợp lệ, 40 source-file paths duy nhất khớp Git trees đã pin; không có lỗi |
| Encoding, newline, whitespace và staged file diff | PASS: 25 files (21 Markdown), UTF-8/LF và newline cuối; git diff --cached --check không lỗi |

Kết quả document checks áp dụng cây tài liệu được kiểm tra trước commit. Git history định danh bản đã phát hành; commit/tree remote được đối chiếu khi bàn giao trong phiên khởi tạo. Không tạo một runtime tested SHA giả cho hồ sơ và không tự nhúng SHA của chính commit trước khi commit được tạo. Các ví dụ PowerShell/Caddy/TypeScript được review against source, chưa thực thi trong increment này.

## 5. Các phần chưa kiểm chứng

- Install/build/test client Ionic với Node 26 trên Windows Owner hoặc hosted CI: **NOT_VERIFIED**.
- Cặp runtime Ionic/backend mới, API writes/CSRF, Caddy HTTP/HTTPS và profile LaptopWinX64 với client mới: **NOT_VERIFIED**.
- Thiết bị Android/iOS, keyboard/safe area, CA trust, bfcache trên browser thật, target host và production: **NOT_VERIFIED**.
- IndexedDB recovery/PWA/offline/native: **chưa triển khai**; phạm vi tương lai cần giao việc tương ứng.

Không chạy lại backend publish/SQL suite chỉ cho tài liệu; giữ evidence đã có ở provenance gốc. Các trạng thái này không chặn commit IMW-00 và không được nâng thành PASS vì tài liệu đầy đủ.

## 6. Handoff

Bước đầu triển khai là [IMW-01A foundation plan](../superpowers/plans/2026-12-14-ionic-foundation.md): dependency qualification, shell Ionic, mock Draft workflow, session/draft ownership và CI frontend. Sau đó IMW-01B/C/D lần lượt live read, safe Draft writes và static laptop trial. [Roadmap](../roadmap/ROADMAP.md) và [acceptance](ACCEPTANCE_MATRIX.md) quản lý trạng thái.

[source]: https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/docs/engineering/DEPLOYMENT.md
