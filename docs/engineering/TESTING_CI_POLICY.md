# Chính sách kiểm chứng và CI

Ngày lập **2026-12-14**. Đây là chính sách cho các increment kế tiếp; IMW-00 chưa có workflow CI hoặc runtime tests. [Acceptance matrix](../acceptance/ACCEPTANCE_MATRIX.md) là danh sách gate/case; tài liệu này quy định cách chọn và diễn giải bằng chứng.

## 1. Mức bằng chứng

| Mức | Chứng minh | Không thay thế |
|---|---|---|
| Document/source review | Nội dung, source trace, link, consistency | Execution hoặc khả năng chạy trên laptop |
| Unit/contract fixture | Hành vi logic/parser/state với input cụ thể | Cookie/SQL/Caddy thật, Shadow DOM/keyboard |
| Browser với mock/HTTP fixture | Bundle, Ionic navigation, focus/overlay, controlled errors | Integration backend thật |
| Live integration | Cặp client/backend, session/scope/writes trên dataset/origin cụ thể | Thiết bị/host chưa chạy |
| Windows laptop | Toolchain/publication/profile thực trên laptop | Hosted CI hoặc thiết bị điện thoại |
| Hosted CI | Workflow/jobs ở đúng SHA/môi trường runner | Owner acceptance, dữ liệu production, laptop native |
| Real device/target host | Browser/device/TLS/runtime ở đích cụ thể | Toàn bộ thiết bị hoặc rollout chưa được giao |

Một ca PASS cần command/assertion, actual result, tested SHA và environment. Missing/skipped/cancelled/blocked không tính PASS. Mock/live/dev/static là các mode riêng. Runtime client cũ, dù cùng spec, không qualification Ionic cached pages hoặc lockfile mới.

## 2. Chọn kiểm chứng theo ảnh hưởng

Trước khi chạy, ghi delta và gate bị ảnh hưởng. Tái sử dụng evidence không bị ảnh hưởng với source SHA và giới hạn gốc; nêu lý do và phạm vi kết luận. Khi không khoanh được ảnh hưởng, mở rộng kiểm tra có chủ đích.

| Thay đổi | Kiểm chứng cần chọn |
|---|---|
| Tài liệu | Quyết định/phạm vi, links/anchors, source pins, command parameters, consistency, whitespace/encoding |
| Label/layout Ionic | Typecheck/lint, control/focus/viewport có ảnh hưởng; real device nếu claim keyboard/safe area |
| Router/Ionic lifecycle | Base/deep links/Back, form retention, page caching, overlays/account reset, bfcache nếu liên quan |
| Dependency/Node/Vite | Clean install/graph, Windows và CI pins, typecheck/build, browser smoke, asset/HMR/profile |
| Transport/session/cache | CSRF/account/error taxonomy, permissions/scope, expired/account change, delayed response, cached DOM, live profile |
| DTO/save/revision | Precision, round-trip, unsupported fields, conflict, lost ACK, offline-before-send, no retry/queue |
| Caddy/build/launcher | Routing matrix, assets/MIME, provenance, serve/activate/rollback, login/HTTPS scope |
| Persistence | Owner policy, expiry/schema/quota/multitab/account/permission/revision, unresolved-write marker, restore |

Không gọi lại toàn bộ backend suite cho mỗi thay đổi UI. Backend qualification chỉ khi profile/artifact chưa có, contract/business/security/schema bị ảnh hưởng hoặc gate đòi execution mới. Nguồn: [MyWHMS incremental requalification][incremental].

## 3. CI frontend cần tạo ở IMW-01A

Workflow dự kiến `.github/workflows/ci.yml`, trigger PR và push main, pin Node từ `.node-version`, npm exact từ packageManager. Action versions được đọc nguồn chính thức và pin immutable SHA tại lúc triển khai; không invent version hiện chưa chọn. Cache npm downloads theo OS/Node/lock; `npm ci` tái tạo graph, không chia sẻ node_modules giữa OS.

| Job dự kiến | Phạm vi |
|---|---|
| `validate` trên hosted Linux | Typecheck/lint/unit, live+demo build, mock browser Chromium, kiểm tra base/mode/manifest theo increment |
| `windows-toolchain` | Clean install cùng Node 26, typecheck/build và smoke liên quan Windows; bắt buộc ở bootstrap và delta toolchain, chọn lọc ở thay đổi khác bằng policy rõ |

Đặt concurrency để hủy run đã bị supersede; run bị hủy không PASS. Đầu tiên giữ hai job độc lập, không thêm full matrix/browser/SQL không cần thiết. Browser binaries cài theo Playwright lock; upload trace/screenshots khi hữu ích và retention có giới hạn. Chỉ lưu artifact live nếu build/qualification tương ứng đã qua; demo có tên khác rõ ràng.

`test:e2e:contract` ở IMW-01B chạy live adapter với fixture nhưng phải ghi đúng loại. `test:integration` chạy Caddy/backend thật với synthetic dataset và cấu hình được chỉ định, có thể là lane Windows/laptop riêng khi hosted env không đáp ứng. Không làm một fixture suite mang tên “live” thành evidence backend thật.

CI frontend không sửa profile Node/.NET/backend, không tự deploy production, không chứa secret trong Vite env. Backend CI tiếp tục Default; client Node 26 không yêu cầu nâng backend Node 24. Required checks thực tế của repository vẫn phải thỏa; policy chọn lọc không bỏ qua branch gate được cấu hình.

## 4. Laptop validation và resource discipline

Ở lần qualification đầu, ghi Windows build/arch, Node/npm paths+versions, .NET runtimes nếu dùng backend, browser/Caddy versions, backend profile/provenance và dataset. Chạy một suite nặng mỗi lần trong cùng checkout; giữ workspace database thích hợp. Không tạo bản publish cho từng browser test hoặc agent.

Trước phát hành static, kiểm tra đúng backend process/publication, release frontend, manifest/hash và same-origin. HTTP loopback, HTTPS loopback và LAN/device được ghi riêng. Chuỗi command có path ví dụ trong tài liệu không phải log execution. Nếu không có môi trường laptop trong phiên làm việc, ghi NOT_VERIFIED và handoff ca cần chạy, không suy từ hosted Linux.

## 5. Kỷ luật trạng thái và closeout

Quy trình increment: plan phạm vi → implement → verification → review/fix → Owner acceptance nếu áp dụng → merge được cho phép → main CI → closeout đúng giới hạn. Task đã cho quyền bước nào thì thực hiện bước đó, không hỏi lại cho sửa lỗi/đọc source thông thường. Chỉ thị lập hồ sơ hiện tại không nghiệm thu runtime tương lai.

Receipt ghi riêng:

- Candidate/reviewed/tested/approved/merge SHA, thay vì một trường SHA dùng cho mọi nghĩa.
- Client artifact buildId/hash, lock/toolchain, backend source/runtime/profile/provenance hashes, database dataset/origin/browser.
- Commands/assertions, expected/actual, logs/screenshot/trace tổng hợp; lỗi và cách sửa nếu ảnh hưởng kết luận.
- Evidence kế thừa với original tested SHA, delta review và kết luận được reuse.
- Phạm vi chưa chạy, blocked reason, Owner decision và CI links theo đúng run SHA.

Docs closeout sau execution có thể được review như delta tài liệu; không sửa tested SHA để khớp HEAD. [Evidence template](../acceptance/EVIDENCE_TEMPLATE.md) áp dụng mọi increment. Nội dung output/log không chứa password, cookie, CSRF token hoặc dữ liệu khách hàng thật.

## 6. Kiểm tra riêng của IMW-00

IMW-00 thực hiện đọc source/plugin, đối chiếu version/contract/profile, independent review, kiểm tra link nội bộ, source file paths, encoding, whitespace và tree được commit. Không cài app, không publish backend, không chạy Caddy/LocalDB, không claim Windows/device PASS. CI runtime mới sẽ được tạo ở IMW-01A; việc repo chưa có workflow không tự trở thành lỗi build hoặc một CI PASS.

[incremental]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/docs/engineering/INCREMENTAL_REQUALIFICATION.md
