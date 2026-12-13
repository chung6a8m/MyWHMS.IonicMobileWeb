# Phiên, bản nhập và đối chiếu kết quả ghi

Ngày lập: **2026-12-14**. Đây là contract thiết kế cho MyWHMS.IonicMobileWeb; chưa có runtime được nghiệm thu. Kế thừa các kiểm soát từ [hợp đồng session của MobileWeb][source-session], bổ sung trách nhiệm đối với cached pages và overlays của Ionic. Backend baseline: `03f70f882282daaafd5065207a0a6017d27d3df5`; shape API được quản lý tại [API_CONTRACT.md](API_CONTRACT.md).

## 1. Ranh giới trạng thái

| Loại trạng thái | Chủ sở hữu | Quy tắc |
|---|---|---|
| Danh tính, quyền, kho, phiên | Backend; client giữ snapshot đã xác minh | Không coi cache hoặc BroadcastChannel là nguồn thẩm quyền |
| Dữ liệu server đã đọc | TanStack Query, phân vùng theo account/contract/warehouse và bộ lọc cần thiết | Refetch không ghi đè form đang sửa; xóa/quarantine khi context không còn hợp lệ |
| Input chưa lưu | DraftStore trong bộ nhớ ứng dụng, keyed theo account + draft key hoặc document ID | Nằm ngoài routed page; quay lại trong SPA không làm mất input do Ionic thay cache |
| UI page/overlay | Ionic và local component state | Không giữ một bản form nghiệp vụ thứ hai; không chứa dữ liệu account cũ khi boundary khóa |
| Kết quả ghi chưa rõ | Registry theo account/draft hoặc account/document, độc lập page | Rời route hoặc đóng modal không xóa khóa gửi lại |
| Bản khôi phục bền | Chỉ IMW-03 opt-in sau qualification | Namespace riêng, không dùng chung records với MobileWeb `/m/` |

DraftStore giữ nguyên input người dùng cùng revision gốc và trạng thái gửi, độc lập với kết quả validation. Mỗi thay đổi phải giữ cả chuỗi đang nhập dở hoặc không hợp lệ như `''`, `'-'`, `'0,'` và giá trị quá scale; không chỉ lưu bản DTO đã parse hợp lệ hoặc thay chúng bằng giá trị trước đó. Chuyển page/đóng overlay/refresh phiên không được làm mất ký tự cuối vì snapshot cập nhật chậm. Chuẩn hóa và kiểm tra để tạo payload là bước riêng khi Save; ID/decimal không qua JavaScript `number`. Snapshot chưa lưu không được nhập vào Query cache rồi coi là dữ liệu server. Phiên auth và visibility của trang là hai chiều khác nhau.

## 2. Authentication, CSRF và account binding

Backend dùng cookie `.AspNetAuth`, ticket 30 phút và sliding expiration; trạng thái active được kiểm tra phía server. Client không đọc auth cookie, không thêm JWT hoặc lưu credential. Transport dùng URL cùng origin và `credentials: 'same-origin'`. TLS/proxy/cookie cần kiểm chứng qua [Deployment](DEPLOYMENT.md), không suy ra từ việc static shell tải thành công. [Startup][backend-startup].

Khi mở ứng dụng chưa có input, gọi bootstrap `mobile-v1`; anonymous chuyển tới login MyWHMS với return URL nội bộ dưới `/im/`. Sau login, bootstrap lại trước khi hiện dữ liệu. Khi phiên hết trong lúc nhập, dùng luồng reauthentication trong SPA để giữ DraftStore, hoặc cảnh báo rõ nếu một thao tác thực sự rời document. Password chỉ nằm trong form đang sử dụng và được xóa sau thao tác.

Mỗi protected request gửi `X-MyWHMS-Account` bằng UserId đã xác minh cho context đó. Mọi POST thuộc contract, kể cả endpoint đọc dùng POST, gửi `X-CSRF-TOKEN` từ cookie `CSRF-TOKEN` hiện hành. Trước login recovery, `GET /Account/SessionStatus?refreshToken=true` cấp token cần cho luồng login; sau login refresh CSRF, identity, quyền và kho. `SessionStatus` phản ánh danh tính cookie hiện hành: nếu account đó khác chủ bản nhập thì khóa ngay. [Session status][backend-session].

Adapter đọc status, content type, `X-MyWHMS-Session-Error` và `Error.Code`; không mặc định mọi lỗi là JSON. Protected session filter phân biệt 401/`NotLoggedIn`, 409/`AccountChanged`, 400/`AntiforgeryRejected`. Với account inactive, header có `AccountInactive` trong khi error code có thể là `NotLoggedIn`. Login tài khoản ngừng hoạt động trả `Error.Code: "InactivatedAccount"`; ánh xạ về cùng trạng thái inactive, phân biệt với header `AccountInactive` ở protected services. Login cũng có thể bị rate limit hoặc antiforgery rejection. Không báo “sai mật khẩu” cho mọi tình huống và không biến HTML login thành ACK thành công. [Session filter][backend-filter] · [Login][backend-login].

## 3. Session boundary và cached pages của Ionic

Ionic có thể giữ các trang sau khi navigation; `useEffect` mount/unmount không tương đương enter/leave của màn hình. `useIonViewWillEnter`/`useIonViewWillLeave` chỉ dùng theo nghĩa lifecycle của Ionic, không phải auth boundary hoặc cancelable navigation guard. [Ionic lifecycle][ionic-lifecycle].

Session boundary dùng một generation tăng khi identity/scope trở nên không còn tin cậy hoặc thay đổi. Mỗi request/snapshot ghi generation đã gửi. Response cũ không được gán ID, revision, input, toast, overlay hoặc navigation vào context mới. Abort giúp giảm công việc nhưng không chứng minh một mutation chưa được server thực hiện.

Quy trình khi account đổi, logout hoặc quyền bị thu hồi:

1. Che vùng dữ liệu nghiệp vụ và khóa mutation trước khi khởi động kiểm tra mới.
2. Dừng subscription/query không còn phù hợp, loại cache theo account/scope; cô lập DraftStore của chủ cũ. Khi quyền đọc mất, bản nhập chứa dữ liệu đó cũng không hiện cho người dùng.
3. Đóng tất cả overlay nghiệp vụ, kể cả overlay được tạo ngoài page; reset authenticated outlet/tree hiển thị theo generation để lịch sử Back không mở lại cached page cũ.
4. Bootstrap mới; chỉ hiện nội dung của account đã xác minh và kho/quyền hiện hành. Khôi phục DraftStore cũ chỉ khi đúng account gốc và đủ quyền đọc/sửa/phạm vi cần thiết.

DraftStore nằm ngoài phần outlet bị reset để phục hồi input cùng account khi hợp lệ; điều đó không cho phép app tiếp tục render nội dung đã quarantine. Kiểm tra phải bao gồm DOM/page ẩn, overlay portal và response tới muộn, không chỉ màn hình đang thấy.

`BroadcastChannel("MyWHMS.Session")` dùng chung với MVC và payload tương thích là chuỗi chính xác `"changed"`; native listener bỏ qua object hoặc chuỗi khác. Thông điệp chỉ kích hoạt xác minh server, không mang credential và không là nguồn authority. Các namespace draft/storage riêng có prefix `imw`, tránh va chạm với client `/m/`. Khi channel không khả dụng, visibility, `pageshow`/bfcache và preflight vẫn phải giữ hành vi đúng. [Session manager][backend-manager].

Bfcache có thể khôi phục DOM/heap của document cũ trước khi bootstrap bất đồng bộ hoàn tất. [Bfcache][web-bfcache]. Vì vậy phải **che đồng bộ dữ liệu và khóa ghi ngay trong `pagehide` hoặc khi `visibilitychange` chuyển sang hidden**, trước khi document bị suspend. Cơ chế mask phủ cả routed pages và overlay portals; không chỉ lên lịch một React state update rồi chờ render sau. Giữ nguyên DraftStore và dấu operation, tăng/invalidate generation của context hiển thị để ACK cũ không mở mask hoặc tạo success UI.

Khi nhận `pageshow` hoặc trở lại foreground, giữ mask/khóa đến khi xác minh account/quyền/kho hoàn tất. Nếu vẫn đúng account và đủ quyền thì mới hiện lại input nguyên dạng; nếu đổi account thì thực hiện reset/quarantine như trên. Che sau khi bootstrap đã bắt đầu không thay thế việc che trước suspend. Cơ chế này cần bằng chứng với document thực sự được bfcache restore (`pageshow.persisted === true`); mở browser context mới hoặc tải lại một document khác không chứng minh hành vi đó. Nếu môi trường thử không đưa trang vào bfcache thì ghi ca bfcache **NOT_VERIFIED**. Không bảo đảm hệ điều hành luôn phát các sự kiện này hoặc không chụp preview/snapshot trước đó; các giới hạn OS được ghi riêng. [Page lifecycle][web-lifecycle].

Mặc định thiết kế: refresh trước mutation nếu snapshot hơn 60 giây, ticket hết hạn hoặc đang có check; dùng chung promise cho check đồng thời. Khi tab/route trở lại foreground, khóa cho đến khi kiểm tra cần thiết hoàn tất. Đây là ngưỡng phía client, không phải lời hứa backend giữ quyền 60 giây. Server vẫn kiểm tra từng request.

## 4. State machine

| State | Hiển thị và thao tác |
|---|---|
| `bootstrapping` / `checking` | Chưa cho ghi; không hiện dữ liệu chưa được xác minh |
| `ready` | Hiện dữ liệu đúng account/scope; capability điều khiển UX, server vẫn quyết định |
| `unavailable` | Báo không kiểm tra được kết nối; giữ input trong RAM, khóa ghi; không giả lập logout |
| `reauthenticating` / `NotLoggedIn` | Giữ input theo chủ; xác thực lại trước khi mở editor |
| `AccountChanged` / `AccountInactive` | Che dữ liệu cũ; đóng overlay và reset outlet; không gắn form cũ cho account mới |
| `AccessRevoked` / `WarehouseScopeDenied` | Khóa/che phần dữ liệu bị thu hồi; không tự chuyển đơn sang kho khác |
| `saving` | Giữ snapshot hiển thị, khóa sửa header/dòng và ngăn dispatch lần hai |
| `OutcomeUnknown` | Giữ payload/revision đã gửi, khóa gửi lại; chỉ cho các bước đối chiếu phù hợp |

Một lượt preflight do Save khởi tạo có thể tiếp tục chính lần bấm đó nếu account và scope được xác minh vẫn khớp. Context thay đổi thì dừng lượt bấm; người dùng thao tác mới sau khi xem màn đã xác minh. Tự phục hồi phiên không có nghĩa tự replay mutation cũ.

## 5. Điều hướng, overlay và bản nhập

DraftStore là cơ chế giữ input khi chuyển route trong SPA. Các nút do app kiểm soát hỏi trước thao tác có thể bỏ input; nút **Bỏ bản nhập** phải xác nhận. Browser Back/Forward không được coi là luôn có thể chặn bằng guard. Khi quay lại đúng draft key, editor lấy input đang giữ và xác minh quyền/data cần thiết trước khi mở.

Không dùng `useBlocker`/`Prompt` nếu router được pin không hỗ trợ trong cấu hình Ionic hiện tại; `IonReactRouter` và API data-router không được ghép tùy ý. Swipe-back tắt cho đến khi qualification chứng minh hành vi mong muốn. `beforeunload` chỉ là cảnh báo best effort cho rời document, không bảo đảm browser/mobile OS sẽ gọi hoặc cho hủy. Mặc định refresh/đóng tab có thể mất input và khóa trong bộ nhớ; IMW-03 là phạm vi riêng.

Modal có state mở/đóng đồng bộ với sự kiện dismiss; back/escape và thao tác hủy trả focus về control phù hợp. `canDismiss` có thể dùng cho xác nhận bỏ sửa cục bộ của modal theo phiên bản Ionic đã chọn, nhưng account/session boundary phải đóng overlay chứa dữ liệu cũ kể cả khi modal thường yêu cầu xác nhận. Không để một discard prompt giữ dữ liệu account A trên màn account B. Giữ focus trap mặc định và tên truy cập theo API Ionic. [Ionic modal][ionic-modal].

## 6. Dispatch và acknowledgement

Mutation cấu hình `retry: false`, `networkMode: 'always'`, có known-offline guard trước dispatch và không có persist/resume queue. `retry: false` riêng lẻ chưa chứng minh không có mutation bị pause rồi gửi sau reconnect. Read retry có giới hạn chỉ áp dụng cho endpoint thực sự đọc. Browser báo online không chứng minh mạng đến server hoạt động.

Mỗi lần Save khóa input, giữ snapshot và revision gửi đi; timeout thiết kế 30 giây phải được pin/test khi triển khai. Chỉ báo thành công nếu ACK đúng schema có `Id`, `Revision`, `State` và generation còn khớp. ACK của context cũ có thể cần ghi nhận để đối chiếu cho chủ cũ, nhưng không được mở editor, hiện toast hoặc điều hướng trong context mới. Sau ACK Update, chờ Retrieve revision đã nhận hoặc mới hơn trước khi tiếp tục sửa.

| Kết quả | Hành vi |
|---|---|
| Validation hoặc từ chối business rõ ràng | Giữ input, gắn lỗi đúng vị trí; cho sửa khi quyền/context còn hợp lệ |
| Phiên/CSRF từ chối trước action | Phục hồi context; lần gửi mới do người dùng chủ động |
| `SalesOrderRevisionConflict` | Giữ input và revision gốc để đối chiếu; không thay revision rồi gửi lại tự động |
| Timeout/mất mạng/5xx/ACK hỏng sau dispatch | `OutcomeUnknown`; không kết luận “chưa lưu” |
| Known-offline trước dispatch | Không gửi, không xếp hàng; reconnect không tạo mutation |

Create/Update của SalesOrder tại baseline chưa có operation receipt để đối chiếu chắc chắn tương đương lệnh có idempotency khác. Update biết ID nên có thể Retrieve, nhưng revision tăng chỉ cho biết trạng thái server đã tiến lên, không chứng minh thao tác nào gây ra. Create mất ACK không được tự retry hoặc tự gắn một đơn có vẻ trùng từ danh sách. [Sales endpoints][backend-sales] · [Recovery backend][backend-ux].

Người dùng có thể xem riêng **Bản nhập trong tab** để so với server khi đúng account, còn quyền đọc/sửa/danh mục và có phạm vi cho cả kho bản nhập lẫn kho đơn hiện tại. Xóa nội dung cục bộ không tự xóa khóa một lệnh chưa đối chiếu. Không reset/reseed DB để tạo một kết quả “sạch” thay cho đối chiếu.

## 7. IMW-02 — Confirm, Cancel và Close

IMW-02 đã chạy kiểm chứng trên laptop. Các lệnh dùng cùng account/CSRF/preflight/revision và người dùng xác nhận trên bản đã lưu. Dirty form hoặc Save pending phải được xử lý trước. Một lệnh đang chạy khóa các lệnh khác của cùng account/document trong tab, kể cả khi page bị rời rồi mở lại. [IMW-02 receipt](../acceptance/IMW-02.md).

ACK hợp lệ cho phép báo lệnh đã được nhận theo contract rồi Retrieve hiện hành. Mất ACK giữ khóa và cho tải lại; revision tăng làm revision đã gửi hết hiệu lực, nhưng trạng thái hiện tại có thể do người khác thay đổi. Nếu revision chưa tăng hoặc Retrieve lỗi, giữ khóa. Reconnect, reauth và enter page không tự gửi lại lệnh.

`SalesOrderPendingDeliveries` khóa Cancel/Close cho tới khi đọc lại thành công và `HasOpenDeliveries: false`; không chỉ dựa vào revision đơn vì trạng thái phiếu giao có thể thay đổi riêng. Chỉ mở thao tác phù hợp trạng thái/quyền mới, và lần gửi tiếp theo do người dùng chủ động. Ca này cần bằng chứng thật ở IMW-02.

## 8. IMW-03 — IndexedDB opt-in, dữ liệu tổng hợp

IMW-03 đã được kiểm chứng trên laptop. Mặc định demo/live dùng bộ nhớ tab. Cờ `VITE_IMW_DRAFT_RECOVERY=true` chỉ bật trong live với dữ liệu tổng hợp. Trial artifact ghi trạng thái cờ trong manifest và entry HTML. IndexedDB `imw.drafts.v1` có namespace riêng. [IMW-03 receipt](../acceptance/IMW-03.md).

Thiết kế yêu cầu:

- Chỉ restore sau bootstrap đúng account, đủ quyền đọc/sửa/danh mục và xác minh kho. Với đơn có ID, phải Retrieve hiện hành dù Query cache còn dữ liệu cũ; kiểm tra cả kho server và kho input.
- Lưu nguyên input, kể cả chuỗi nhập dở/không hợp lệ, revision gốc, line counter, schema/record version, expiry và các dấu đối chiếu tối thiểu. Validation không quyết định có giữ input hay không. Không lưu credential, CSRF, auth cookie hoặc hàng đợi mutation.
- Nội dung hết hạn sau 24 giờ kể từ lần ghi cục bộ cuối, bị loại khi client mở vùng lưu trữ lần sau. Dấu operation chưa rõ kết quả được quản lý riêng, không hết khóa chỉ vì nội dung đã hết hạn/xóa.
- Ghi snapshot dùng compare-version trong cùng transaction IndexedDB; tombstone/version ngăn tab cũ khôi phục nội dung đã xóa. Record hỏng hoặc schema không hỗ trợ phải khóa restore/write và báo rõ, không đoán nội dung.
- Ghi dấu pending trước dispatch. Nếu không ghi được hoặc context đổi trước gửi thì không gửi. ACK/từ chối rõ chỉ hoàn tất đúng định danh operation; không dọn khóa của lần gửi khác hoặc tab khác.
- Persistence lỗi sau ACK phải báo phần server đã lưu và phần local chưa hoàn tất. Thử hoàn tất local không gọi Create/Update. Nếu thiết kế thêm ACK marker dự phòng, namespace/field/lifetime và ca hai storage cùng lỗi phải được qualification riêng.
- Input mới hơn còn trong RAM không bị snapshot cũ đè khi refresh phiên hoặc nhận ACK tab khác. Hai tab xung đột version giữ nội dung riêng và khóa ghi tiếp cho tới khi người dùng đối chiếu.
- Update chỉ mở lại sau Retrieve và lựa chọn dùng bản server phù hợp. Create mất ACK chưa có receipt thì giữ khóa slot tạo mới chưa đối chiếu. Không tự có idempotency chỉ vì local store có operation ID.

Storage thuộc origin/browser profile. Xóa dữ liệu website, private mode hoặc cơ chế thu hồi storage có thể làm mất cả input và dấu đối chiếu. Đó là giới hạn phải hiển thị và kiểm chứng, không phải bảo đảm durability. PWA, offline synchronization và OS tab eviction thật không thuộc IMW-03 mặc định.

## 9. Bằng chứng cần có

[Acceptance matrix](../acceptance/ACCEPTANCE_MATRIX.md) định danh các ca phiên, account, cached pages, modal, stale response, lost ACK và persistence. IMW-01A chỉ tạo bằng chứng fixture; IMW-01B/C và các increment sau cần HTTP/browser thực với backend đã định danh. Không cache API người dùng bằng service worker trong MVP.

Receipt bỏ password, cookie, CSRF và dữ liệu thật; ghi SHA client/backend, publish profile, dataset, browser/device, origin, lệnh và kết quả. Kết quả viewport mobile không thay thử điện thoại; output tài liệu không tạo runtime PASS.

[source-session]: https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/docs/engineering/SESSION_AND_DRAFTS.md
[ionic-lifecycle]: https://ionicframework.com/docs/react/lifecycle
[ionic-modal]: https://ionicframework.com/docs/api/modal
[web-bfcache]: https://web.dev/articles/bfcache
[web-lifecycle]: https://developer.chrome.com/docs/web-platform/page-lifecycle-api
[backend-startup]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Initialization/Startup.cs
[backend-session]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Membership/Account/AccountPage.Session.cs
[backend-filter]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Common/Authentication/SessionRequestFilter.cs
[backend-login]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Membership/Account/AccountPage.cs
[backend-manager]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Common/Authentication/SessionManager.ts
[backend-sales]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Sales/SalesEndpoints.cs
[backend-ux]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/docs/engineering/WHMS-UX-01-SESSION.md
