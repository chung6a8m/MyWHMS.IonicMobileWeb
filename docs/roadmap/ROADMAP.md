# Roadmap MyWHMS.IonicMobileWeb

Ngày lập: **2026-12-14**. IMW-00 ghi nền tảng tài liệu. Trạng thái runtime theo bảng dưới và receipt của từng increment. Closeout MW-* là nguồn tham khảo cho việc kế thừa.

Nguồn kế thừa: [MyWHMS.MobileWeb tại `d88e96b6`][source-roadmap]. Backend được nâng đến main `03f70f882282daaafd5065207a0a6017d27d3df5`; xem [Backend baseline](../engineering/BACKEND_BASELINE.md). `mobile-v1` đã tồn tại ở backend này, do đó không lập một increment giả để “tạo lại” bootstrap đã có.

## 1. Thứ tự triển khai

| Increment | Đầu ra có thể review | Phụ thuộc | Gate trọng tâm | Trạng thái |
|---|---|---|---|---|
| **IMW-00** | Bộ tài liệu, decision register, baseline, hướng dẫn agent, kế hoạch và acceptance được commit | Chỉ thị khởi tạo hồ sơ của Owner | Nội dung, link, traceability, tính nhất quán | DOCUMENTED; không runtime PASS |
| **IMW-01A** | Foundation Ionic React/React Router, toolchain Node 26, lockfile, shell `/im/`, UI fixture và CI frontend tối thiểu | IMW-00 | G01/G04/G08/G11 ở phạm vi mock | [LOCAL VERIFIED](../acceptance/IMW-01A.md) |
| **IMW-01B** | Session/bootstrap, list/detail/lookup thật và Caddy dev cùng origin | IMW-01A + backend baseline đã qualification | G02/G03/G04/G05/G11 | [LOCAL VERIFIED](../acceptance/IMW-01B.md) |
| **IMW-01C** | Create/Update/Retrieve Draft, revision, giữ input trong tab, recovery và khóa outcome unknown | IMW-01B | G03/G04/G05/G06/G07/G11 | [LOCAL VERIFIED](../acceptance/IMW-01C.md) |
| **IMW-01D** | Artifact live tĩnh, manifest, Caddy trial, release/rollback, stop/reopen laptop | IMW-01C | G02/G06/G08/G09/G10 | [LOCAL VERIFIED](../acceptance/IMW-01D.md) |
| **IMW-02** | Confirm/Cancel/Close và đối chiếu reservation theo backend hiện hữu | IMW-01D + giao phạm vi increment | G05/G07/G10; ca vòng đời đơn | [LOCAL VERIFIED](../acceptance/IMW-02.md) |
| **IMW-03** | Khôi phục bản nhập IndexedDB opt-in với dữ liệu tổng hợp | IMW-01D; rà ảnh hưởng IMW-02 nếu đã có + giao phạm vi increment | G03/G07/G11/G12 | [LOCAL VERIFIED](../acceptance/IMW-03.md) |
| **IMW-04** | Hồ sơ pilot trên laptop với dữ liệu tổng hợp; thiết bị thật để NOT_VERIFIED theo OWN-IMW-07 | Các increment được chọn cho pilot + quyết định quyền/dữ liệu/môi trường | G02/G05/G08/G09/G10 | [LOCAL VERIFIED trên laptop](../acceptance/IMW-04.md) |

G10 áp dụng cho mọi increment có bằng chứng. [Ma trận gate và case](../acceptance/ACCEPTANCE_MATRIX.md) quy định trạng thái từng phần; một gate chỉ được đóng trong phạm vi đã thử.

## 2. IMW-01A — nền tảng và mô phỏng có thể dùng

Mục tiêu là một luồng list → tạo Draft → lookup → sửa nhiều dòng → lưu fixture/mở lại, chạy dưới `/im/` bằng Ionic. Cài từ lockfile với Node 26 trên laptop Windows và CI phải dùng cùng chính sách pin. Không lấy `latest` của React Router nếu nằm ngoài peer range của `@ionic/react-router`. Lockfile mới được qualification; không bê nguyên lockfile Ant Design Mobile/TanStack Router sang rồi đổi tên package.

Các đầu việc có thể review riêng trong cùng increment:

1. Chốt bộ dependency exact theo [Dependencies](../engineering/DEPENDENCIES.md), kiểm tra peer graph và `npm ci` sạch; tạo script dev/build/typecheck/lint/test và CI frontend theo [Testing policy](../engineering/TESTING_CI_POLICY.md).
2. Shell Ionic, `IonPage`, router basename, locale vi/en, direct route và overlay/focus. Chọn cấu trúc navigation đơn giản phục vụ màn mẫu; chưa thêm tab stacks không cần thiết.
3. Form Draft có chủ sở hữu state duy nhất; store bản nhập ngoài cached page. Back/Forward nội bộ không mất input. Không phụ thuộc vào một router blocker chưa được chứng minh tương thích.
4. Fixture rõ nhãn với hai account/kho và tình huống tải/rỗng/lỗi/expired/conflict/unknown outcome. Màn mock không ngầm thay API live.
5. Kiểm chứng 360/390 CSS px, precision, stale response, page revisit và overlay teardown khi account thay đổi; cập nhật receipt bằng lệnh và SHA thực.

Đầu ra này chứng minh hành vi frontend với fixture. Chưa xác nhận SQL, quyền server, HTTPS thiết bị hoặc production.

## 3. IMW-01B — đọc thật và phiên

Qualification backend đang chạy bằng revision/publish provenance, ưu tiên `LaptopWinX64` cho publish trên laptop; không đổi backend CI khỏi profile `Default`. Xem lệnh và toolchain tách biệt trong [Development workflow](../engineering/DEVELOPMENT_WORKFLOW.md) và [Backend baseline](../engineering/BACKEND_BASELINE.md).

Triển khai adapter `mobile-v1` từ [API contract](../engineering/API_CONTRACT.md), Caddy dev cho `/im/*`, URL API/login gốc và account-bound query cache. Kiểm chứng login MVC và return URL, CSRF issuance, account header, kho/capability, stale response, thu hồi quyền và account switch từ tab khác. Session boundary phải che/reset cached pages và overlays của Ionic; Back không lộ dữ liệu cũ.

Tài khoản đọc bị giới hạn là một ca bắt buộc. UI chưa được ghi Draft thật trong increment này. Nếu tìm thấy khoảng trống backend, ghi request companion cụ thể với source và ca lỗi; thay đổi repo backend cần phạm vi công việc tương ứng, không tự tạo endpoint hoặc cấp quyền rộng để vượt qua ca thử.

## 4. IMW-01C — Draft writes và kết quả chưa rõ

Chuyển form sang Create/Update thật, giữ ID/revision/decimal theo contract. Khóa input trong `saving`, chặn double tap; ACK của context cũ không tạo toast hoặc điều hướng. Sau ACK cần Retrieve bản server để đối chiếu. Field chưa được editor hỗ trợ dẫn đến chế độ chỉ xem.

Kiểm chứng stale revision, mất phiên trước gửi, đổi account giữa preflight/dispatch, mất response sau commit, offline trước gửi và reconnect. Không có mutation tự queue/retry/replay. Với Create mất ACK, ghi rõ chưa có operation receipt; không suy ra request đã thất bại từ timeout. Store bản nhập và khóa chưa rõ kết quả tồn tại độc lập với page được cache hoặc bị bỏ khỏi outlet.

Điều kiện hoàn thành là Draft thật có ít nhất hai dòng được tạo, sửa, đọc lại đúng precision và giữ nghiệp vụ Draft; không phát sinh reservation vì Save. Chưa bao gồm Confirm/Cancel/Close hoặc storage bền qua reload.

## 5. IMW-01D — laptop trial và artifact

Tạo bản live tĩnh, manifest định danh client/backend/toolchain/base path/checksum. Caddy tĩnh chỉ fallback HTML cho navigation thuộc `/im/`; asset thiếu và API lỗi giữ lỗi thực. Trial có quy trình activate, rollback, giữ assets cần cho tab cũ và đối chiếu tiến trình backend với publish provenance.

Ca cốt lõi: lưu Draft → ghi ID/revision → dừng host/Caddy → mở lại cùng workspace → login → Retrieve cùng dữ liệu; thay artifact khi đang sửa rồi rollback vẫn không xóa bản nhập trong tab. Giới hạn cache, build-change notice, chunk lỗi và thao tác tải lại phải có UX rõ. Chi tiết [Deployment](../engineering/DEPLOYMENT.md).

Phân biệt HTTP loopback, HTTPS loopback, CA trust thiết bị và target host. Chỉ môi trường đã chạy mới được ghi PASS. Windows x64/framework-dependent publication không chứng minh artifact triển khai Linux; target host có qualification riêng khi được giao.

## 6. IMW-02 — vòng đời đơn đã lưu

Đây là phạm vi dự kiến cho Confirm, Cancel và Close trên API hiện hành, theo [Session and drafts](../engineering/SESSION_AND_DRAFTS.md). Trước lệnh, bản đang sửa phải được xử lý rõ; người dùng xác nhận trên đơn đã lưu, dùng Revision và capability mới nhất.

Kiểm chứng Confirm thiếu/đủ hàng, reservation, Cancel/Close giải phóng lượng giữ còn lại, conflict, delivery đang mở, quyền/kho và mất ACK. `HasOpenDeliveries` phải được đọc lại khi lỗi liên quan; không chỉ dựa vào một snapshot cũ. Không suy ra có quyền giao hàng/xuất kho/thu tiền từ việc đã có ba lệnh này.

## 7. IMW-03 — khôi phục input có kiểm soát

Thiết kế thừa hưởng các bài học về IndexedDB ở source, nhưng không dùng lại namespace dữ liệu hoặc evidence. Opt-in bằng `VITE_IMW_DRAFT_RECOVERY=true`, mặc định tắt. Profile đầu chỉ dùng dữ liệu tổng hợp. Định dạng lưu, expiry 24 giờ và các khóa phải được implementation qualification trong increment; [Session and drafts](../engineering/SESSION_AND_DRAFTS.md) mô tả yêu cầu.

Cần kiểm chứng cùng account/đủ quyền/cả hai kho trước restore, current Retrieve của đơn cũ, revision mismatch, record version, nhiều tab, local write fail, xóa/hết hạn, ACK tới muộn và dấu chưa rõ kết quả. Không được xóa khóa operation chưa đối chiếu chỉ vì đã xóa nội dung. Các dấu local không phải idempotency của server và không tạo request ghi tự động.

Chưa bao gồm service worker, đồng bộ offline, native/Capacitor hoặc tuyên bố tab eviction trên thiết bị thật. IMW-03 có thể đi sau IMW-01D độc lập với IMW-02 nếu phạm vi được giao như vậy; mọi tính năng đã có vẫn phải được impact analysis.

## 8. IMW-04 — thiết bị và pilot

Owner đã chốt phạm vi pilot laptop với dữ liệu tổng hợp. Giữ các ca Android Chrome và iOS Safari trên thiết bị thật ở trạng thái `NOT_VERIFIED` cho tới khi có lần kiểm chứng được giao riêng. [OWN-IMW-07](../decisions/OWNER_DECISIONS.md#1-quyết-định-được-giao-trong-phiên-này).

Chốt môi trường/dataset/role được phép trước pilot; kiểm chứng quyền server là điều kiện cho dữ liệu thật. Lập danh sách browser/device thực tế để kiểm tra Android Chrome và iOS Safari trong phạm vi sử dụng dự kiến. Thử CA trust, keyboard/safe area, focus/overlay, lịch sử navigation, bfcache/background và giới hạn storage đã công bố.

Hồ sơ pilot nêu host, client/backend artifact, cấu hình TLS, quyền tài khoản, dữ liệu sử dụng, rollback và người vận hành. Các quyết định DNS/go-live hoặc thay đổi chính sách Sales không được suy ra từ commit tài liệu này.

## 9. Quy tắc giao việc và closeout

Một PR/increment có đầu ra nhỏ, phạm vi kiểm chứng theo ảnh hưởng và receipt riêng. Reuse backend/workspace/dependencies khi phù hợp; không chạy lại mọi suite lịch sử vì một thay đổi UI. Evidence reuse giữ tested SHA, dataset và môi trường gốc, có phân tích delta; không đổi SHA của bằng chứng cũ thành HEAD mới.

Owner acceptance, PR CI, main CI, laptop verification và real-device verification là các trạng thái riêng. Chỉ cập nhật `CLOSED` khi có quyết định và bằng chứng đúng phạm vi. [Testing policy](../engineering/TESTING_CI_POLICY.md) và [Acceptance matrix](../acceptance/ACCEPTANCE_MATRIX.md) là nguồn quản lý chi tiết.

OWN-IMW-06 giao merge từng PR sau closeout `LOCAL VERIFIED` trên laptop. CI giữ kết quả theo run/SHA riêng và chạy theo branch rules hiện hành.

[source-roadmap]: https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/docs/roadmap/ROADMAP.md
