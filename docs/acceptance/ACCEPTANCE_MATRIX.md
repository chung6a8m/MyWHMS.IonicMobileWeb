# Acceptance matrix — MyWHMS.IonicMobileWeb

Ngày lập: **2026-12-14**. IMW-00 ghi đặc tả tài liệu. Các trường hợp kế thừa từ [MobileWeb acceptance][source-acceptance] được đặt lại ID IMW và bổ sung đặc thù Ionic. Xem receipt liên kết để biết ca, môi trường và phạm vi đã kiểm chứng.

Phạm vi: [Mobile Sales MVP](../product/MOBILE_SALES_MVP.md). Contract: [API](../engineering/API_CONTRACT.md), [Session and drafts](../engineering/SESSION_AND_DRAFTS.md). Backend baseline hồ sơ: `03f70f882282daaafd5065207a0a6017d27d3df5`; khi chạy phải ghi backend/artifact thực tế và profile đã dùng.

## 1. Gate

| Gate | Điều kiện cần bằng chứng | Increment chính | Trạng thái |
|---|---|---|---|
| **IMW-G01 — Toolchain và foundation** | Node 26 exact/npm, peer graph Ionic/React/React Router hợp lệ, lockfile, `npm ci`, typecheck/lint/build trên toolchain pin. Có kết quả Windows laptop và CI frontend tách biệt. Không dùng force/legacy peer để che lỗi. | 01A | NOT_VERIFIED |
| **IMW-G02 — Routing và cùng origin** | `/im` redirect `/im/`, deep link/reload/query đúng; API/login/MVC giữ path; asset thiếu không trả HTML; lỗi API không thành shell; Caddy dev HMR và Caddy static được thử riêng. | 01A/01B/01D | NOT_VERIFIED |
| **IMW-G03 — Phiên và bootstrap** | Anonymous/login/return URL, CSRF, account binding, expiry/inactive, account switch và unavailable. Không render dữ liệu cũ trước bootstrap; context chưa xác minh không được ghi. | 01B/01C | NOT_VERIFIED |
| **IMW-G04 — Contract và precision** | Endpoint/casing/envelope/error thực; ID lớn round-trip chuỗi; quantity/price max scale/range; nhập locale vi chuẩn hóa rõ; `null` Draft total không biến thành 0; unsupported field không bị mất. | 01A/01B/01C | NOT_VERIFIED |
| **IMW-G05 — Quyền và kho** | Tài khoản bị giới hạn, kho bị thu hồi, quyền mất khi editor đang mở; server kiểm tra request ngoài UI. Không tự suy ra vai trò Sales hoặc “chỉ đơn của tôi”. | 01B/01C/02/04 | NOT_VERIFIED |
| **IMW-G06 — Draft thật** | Lookup, Create >= 2 dòng, Update/delete giữ LineId, Retrieve khớp; stale revision không overwrite; stop/reopen cùng workspace giữ đơn; Save Draft không reservation/ledger. | 01C/01D | NOT_VERIFIED |
| **IMW-G07 — Lỗi và outcome** | Validation giữ input, double tap một dispatch, offline không queue, lost ACK không retry, context cũ không tạo success UI; reconciliation nêu đúng giới hạn API. | 01C/02/03 | NOT_VERIFIED |
| **IMW-G08 — Khả năng sử dụng** | 360/390 CSS px, tên truy cập/focus/keyboard/zoom, overlay/scroll/footer. Android Chrome và iOS Safari thật có receipt riêng cho keyboard/safe-area/back/trust. | 01A/01D/04 | NOT_VERIFIED |
| **IMW-G09 — Artifact và rollback** | Manifest/checksum/client/backend/lock hash/base path; không tương thích thì khóa ghi; activate/rollback/tab cũ/chunk cache/stop-reopen; publish profile và tiến trình đúng provenance. | 01D/04 | NOT_VERIFIED |
| **IMW-G10 — Evidence và closeout** | Tested SHA, reviewed SHA, merged SHA, toolchain, dataset, environment, commands/results/limits, CI links; Owner acceptance riêng. Evidence reuse có delta/provenance gốc. | Mọi increment | NOT_VERIFIED |
| **IMW-G11 — Ionic lifecycle và dữ liệu** | Cached pages/Back/Forward giữ nguyên cả input đang nhập dở/không hợp lệ; enter/leave/subscription đúng; overlays đóng an toàn khi auth đổi. Mask/khóa đồng bộ trước suspend và giữ qua bfcache restore đến khi xác minh. Không giả định unmount hoặc guard cancel được navigation. | 01A/01B/01C/03 | NOT_VERIFIED |
| **IMW-G12 — Persistence opt-in** | Namespace IMW/schema/version/expiry, quyền/kho/current Retrieve, nhiều tab/storage fail, pending/ACK/tombstone, không replay; cờ mặc định tắt và dữ liệu tổng hợp. | 03 | NOT_VERIFIED |

Một increment có thể đóng một phần gate bằng evidence có phạm vi rõ. G08 tách viewport Chromium khỏi Android/iOS thật. G02 tách HTTP loopback, HTTPS và CA trust thiết bị.

[IMW-01A LOCAL VERIFIED](IMW-01A.md) ghi G01 trên Windows và phần fixture của G02/G03/G04/G07/G08/G10/G11. Các ca live, CI hosted và thiết bị thật vẫn có trạng thái riêng.

[IMW-01B LOCAL VERIFIED](IMW-01B.md) bổ sung phần live read trên laptop của G02/G03/G04/G05/G11 với backend và Caddy HTTP/HTTPS. Hosted CI và thiết bị thật giữ trạng thái riêng.

[IMW-01C LOCAL VERIFIED](IMW-01C.md) bổ sung phần ghi Draft thật của G03/G04/G05/G06/G07/G11, cùng bằng chứng SQL về ledger và reservation.

[IMW-01D LOCAL VERIFIED](IMW-01D.md) bổ sung Caddy static HTTP, artifacts, rollback và stop/reopen tại G02/G06/G08/G09/G10.

[IMW-02 LOCAL VERIFIED](IMW-02.md) bổ sung các lệnh vòng đời, quyền kho, giữ và giải phóng reservation ở G05/G07/G10/G11.

[IMW-03 LOCAL VERIFIED](IMW-03.md) bổ sung recovery opt-in ở G03/G07/G11/G12, gồm marker qua reload cho Draft và lệnh vòng đời.

[IMW-04 LOCAL VERIFIED](IMW-04.md) ghi pilot laptop với dữ liệu tổng hợp qua HTTP/HTTPS ở G02/G05/G08/G09/G10. Hai ca `IMW-DEVICE-01` và `IMW-DEVICE-02` trên thiết bị thật giữ **NOT_VERIFIED** theo OWN-IMW-07.

## 2. Foundation, navigation và overlay

| Case | Gate | Kỳ vọng và evidence tối thiểu |
|---|---|---|
| `IMW-TOOL-01` | G01 | Checkout sạch dùng Node/npm pin, `npm ci`, peer tree không invalid; chạy typecheck/lint/build và tests đã có. Ghi Windows laptop khác CI Linux; backend Node riêng không bị thay bằng frontend Node 26. |
| `IMW-NAV-01` | G02/G11 | Mở trực tiếp list/new/detail, Back/Forward nội bộ và reload; chỉ một basename `/im`, ID đúng. UI route thay thế không mất input trong DraftStore khi quay lại trong cùng SPA. |
| `IMW-NAV-02` | G11 | Rời editor bằng nút app, browser Back và mở lại cached page. Không dựa vào unmount để lưu; không tuyên bố browser Back luôn chặn được. Xác nhận chỉ xóa input khi người dùng chọn bỏ; reload/đóng document giữ giới hạn đã công bố. |
| `IMW-NAV-03` | G11 | Không bật swipe-back trước qualification. Nếu thay chính sách, có ca gesture trên thiết bị chứng minh form, overlay và history đúng; `useIonViewWillLeave` không được dùng như blocker có thể cancel. |
| `IMW-OVERLAY-01` | G08/G11 | Mở lookup, kiểm tra accessible name của dialog, tìm/scroll/chọn/Back; trả focus về control mở, giữ form chính. Escape, backdrop và dismiss đồng bộ state; không sinh overlay mồ côi hoặc subscription lặp khi revisit. |
| `IMW-OVERLAY-02` | G03/G11 | Trong modal đang sửa, account đổi/expired: nội dung bị che và overlay đóng theo auth boundary; discard confirmation không giữ dữ liệu cũ trên context mới. Kiểm tra cả overlay portal/cached page. |
| `IMW-ROUTE-01` | G02 | `/im` có query, deep route, JS/CSS/Ionic icon/font thật/thiếu, MIME/cache, login assets, API 401/403/409/5xx và backend ngừng chạy. Chỉ navigation HTML của SPA fallback; API hoặc asset không nhận `index.html`. |
| `IMW-UI-01` | G08 | 360/390 CSS px không cuộn ngang toàn trang; focus lỗi, vùng chạm, tăng cỡ chữ, long names và line editor đúng. Ghi browser/version; không gọi viewport test là điện thoại thật. |

## 3. Session, account và scope

| Case | Gate | Kỳ vọng và evidence tối thiểu |
|---|---|---|
| `IMW-AUTH-01` | G03/G07 | Hết phiên trước Save chặn dispatch; login lại cùng account giữ DraftStore, refresh CSRF/quyền/kho. Lần gửi tiếp theo do người dùng chủ động, trừ chính preflight vẫn cùng context của một lượt bấm hiện hành. |
| `IMW-AUTH-02` | G03/G05/G11 | A đang sửa, B login ở tab khác: che/xóa cache hiển thị A, dismiss overlay/reset outlet, B không đọc/gửi input A; Back không mở page A. Chỉ A + quyền hiện hành mới được phục hồi. |
| `IMW-AUTH-03` | G03 | Account inactive, CSRF sai, session API lỗi và login trả non-JSON/rate limit được phân loại đúng; không ép mọi lỗi thành anonymous hoặc sai mật khẩu. |
| `IMW-AUTH-04` | G03/G11 | `pagehide` hoặc visibility hidden che đồng bộ mọi page/overlay và khóa ghi trước suspend, giữ DraftStore/dấu operation. Foreground/pageshow giữ mask đến khi xác minh xong; request/ACK cũ không mở mask, render/toast/điều hướng trong context mới. Không coi React update được lên lịch là bằng chứng mask đã có trước suspend. |
| `IMW-AUTH-05` | G03/G11 | Đang có input account A, rời document để nó vào bfcache, đổi phiên sang B ở tab khác rồi Back về **chính document gốc**. Ghi nhận `pageshow.persisted === true`; assert mask có trước suspend và không có khung hình/DOM hiển thị dữ liệu A trước bootstrap hoặc do ACK cũ; B không gửi input A. Đối chiếu thêm nhánh quay lại cùng A giữ input nguyên dạng. Context mới/reload không thay ca này; browser không vào bfcache thì ghi NOT_VERIFIED, không suy rộng tới OS preview/snapshot. |
| `IMW-SCOPE-01` | G05 | Kho đang chọn bị thu hồi; editor khóa/che theo quyền, không tự dời đơn sang kho khác. Server từ chối request ngoài scope; fixture UI chỉ chứng minh UI. |
| `IMW-SCOPE-02` | G05 | Tài khoản read-only không Create/Update/Confirm; capability hiện đúng. Không dùng admin làm account duy nhất trong live integration. Policy Sales riêng vẫn ghi chưa có nếu chưa được backend cung cấp. |

## 4. Draft writes và precision

| Case | Gate | Kỳ vọng và evidence tối thiểu |
|---|---|---|
| `IMW-INPUT-01` | G04/G08 | Quantity `0,125` ở locale vi và giá nhiều chữ số được chuẩn hóa thành chuỗi decimal đúng; Retrieve khớp. Âm/zero quantity/quá scale/range bị từ chối, không làm tròn. |
| `IMW-INPUT-02` | G04 | ID/revision/LineId ngoài safe integer JS vẫn round-trip chính xác; xóa dòng giữa không đổi LineId còn lại. Draft total null hiện Chưa chốt. |
| `IMW-INPUT-03` | G04/G11/G12 | Nhập `''`, `'-'`, `'0,'` và chuỗi quá scale rồi chuyển page/đóng overlay/refresh phiên cùng account: giữ nguyên mọi ký tự và lỗi hiện hành; validation không khiến DraftStore chỉ giữ giá trị hợp lệ gần nhất. IMW-03 thêm reload/restore các chuỗi này; chỉ tạo payload sau validation đúng, không gửi chuỗi lỗi. |
| `IMW-SAVE-01` | G06/G07 | Create đã commit nhưng ACK mất: outcome unknown, không gửi lần hai tự động; danh sách tương tự không đủ chứng minh cùng request. Ghi giới hạn không có operation receipt. |
| `IMW-SAVE-02` | G06 | Hai editor cùng revision: lượt cũ conflict, giữ input/revision gốc; không lấy revision mới rồi overwrite. Chọn dùng server cần xác nhận bỏ input. |
| `IMW-SAVE-03` | G06/G07/G11 | Saving khóa input, double tap một dispatch. ACK tới sau account/context đổi không toast/route/gán ID vào editor mới. Khóa registry vẫn còn khi rời route rồi quay lại. |
| `IMW-SAVE-04` | G06/G04 | Create >= 2 dòng, sửa/xóa, Save/Retrieve đúng field/decimal. Đơn có tax/UOM ngoài editor chỉ xem, không bị lưu mất field. Save Draft không giữ hàng/ghi ledger. |
| `IMW-OFFLINE-01` | G07 | Known-offline trước Save tạo 0 dispatch và 0 paused mutation. Reconnect/reauth/enter page không Create/Update muộn; lỗi mạng sau dispatch vẫn outcome unknown. |
| `IMW-PERSIST-01` | G06/G09 | Save ghi ID/revision, dừng host/Caddy, mở lại cùng workspace/DB, login/Retrieve cùng đơn. Không reseed và không dùng fixture thay dữ liệu đã lưu. |

## 5. Artifact, laptop và thiết bị

| Case | Gate | Kỳ vọng và evidence tối thiểu |
|---|---|---|
| `IMW-REL-01` | G09/G10 | Manifest ghi client SHA/dirty flag/lock hash/Node/npm/contract/backend mục tiêu/base/checksum; trial từ chối artifact không phù hợp policy. Ghi actual running backend SHA/profile khác declared target nếu có. |
| `IMW-REL-02` | G02/G09/G11 | Chuyển release khi tab đang sửa, tải lazy chunk cũ, rollback, deep link/reload; giữ input trong tab và asset cần thiết. Build-change notice không tự reload làm mất form. |
| `IMW-LAPTOP-01` | G01/G09 | Backend publish dùng `BuildProfile LaptopWinX64`, RID `win-x64`, framework-dependent theo baseline; Node backend vẫn pin riêng. Đối chiếu manifest, runtime và PID/cổng với artifact đang thử. Frontend Node 26 được xác minh độc lập. |
| `IMW-TLS-01` | G02/G03 | HTTPS qua Caddy: forwarded scheme/trusted proxy, Secure/SameSite/Path của cookie, login return URL và CSRF đúng. HTTP loopback không đóng ca này. |
| `IMW-DEVICE-01` | G08 | Thiết bị Android Chrome và iOS Safari thực, ghi model/OS/browser: bàn phím tiếng Việt/số, safe area, đổi hướng, footer, popup dài, Back/Forward, zoom và background. Không ghi PASS cho thiết bị chưa thử. |
| `IMW-DEVICE-02` | G02/G08/G09 | Origin LAN/target host được chỉ định, chứng chỉ thiết bị tin cậy và same-origin login/API; không dùng localhost của điện thoại thay laptop. Trust/host/port được ghi trong receipt. |

## 6. IMW-02 — các lệnh vòng đời

| Case | Gate | Kỳ vọng |
|---|---|---|
| `IMW-ACTION-01` | G05/G07 | Confirm đơn đã lưu với revision/quyền hợp lệ; thiếu hàng giữ kết quả theo backend, đủ hàng tạo reservation đúng giao dịch; client không tính/ghi reservation riêng. |
| `IMW-ACTION-02` | G05/G07 | Cancel/Close kiểm tra state, revision, quyền và delivery; giải phóng phần reservation còn lại theo backend. Lỗi `SalesOrderPendingDeliveries` giữ khóa đến khi Retrieve hiện hành xác nhận được phép. |
| `IMW-ACTION-03` | G07/G11 | Lost ACK/context change sau dispatch giữ khóa account/document qua rời/enter page. Reconnect không replay; revision tăng không được mô tả là chứng minh chính lệnh vừa gửi đã thành công. |

## 7. IMW-03 — khôi phục input opt-in

| Case | Gate | Kỳ vọng |
|---|---|---|
| `IMW-RECOVERY-01` | G03/G05/G12 | Chỉ restore sau bootstrap đúng account/quyền/kho, current Retrieve cho đơn có ID và kiểm tra kho server lẫn kho input. Account khác không xem bản lưu cũ; namespace riêng không đọc records MobileWeb. |
| `IMW-RECOVERY-02` | G12 | Nội dung hết hạn 24 giờ/xóa được; pending unknown marker còn tới khi đối chiếu. Tab cũ không tái tạo nội dung đã xóa nhờ record version/tombstone. |
| `IMW-RECOVERY-03` | G07/G12 | Pending marker ghi trước dispatch; storage fail trước gửi tạo 0 mutation. Record hỏng/schema lạ khóa restore/write, thông báo rõ. |
| `IMW-RECOVERY-04` | G07/G12 | ACK success rồi local cleanup fail vẫn báo server đã lưu, thử hoàn tất local không gửi lại. ACK chỉ dọn đúng operation; mất toàn bộ storage có giới hạn công bố. |
| `IMW-RECOVERY-05` | G11/G12 | Hai tab sửa/cập nhật version, RAM mới hơn storage và ACK tới muộn không ghi đè nhau. Revisit cached route vẫn Retrieve hiện hành trước restore. |
| `IMW-RECOVERY-06` | G07/G12 | Reload/reconnect/login không replay. Create unknown chưa có receipt giữ khóa; Update đối chiếu revision không tự retry. Cờ mặc định tắt; manifest ghi khi opt-in; chỉ dữ liệu tổng hợp. |

## 8. Receipt và cách ghi trạng thái

Mỗi increment tạo receipt riêng trong `docs/acceptance/` khi thực hiện. Receipt tối thiểu gồm scope/exclusions, case IDs, exact client/backend/artifact SHA, publish profile, toolchain, lệnh, exit code/kết quả, dataset/account scope, origin/browser/device, liên kết evidence, delta cho evidence reuse và giới hạn còn mở. Không ghi password, token, cookie hoặc dữ liệu doanh nghiệp vào evidence.

| Trạng thái | Ý nghĩa |
|---|---|
| `DOCUMENTED` | Yêu cầu/kế hoạch đã được ghi; không có ý nghĩa runtime |
| `PLANNED` | Increment chưa triển khai trong repo này |
| `NOT_VERIFIED` | Chưa có bằng chứng đủ cho claim/phạm vi cụ thể |
| `BLOCKED` | Ca không thể hoàn tất do điều kiện được nêu rõ; không đổi thành PASS |
| `PASS` / `FAIL` | Kết quả thực chạy gắn với source/artifact/environment cụ thể |
| `OWNER_ACCEPTED` / `CLOSED` | Quyết định nghiệm thu/closeout được ghi nhận riêng với phạm vi và evidence |

Áp dụng kiểm chứng theo ảnh hưởng tại [Testing policy](../engineering/TESTING_CI_POLICY.md). Dùng lại evidence backend không chịu ảnh hưởng được phép khi có provenance/delta; không gắn lại tested SHA hoặc biến kết quả của MobileWeb thành runtime proof cho Ionic. Thiết kế đã duyệt, PR CI, main CI, laptop, điện thoại và rollout là các claim riêng.

[source-acceptance]: https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/docs/acceptance/ACCEPTANCE_MATRIX.md
