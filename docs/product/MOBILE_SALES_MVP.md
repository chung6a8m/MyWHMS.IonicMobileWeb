# Màn mẫu bán hàng — Ionic Mobile Web

Ngày lập: **2026-12-14**. Trạng thái: **thiết kế để triển khai; runtime NOT_VERIFIED**. Bộ hồ sơ kế thừa mục tiêu và các kiểm soát dữ liệu của MyWHMS.MobileWeb, nhưng ứng dụng Ionic là client mới, cần bằng chứng riêng. Việc repo tham chiếu đã nghiệm thu một luồng không xác nhận luồng đó chạy đúng trên client này. [Nguồn phạm vi kế thừa][source-product].

## 1. Mục tiêu sử dụng đầu tiên

Người dùng có quyền phù hợp mở `/im/`, đăng nhập MyWHMS, chọn kho, khách hàng và sản phẩm, nhập nhiều dòng, lưu đơn Draft và mở lại đúng đơn đã lưu. Bản build tĩnh chạy qua Caddy cùng origin với backend. Sau khi dừng/mở lại môi trường, dữ liệu đã lưu được đọc từ cùng workspace MyWHMS, không reseed để tái tạo kết quả.

Stack đã chọn là Ionic React + React Router và Node 26; TypeScript, Vite và TanStack Query được giữ từ khung tham chiếu. Phiên bản chính xác, phạm vi tương thích và kiểm chứng laptop do [Dependencies](../engineering/DEPENDENCIES.md) quản lý. `/im/` là mặc định kỹ thuật để có thể cùng tồn tại với client MobileWeb ở `/m/`; xem [Owner decisions](../decisions/OWNER_DECISIONS.md).

Mốc đầu tiên gồm IMW-01A đến IMW-01D. Luồng Confirm/Cancel/Close và khôi phục bản nhập sau reload được thiết kế thành các increment tiếp theo. Tài liệu hiện tại chưa triển khai những chức năng này.

## 2. Luồng thao tác và màn hình

| Bước | Hành vi cần đạt | Điều kiện bảo toàn dữ liệu |
|---|---|---|
| Mở ứng dụng | Bootstrap xác nhận tài khoản, capability và kho; anonymous được đưa tới login MyWHMS | Chưa xác minh thì chưa hiện dữ liệu tài khoản trước |
| Xem danh sách | Tìm/lọc/phân trang đơn trong phạm vi được server cho phép; trạng thái tải/rỗng/lỗi riêng | Không đưa dữ liệu mock vào live khi API lỗi |
| Tạo Draft | Chọn kho được phép, khách hàng và `OrderDate` | Không tự chọn một kho khác nếu kho trong bản nhập bị thu hồi |
| Chọn sản phẩm | Tra cứu bằng modal/panel; giữ từ khóa, vị trí cuộn và focus hợp lý | Response tìm kiếm cũ không thay kết quả của từ khóa mới |
| Sửa dòng | Nhập quantity/price, thêm/xóa dòng, giữ `LineId` ổn định | Không dùng index mảng làm định danh dòng; không làm tròn ngầm |
| Lưu nháp | Xác minh phiên/quyền, khóa chỉnh sửa khi gửi; chỉ báo thành công với ACK hợp lệ đúng context | Double tap không gửi hai lần; mất ACK chuyển sang trạng thái chưa rõ kết quả |
| Mở lại | Retrieve theo ID server; chỉ cho sửa khi Draft và đủ quyền/phạm vi editor | Revision cũ không được thay tự động bằng revision mới để ghi đè |

Routes đề xuất:

- `/im/` chuyển tới `/im/sales/orders`.
- `/im/sales/orders` là danh sách.
- `/im/sales/orders/new` là bản nhập mới.
- `/im/sales/orders/:orderId` là đơn đã lưu.

Route definitions và liên kết phải áp dụng basename đúng một lần. Login/API giữ URL gốc như `/Account/...` và `/Services/...`, không thêm `/im`. Route mở ID không hợp lệ phải có lỗi có thể hiểu được; không đổi thành trang tạo mới. Reload deep link mở dữ liệu server; chưa có IMW-03 thì không hứa khôi phục input chưa lưu.

## 3. Thiết kế UI với Ionic

Mỗi màn được router quản lý dùng `IonPage` đúng cấu trúc. Shell dùng các thành phần Ionic phù hợp như `IonHeader`, `IonToolbar`, `IonContent`, `IonFooter`; danh sách đơn và các dòng hàng ưu tiên bố cục gọn, dễ chạm. Lookup và line editor dùng overlay thay vì tạo nhiều route cho một thao tác chọn. React Router quản lý điều hướng trong tích hợp của Ionic; không gắn thêm router cạnh tranh với `IonReactRouter`. [Ionic navigation][ionic-navigation].

Ionic có thể giữ trang trong `IonRouterOutlet`. Rời trang không đồng nghĩa component bị unmount; effect cleanup hoặc lifecycle leave không được coi là cơ chế duy nhất để xóa dữ liệu tài khoản, lưu input hay chặn Back. Store bản nhập thuộc phiên ứng dụng, nằm ngoài page có thể bị cache. Các callback enter/leave chỉ làm công việc đã định nghĩa như cập nhật view và dừng subscription; đồng bộ account/quyền diễn ra ở session boundary chung. [Ionic lifecycle][ionic-lifecycle].

Các hành vi bắt buộc của IMW-01A:

- Back khỏi lookup/line editor quay về đúng Draft và trả focus cho control mở overlay. Đóng overlay không làm mất raw input của form chính, kể cả giá trị đang nhập dở hoặc chưa hợp lệ.
- Trước thao tác **Bỏ bản nhập**, hiện xác nhận. Các nút điều hướng do app kiểm soát có thể hỏi về dữ liệu chưa lưu; browser Back/Forward trong SPA phải giữ store theo account/draft để quay lại tiếp tục.
- Không mặc định dùng `useBlocker`/`Prompt` như một guard tương thích với mọi phiên bản Ionic/React Router. Triển khai phải theo tổ hợp được pin trong Dependencies; lifecycle leave không được mô tả là một sự kiện có thể hủy navigation.
- Swipe-back tắt trong mẫu đầu cho tới khi có bằng chứng không vượt qua hành vi bảo toàn form đã chọn. `beforeunload` là cảnh báo best effort; không hứa browser/mobile OS sẽ luôn hỏi khi đóng trang.
- Khi account hoặc quyền thay đổi, che nội dung, đóng overlay chứa dữ liệu cũ và reset phần hiển thị/cache trang phù hợp. Back không được mở lại trang của account trước.

Tiêu chí UI: thao tác chính có vùng chạm mục tiêu tối thiểu 44 × 44 CSS px; control có tên truy cập; focus rõ; lỗi gắn đúng trường; tăng cỡ chữ không cắt nội dung. `IonFooter`/sticky actions có safe-area và không che ô đang nhập khi bàn phím mở. Kiểm chứng modal dài, cuộn, đổi hướng, nhập dấu tiếng Việt và keyboard focus trên thiết bị thuộc phạm vi thử. Đây là tiêu chí của sản phẩm, không phải bảo đảm tự có khi dùng Ionic.

## 4. Phạm vi nghiệp vụ

| Giai đoạn | Có trong phạm vi đề xuất | Để ngoài phạm vi này |
|---|---|---|
| IMW-01A | Fixture rõ nhãn, list/new/detail, lookup, editor, lỗi mô phỏng | Lưu SQL thật và kết luận phân quyền backend |
| IMW-01B | Cookie session, bootstrap `mobile-v1`, đọc đơn/lookup thật qua Caddy | Lệnh ghi thật |
| IMW-01C | Create/Update/Retrieve Draft, revision, session recovery, outcome unknown | Confirm/reservation; offline writes |
| IMW-01D | Artifact tĩnh, release/rollback, stop/reopen, laptop trial | Go-live và tuyên bố thiết bị thật khi chưa thử |
| IMW-02 | Confirm/Cancel/Close theo contract backend hiện có | Giao hàng, xuất kho, thu tiền, quy tắc giá mới |
| IMW-03 | Khôi phục input opt-in bằng IndexedDB với dữ liệu tổng hợp | Bật persistence production, hàng đợi ghi, PWA/offline sync |
| IMW-04 | Kiểm chứng thiết bị/pilot với phạm vi được giao cụ thể | Mặc nhiên phê duyệt rollout hoặc policy Sales mới |

Màn Draft ban đầu tạo sản phẩm vật lý bằng đơn vị cơ sở và `TaxId = null`. Đơn có thuế hoặc đơn vị chưa được editor hỗ trợ vẫn phải nhận diện được và chuyển sang chỉ xem; không xóa field rồi lưu thành một đơn khác nghĩa. Mở rộng editor phải cập nhật contract, UX và acceptance cùng nhau.

Model chỉ có những trường API thực sự lưu, gồm `OrderDate`, `UnitMeasureId` và `LineId`; không thêm trường ghi chú rồi khiến người dùng hiểu backend đã lưu. Giá gợi ý từ API giữ chuỗi decimal chính xác. Quyền sửa giá và quy tắc bảng giá không được tự suy ra từ UI. Draft chưa có tổng đã chốt phải hiện **Chưa chốt**, không chuyển `null` thành 0. Nếu sau này có tính tổng xem trước, ghi **Tạm tính**, dùng decimal phù hợp và không thay giá trị backend.

## 5. Backend và dữ liệu chính xác

Baseline hồ sơ là `chung6a8m/MyWHMS@03f70f882282daaafd5065207a0a6017d27d3df5`. Baseline được ghi nhận là nguồn đối chiếu contract; cặp client/backend chạy thực tế vẫn phải qualification riêng. [Backend baseline](../engineering/BACKEND_BASELINE.md) và [API contract](../engineering/API_CONTRACT.md) giữ chi tiết endpoint, field và provenance.

Các ràng buộc nghiệp vụ kế thừa:

- `SalesOrder` dùng Draft=1, Confirmed=2, Closed=3, Cancelled=4; không tự thêm Submitted. Lưu Draft không gọi Confirm hoặc giữ hàng. Confirm thuộc increment riêng và thực thi giao dịch ở backend. [Sales lifecycle][backend-sales].
- Kho, khách hàng, ngày đơn và ít nhất một dòng hợp lệ là dữ liệu cần có. `LineId` dương, duy nhất, giữ ổn định khi sửa/xóa/reorder. Quantity > 0; price >= 0. Giới hạn precision/scale và ID lấy từ contract; các giá trị wire yêu cầu chuỗi phải round-trip dưới dạng chuỗi, không qua JavaScript `number`. [Requests][backend-requests].
- Tổng và snapshot có thể chưa có ở Draft. Không suy ra 0 hoặc tự lấp bằng số tạm tính. [Details][backend-details].
- Server xác thực mọi request và kho. Hiển thị nút theo capability không chứng minh một vai trò Salesperson được cô lập; không tự thêm quy tắc “chỉ đơn của tôi” hoặc ownership khách hàng. [Sales row][backend-sales-row].

## 6. Phiên, lỗi và giữ phần đang nhập

Giữ bản nhập trong bộ nhớ tab theo account/draft, độc lập với page cached của Ionic và query cache. Refetch không ghi đè input đang sửa. Hết phiên trong lúc nhập cho phép phục hồi cùng account; chỉ mở lại editor sau bootstrap quyền/kho hiện hành. Account khác không được thấy hoặc gửi dữ liệu của chủ bản nhập cũ. Chi tiết state machine tại [Session and drafts](../engineering/SESSION_AND_DRAFTS.md).

Known-offline chặn trước dispatch và không tạo mutation chờ reconnect. Sau dispatch, timeout, lỗi kết nối hoặc ACK không hợp lệ có thể là kết quả chưa rõ: giữ snapshot, khóa gửi lại, hướng dẫn đối chiếu. Với Create chưa có operation receipt, tìm được đơn trông giống trong danh sách không chứng minh đó là lần Create vừa gửi. Người dùng không được dẫn tới thao tác retry có thể tạo đơn trùng.

Mặc định reload/đóng tab có thể mất input chưa lưu và các khóa trong bộ nhớ; UI nói rõ giới hạn. Các đơn đã được xác nhận lưu mở lại từ server. IMW-03 chỉ là thiết kế tiếp theo cho dữ liệu tổng hợp, cần kiểm chứng storage, account, quyền, revision, nhiều tab và mất ACK trước khi bật thử.

## 7. Nghiệm thu

Áp dụng [Acceptance matrix](../acceptance/ACCEPTANCE_MATRIX.md). Dùng ít nhất một account đủ quyền và một account bị giới hạn; ca nghiệp vụ chính phải chạy với dữ liệu tổng hợp qua backend thật. Mock, automation ở viewport mobile, Windows laptop và điện thoại thật là các nguồn bằng chứng khác nhau.

IMW-01D hoàn thành trong phạm vi laptop không tự đóng gate thiết bị hoặc pilot. Mỗi receipt ghi client SHA, backend SHA/publish profile, artifact, toolchain, dataset, origin và các giới hạn. Trạng thái hiện tại của toàn bộ runtime là **NOT_VERIFIED**.

[source-product]: https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/docs/product/MOBILE_SALES_MVP.md
[ionic-navigation]: https://ionicframework.com/docs/react/navigation
[ionic-lifecycle]: https://ionicframework.com/docs/react/lifecycle
[backend-sales]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Sales/Services/SalesOrders.cs
[backend-requests]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Sales/SalesRequests.cs
[backend-details]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Sales/SalesDetails.cs
[backend-sales-row]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Sales/SalesOrderRow.cs
