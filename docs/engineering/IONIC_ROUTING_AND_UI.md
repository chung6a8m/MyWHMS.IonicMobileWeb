# Ionic routing, lifecycle và UI

Thiết kế cho bộ ứng viên Ionic **9.1.0**, React Router **7.18.7**; xem [Dependencies](DEPENDENCIES.md). Những yêu cầu dưới đây cần được hiện thực và chứng minh ở IMW-01A/B/C, chưa có runtime PASS.

## 1. Một cấu trúc router rõ ràng

Gọi `setupIonicReact` một lần, nạp CSS core/structure/typography và theme theo tài liệu Ionic, dùng một `IonApp`. `IonReactRouter` thay vai trò `BrowserRouter`; không bọc thêm BrowserRouter hoặc RouterProvider. `IonRouterOutlet` quản lý route transitions/cached pages. Mỗi leaf page render `IonPage` với header/content/footer phù hợp. [Navigation][navigation] · [Quickstart][quickstart].

Cấu trúc route dự kiến (đoạn thiết kế, chưa là source đã chạy):

```tsx
<IonApp>
  <SessionBoundary>
    <IonReactRouter basename="/im">
      <IonRouterOutlet swipeGesture={false}>
        <Route path="/sales/orders" element={<SalesOrderListPage />} />
        <Route path="/sales/orders/new" element={<SalesOrderNewPage />} />
        <Route path="/sales/orders/:orderId" element={<SalesOrderDetailPage />} />
        <Route path="/" element={<Navigate to="/sales/orders" replace />} />
        <Route path="*" element={<NotFoundPage />} />
      </IonRouterOutlet>
    </IonReactRouter>
  </SessionBoundary>
</IonApp>
```

Imports/props phải qua typecheck của versions được pin. Tránh route splat/nested outlet khi mẫu chưa cần. Nếu sau này có nested outlet/tab stacks, áp dụng đúng cấu trúc version đang dùng và thêm ca Back/cross-tab; không suy từ lịch sử tuyến tính của mẫu.

`Vite base='/im/'` giải quyết URL assets; `basename='/im'` giải quyết URL router. Điều hướng nội bộ tới `/sales/orders/...`; login return URL ngoài SPA tới `/im/`. Không thêm prefix hai lần. `new` không bị parse như một numeric order ID; ID lớn trong params giữ nguyên string.

## 2. Page lifecycle và session boundary

Ionic có thể giữ page cũ trong DOM để hỗ trợ transitions. Enter/leave khác mount/unmount; hook lifecycle thường gắn routed component, không tự lan tới mọi child. [Ionic lifecycle][lifecycle].

| Sự kiện | Công việc phải làm | Điều phải tránh |
|---|---|---|
| Page enter/foreground | Xác nhận context qua coordinator; refetch khi phù hợp; lấy draft đang có từ store | Refetch ghi đè form dirty hoặc phát lại save |
| Page leave | Dừng subscriptions riêng của view, giữ input vào store liên tục từ trước | Chỉ chờ unmount mới lưu input/xóa dữ liệu |
| Account mismatch/inactive/logout | Che nội dung ngay; tăng generation; bỏ request cũ; dismiss overlays; reset account subtree/cache | Redirect đơn thuần rồi cho Back mở DOM tài khoản trước |
| Thu hồi quyền/kho | Chặn action, che dữ liệu không còn được phép, quarantine draft đúng owner | Tự đổi kho, cấp quyền hoặc chuyển draft sang account khác |
| Response muộn | So generation/account/authorization trước mọi UI side effect | Toast success, điều hướng hoặc cập nhật revision từ request cũ |

Trước khi document bị suspend, boundary phải che/khóa vùng dữ liệu đồng bộ khi nhận pagehide hoặc visibility hidden; giữ mask sau pageshow/foreground đến khi revalidation hoàn tất. Chỉ đợi bootstrap bất đồng bộ trong pageshow có thể để DOM từ bfcache hiện lại. Kiểm chứng bằng document thật có pageshow.persisted === true, account A trước khi rời và B khi quay về; fresh browser context không thay thế ca này. Nếu browser không vào bfcache, ghi NOT_VERIFIED thay vì coi là PASS. Không bảo đảm che các ảnh snapshot do OS tạo. [Bfcache lifecycle](https://web.dev/articles/bfcache).

Dùng một boundary ổn định nằm ngoài subtree cần reset. State draft cũ nếu cần giữ để phục hồi phải nằm ở vùng quarantine không render cho account khác. Khi đổi account, reset/remount toàn bộ router/outlet và overlay thuộc account, không chỉ key một component con. Không dùng localStorage làm nơi lưu session/credential.

## 3. Bảo toàn input không phụ thuộc router blocker

**IonReactRouter 9.1.0 dùng BrowserRouter. React Router 7.18.7 `useBlocker` yêu cầu DataRouterContext.** Vì vậy không gắn trực tiếp hook này, không thêm một RouterProvider thứ hai để làm nó hết lỗi. `useIonViewWillLeave` cũng không phải callback có thể trả false để hủy navigation. Đây là kết luận đối chiếu [IonReactRouter source][ionic-router-source] với [React Router hooks source][rr-hooks].

Thiết kế foundation dùng **DraftStore cấp ứng dụng**, ngoài page: key gồm account và draft identity. Input cập nhật store ở mọi thay đổi raw input, kể cả chuỗi rỗng, tạm chưa hợp lệ, dấu decimal đang gõ và giá trị đang sửa lỗi; validation quyết định khả năng gửi, không quyết định việc giữ input. Không đợi blur hoặc page leave. Server draft dùng `existing:<Id>`; draft mới có `new:<UUID>` tạo một lần. Khi route mới được mở lại trong cùng document, UI cho tiếp tục bản đang nhập; không tự bỏ store và tạo trống. Route state có thể chứa draft key nhưng không phải nguồn duy nhất giữ dữ liệu.

| Loại rời màn | Hành vi cần đạt |
|---|---|
| Nút Back/điều hướng do app quản lý | Qua navigation coordinator; có thể ở lại hoặc giữ draft để rời. Chỉ lệnh Bỏ bản nhập xác nhận rõ mới xóa nội dung. |
| Back/Forward của browser trong SPA | Store vẫn còn; quay lại editor phục hồi đúng owner/draft. Không tuyên bố browser Back luôn bị chặn. |
| Đóng lookup/modal | Quay đúng editor, giữ input và trả focus; back event không vừa đóng modal vừa bỏ editor. |
| Swipe-back | Tắt trong mẫu đầu; chỉ bật sau khi thử đủ account/draft/overlay. |
| Reload/tab close/hard navigation | `beforeunload` cảnh báo best effort khi dirty; nói rõ phần chưa lưu có thể mất. |
| OS thu hồi tab/bfcache/khôi phục trang | Không hứa durability; kiểm chứng lại session khi pageshow/foreground trước khi lộ hoặc ghi dữ liệu. |

`OutcomeUnknown` thuộc store operation riêng, không bị xóa bởi việc bỏ editor/nội dung hoặc đổi route. Trong tab còn sống, tạo lại page không làm lần gửi chưa rõ kết quả thành `idle`. Xem [Session and drafts](SESSION_AND_DRAFTS.md) cho recovery. Chưa có storage đã được duyệt thì hard reload có thể làm mất input và lock trong bộ nhớ; UI cảnh báo trước và không mô tả quy trình là exactly-once.

## 4. Form và control

Ionic controls là lựa chọn đầu tiên. Tích hợp React Hook Form bằng wrapper/Controller khi control dùng custom event; chọn `ionInput` cho thay đổi input cần cập nhật ngay, còn commit/selection phải theo event đúng control. Không đăng ký cả hai event để gửi cùng một mutation hai lần.

`DecimalInput` nhận `value: string`, `onChange(raw: string)`. Dùng dạng text với `inputMode="decimal"`; raw `'1,'`, `'1.'` và chuỗi dài phải giữ được để sửa. Canonical wire decimal chỉ tạo sau validation, không qua `Number`/`parseFloat`. Ngày dùng chuỗi `yyyy-MM-dd`, picker chỉ đổi calendar date; không round-trip UTC khiến lệch ngày. Không tạo Notes hoặc field backend không lưu.

Form có một chủ sở hữu state; Query dữ liệu chỉ hydrate form mới hoặc theo quyết định reload rõ ràng. Toast thành công sau ACK hợp lệ và context còn đúng; không báo saved chỉ vì button animation hoặc promise resolve một JSON lỗi.

## 5. Modal, focus và Back

Ưu tiên một `IonModal` lookup dùng lại ở một thời điểm; không dựng nhiều overlay giữ bảng khách hàng trong DOM. `isOpen` là trạng thái một chiều, reset sau `onDidDismiss`. `canDismiss` xử lý xác nhận bỏ thay đổi overlay. Với sheet modal, cần xem điều kiện breakpoint `0` của swipe dismissal; không hứa mọi gesture tự gọi confirm. Giữ focus trap mặc định. Với Ionic 9, đặt aria-label cho IonModal (hoặc htmlAttributes của controller) và kiểm tra accessible name của dialog trong shadow root; aria-labelledby/aria-describedby trên host không tự gắn được vào dialog bên trong. Kiểm chứng focus trở về control đã mở. [Modal docs][modal].

Hết quyền/đổi account có ưu tiên đóng/mask overlay so với dialog dirty thông thường. Boundary phải dọn overlay ngay, không chờ người dùng xác nhận giữ lại popup chứa dữ liệu cũ. Modal error và account guard không tạo vòng lặp mở lại ở page enter.

Khi overlay tham gia browser history, navigation coordinator phải đánh dấu trạng thái overlay và tiêu thụ Back đúng một lần. Đóng bằng X rồi Back không được tạo entry ma hoặc thoát hai cấp. Nếu không dùng history entry, kiểm chứng cơ chế Back được chọn vẫn cho cùng kết quả; không cài nhiều listener cạnh tranh.

## 6. Layout và localization

Mẫu ưu tiên mật độ vừa đủ cho thao tác kho/bán hàng: header ngắn, summary rõ, danh sách dòng có quantity/price/UOM, action chính trong footer không che input. Dùng safe-area CSS variables theo Ionic, thử keyboard trên Android/iOS thực tế trước nghiệm thu thiết bị. Vùng chạm tối thiểu 44×44 CSS px là tiêu chí dự án.

Message dictionaries vi/en quản lý label nghiệp vụ, lỗi, nút, picker và accessibility names. Không hardcode tiếng Anh trong các imperative alert/toast. Format số/ngày chỉ phục vụ display; wire format giữ invariant. Tăng text size, screen reader, focus và contrast có ca chọn lọc; không suy từ UI toolkit rằng đã đáp ứng tất cả accessibility.

## 7. Test phải có

- Direct route `/im/sales/orders/9007199254740993`, refresh, basename một lần; Back fallback khi không có history nội bộ.
- Enter/leave editor nhiều lần, chỉ một subscription/coordinator; input vẫn chính xác, pending/unknown outcome không reset.
- Account A đang ở hidden page/overlay, chuyển B từ tab khác: che/đóng/reset; Back không render dữ liệu A; late ACK không có side effect.
- Lookup/modal Back, X rồi Back, accessible name, focus trap/return; dirty decimal và nhiều dòng không mất khi modal đóng.
- In-app exit, browser Back/Forward và disabled swipe có hành vi đúng bảng; reload cảnh báo được ghi theo giới hạn browser.
- Typecheck, browser emulation và thiết bị thật có evidence riêng. Unit DOM tests không đủ chứng minh Shadow DOM, layout, page transitions hoặc mobile keyboard.

[quickstart]: https://ionicframework.com/docs/react/quickstart
[navigation]: https://ionicframework.com/docs/react/navigation
[lifecycle]: https://ionicframework.com/docs/react/lifecycle
[ionic-router-source]: https://github.com/ionic-team/ionic-framework/blob/v9.1.0/packages/react-router/src/ReactRouter/IonReactRouter.tsx
[rr-hooks]: https://github.com/remix-run/react-router/blob/react-router%407.18.7/packages/react-router/lib/hooks.tsx
[modal]: https://ionicframework.com/docs/api/modal
