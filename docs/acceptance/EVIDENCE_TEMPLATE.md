# Mẫu receipt cho một increment IMW

> Sao chép vào `docs/acceptance/IMW-<increment>.md` khi increment được thực hiện. Đây là mẫu, mọi trạng thái bên dưới chưa có execution. Thay phần trong dấu ngoặc bằng dữ liệu thực; không biến ô trống thành PASS.

## 1. Phạm vi và nguồn giao việc

- Increment / mục tiêu: `<ID, hành vi giao được>`.
- Authorization/Owner decision: `<chỉ thị và phạm vi>`.
- Spec/plan/gates: `<links và danh sách case>`.
- Thay đổi / phần ngoài phạm vi: `<delta có ý nghĩa>`.

## 2. Identities

| Identity | Giá trị thực |
|---|---|
| Candidate / reviewed SHA | `<full SHA>` |
| Runtime tested client SHA | `<full SHA hoặc không chạy>` |
| Lock hash / Node / npm | `<SHA-256, exact versions>` |
| Frontend artifact | `<buildId, manifest hash, mode, basePath>` |
| Backend source + runtime | `<SHA riêng của source/artifact thực sự chạy>` |
| Backend publication | `<BuildProfile, Release, RID, SelfContained, manifest và DLL/deps/runtimeconfig hashes>` |
| Environment | `<OS build/arch, browser, Caddy, origin HTTP/HTTPS, dataset/database profile>` |
| Approved / merge SHA | `<chỉ điền khi bước đã xảy ra>` |

## 3. Impact plan và evidence reuse

| Delta | Case bị ảnh hưởng | Evidence kế thừa | Lý do reuse / giới hạn |
|---|---|---|---|
| `<thay đổi>` | `<case IDs>` | `<original SHA, nguồn, môi trường>` | `<kết luận vẫn hợp lệ đến đâu>` |

Giữ original tested SHA. Docs-only delta được ghi riêng; tương đương nội dung không có nghĩa đã thực thi tại SHA khác.

## 4. Kết quả thực thi

| Command / case | Expected | Actual / exit code | Evidence | Status |
|---|---|---|---|---|
| `<lệnh hoặc assertion>` | `<hành vi>` | `<kết quả thực tế>` | `<log/trace/screenshot/run link và hash nếu cần>` | `NOT_VERIFIED` |

Phân biệt mock/response fixture/backend thật, local Windows/hosted CI/thiết bị thật. Không dùng browser context mới thay ca bfcache. Không dùng ignoreHTTPSErrors thay CA trust. Sau ACK đã xác nhận mà Retrieve lỗi, ghi đúng giai đoạn; không gọi là write failure.

## 5. Findings, xử lý và phần còn thiếu

| Finding / case | Ảnh hưởng | Sửa hoặc hạn chế được chấp nhận | Recheck |
|---|---|---|---|
| `<ID>` | `<người dùng gặp gì>` | `<change/decision>` | `<command/SHA/result>` |

Mọi ca chưa chạy ghi NOT_VERIFIED; BLOCKED ghi nguyên nhân và bước cụ thể để mở. Không lược bỏ failure/cancellation có ảnh hưởng kết luận. Logs đã khử secret và dữ liệu thật trước khi commit/share.

## 6. Review, Owner acceptance và closeout

- Review: `<reviewer/HEAD/findings và kết luận>`.
- Owner acceptance: `<chỉ thị/ngày/SHA/phạm vi; nếu chưa có thì PENDING>`.
- PR/main CI: `<links, event, exact SHA, jobs/result>`.
- Merge: `<SHA và cơ sở cho phép; nếu chưa có thì chưa merge>`.
- Closed scope: `<phần được kết luận>`.
- Remaining limits: `<thiết bị/HTTPS/production/persistence... thật sự chưa chạy>`.
- Next increment: `<bước kế tiếp và dependency>`.

Tài liệu receipt không tự cấp quyền merge, thay đổi database, production deployment hoặc mở chức năng chưa được giao.
