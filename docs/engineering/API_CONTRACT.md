# API contract cho IonicMobileWeb

Đối chiếu backend **`03f70f882282daaafd5065207a0a6017d27d3df5`** ngày **2026-12-14**, theo [Backend baseline](BACKEND_BASELINE.md). `mobile-v1` đã triển khai trong MyWHMS; client Ionic chưa có adapter hoặc execution evidence. Tài liệu MobileWeb cũ được dùng làm bản đồ contract, không chuyển các ca PASS của nó sang client này.

## 1. Transport chung

Client gọi đường dẫn gốc cùng origin `/Services/...` hoặc `/Account/...`; không thêm `/im`, không gọi thẳng cổng backend. Dùng cookie hiện hữu (`credentials: 'same-origin'`), CSRF token hiện hành từ cookie `CSRF-TOKEN` qua header `X-CSRF-TOKEN` cho **mọi POST**, kể cả List/Retrieve là thao tác đọc. Sau initial bootstrap, gửi `X-MyWHMS-Account` đúng **string UserId** đã bind. [Backend contract][backend-contract] · [Session filter][session-filter].

PascalCase giữ đúng DTO. Không thêm wrapper `data`, không đổi save body thành `SaveRequest.Entity`. Kiểm tra status, content type, JSON `Error`, header `X-MyWHMS-Session-Error` và schema endpoint. HTTP 200 + HTML login hoặc ACK thiếu field không là success. Không dùng localStorage, VITE variables hoặc logs để chứa credential/token.

## 2. Bootstrap `mobile-v1`

`GET /Services/Mobile/V1/Bootstrap`:

```ts
type MobileBootstrapV1 = {
  SchemaVersion: 1;
  ApiContractVersion: 'mobile-v1';
  UserId: string;
  Username: string;
  DisplayName: string;
  Permissions: string[];
  Capabilities: {
    CanReadSalesDrafts: boolean;
    CanCreateSalesDraft: boolean;
    CanUpdateSalesDraft: boolean;
  };
  Warehouses: { Id: number; Name: string }[];
  IssuedUtc: string | null;
  ExpiresUtc: string | null;
};
```

Initial request có thể chưa biết expected-account. Sau khi bind, mọi protected call và lần recheck dùng ID đó; mismatch không được trả context mới vào editor cũ. Success trả `no-store`, cấp CSRF cookie hiện hành và là passive check không gia hạn ticket. Thời gian lấy từ ticket, không tự tính expiry giả. Unsupported version path 404, unexpected SchemaVersion/ApiContractVersion hoặc thiếu field bắt buộc đều khóa ghi và báo không tương thích. [Controller][bootstrap].

Capabilities ánh xạ View/Create/Update; `Warehouses` là danh sách kho đọc được, không chứng minh mọi quyền ghi. `Permissions` là quyền hiệu lực, không phải danh sách role membership. Dùng gate UI để hướng dẫn người dùng; server vẫn quyết định từng request.

## 3. Endpoint và shape

| Endpoint | Request / response | Quyền hoặc giới hạn |
|---|---|---|
| `GET /Account/SessionStatus` | UserId, IssuedUtc, ExpiresUtc, AccountInactive; `refreshToken=true` lấy CSRF trước reauth | Phản hồi vẫn phải so account; không dùng nó thay `mobile-v1` cho live bootstrap |
| `POST /Account/Login` | `{ Username, Password }`, ServiceResponse | Initial login ưu tiên MVC return URL; in-place reauth phải có CSRF/account binding và không lưu password |
| `POST /Services/Sales/SalesOrder/List` | Serenity ListRequest → Entities, paging | Warehouse:View + scope, có thể chứa non-Draft |
| `POST /Services/Sales/SalesOrder/Retrieve` | `{ Id }` → `{ Entity, Lines, HasOpenDeliveries }` | Warehouse:View + scope; không chỉ Entity |
| `POST /Services/Sales/SalesOrder/Create` | Flat SalesOrderSaveRequest, bỏ Id/Revision → `{ Id, Revision, State }` | Warehouse:Create + scope, validations |
| `POST /Services/Sales/SalesOrder/Update` | Flat request có Id/Revision → ACK | Warehouse:Update + old/new warehouse scope, Draft/revision guard |
| `POST /Services/MasterData/Customer/List` | ListRequest → Entities/TotalCount | MasterData:Read; danh mục chung, không “khách hàng của tôi” |
| `POST /Services/MasterData/Product/List` | Base UOM, UnitPriceText, physical filter | MasterData:Read |
| `POST /Services/MasterData/UnitMeasure/List` | Lookup UOM | Quyền danh mục hiện có; mẫu chưa mở conversion |

Nguồn: [Account/session][session], [Account login][account], [Sales endpoints][sales-endpoints], [Sales DTO][sales-dto], [Sales details][sales-details], [lookup contract][backend-contract]. Login return URL mặc định `/Account/Login?returnUrl=%2Fim%2F`, phải thử thực tế qua Caddy và chỉ nhận return path nội bộ đã xác minh.

## 4. Shape ghi và precision

```ts
type SalesOrderLineRequest = {
  LineId: string;
  ProductId: number;
  UnitMeasureId: number;
  Quantity: string;
  UnitPrice: string;
};
type SalesOrderSaveRequest = {
  Id?: string;
  Revision?: string;
  WarehouseId: number;
  CustomerId: number;
  OrderDate: string;
  TaxId: number | null;
  Lines: SalesOrderLineRequest[];
};
type SalesDocumentResponse = {
  Id: string;
  Revision: string;
  State: 1 | 2 | 3 | 4;
};
```

Đây là shape cần adapter giữ; Create bỏ cả Id và Revision, Update có cả hai. Mẫu đầu chỉ cho `TaxId: null` và base UOM. Không gửi labels, productFacts, unsupported flags hoặc Notes. [DTO source][sales-dto].

| Field | Quy tắc |
|---|---|
| Id, Revision, LineId | Chuỗi integer dương trong Int64, max `9223372036854775807`; không qua JavaScript number |
| WarehouseId, CustomerId, ProductId, UnitMeasureId, TaxId | Int32 theo DTO; TaxId nullable; parser kiểm tra safe integer/range và domain |
| Quantity / UnitPrice | Chuỗi decimal invariant, tối đa 13 chữ số nguyên / 6 lẻ; Quantity > 0, UnitPrice >= 0; không exponent/hàng nghìn |
| OrderDate | Calendar date `yyyy-MM-dd`, không chuyển UTC; adapter Retrieve xác minh format ISO backend rồi giữ phần ngày |
| Lines | Ít nhất một dòng hợp lệ; LineId duy nhất, ổn định khi xóa/reorder; không index làm identity |
| State | Draft 1, Confirmed 2, Closed 3, Cancelled 4 |
| Totals | Giá trị backend là chuẩn; thiếu/null ở Draft hiển thị “Chưa chốt”, không ép0 |

Input UI có thể đang gõ `'1,'`; store giữ raw string. Validator chuẩn hóa dấu phẩy decimal đơn thành dấu chấm có chủ ý, từ chối mixed separators/exponent/scale quá6. Không `parseFloat` rồi serialize. Sinh LineId/revision comparisons dùng integer chính xác, chặn overflow; revision không reset về1 để vượt conflict.

Khi mở đơn cũ, lấy ProductName/UnitName từ Retrieve; không làm mất label vì sản phẩm không nằm trong trang lookup. Xác minh Physical/BaseUnitMeasureId bằng dữ liệu catalog cần thiết. Tax khác null, non-base UOM, nonphysical, state khác Draft hoặc không đủ metadata → read-only. Không lọc/xóa field unsupported để gửi được request.

## 5. Lookup và phân trang

Dùng `ContainsText`, `Sort: ["Name", "Id"]`, `Skip >= 0`, `Take > 0`, `ColumnSelection: 3`, IncludeColumns tường minh:

| Lookup | IncludeColumns | Criteria |
|---|---|---|
| Customer | Id, Number, Name | Không thêm quy tắc ownership chưa có |
| Product | Id, Number, Name, BaseUnitMeasureId, BaseUnitMeasureName, UnitPriceText | `[["Physical"], "=", true]` |

Response có Entities/TotalCount. Price dùng UnitPriceText. Hủy/ignore kết quả keyword/page/account cũ. IncludeColumns là projection request, không là field-level authorization; người có MasterData:Read còn gọi các bề mặt đọc khác. Sales List lọc kho bằng EqualityFilter được qualification; tìm mã đơn/tên khách bằng Criteria đúng source. [Backend contract][backend-contract] · [Sales lists][sales-lists].

## 6. ACK, lỗi và kết quả chưa rõ

Create/Update thành công chỉ khi ACK hợp schema, đúng ID nếu Update, State 1, revision 1 nếu Create hoặc revision kế tiếp nếu Update, và session generation/account/quyền còn phù hợp. Sau ACK lưu identity mới rồi Retrieve để đối chiếu; Retrieve thất bại sau ACK là “đã có ACK, chưa tải lại được”, không tự chuyển thành Create mới. [SalesOrders][sales-service].

| Phản hồi / tình huống | Xử lý client |
|---|---|
| 401 NotLoggedIn | Khóa UI; reauth cùng account rồi bootstrap lại; không replay mutation |
| Login Error.Code `InactivatedAccount` | Ánh xạ inactive, không báo sai mật khẩu hoặc mở editor |
| 401 + header AccountInactive | Giữ khóa lý do inactive; login success không tự bỏ khóa |
| 409 AccountChanged | Che dữ liệu cũ, reset account boundary/cache/pages/overlay; không chuyển draft qua account mới |
| 400 AntiforgeryRejected | Xử lý session/token theo contract; không tự gửi lại lệnh ghi |
| AccessDenied / WarehouseScopeDenied / DocumentUnavailable | Thu hồi thao tác/dữ liệu phù hợp; không suy mọi denial đều HTTP 403 |
| Revision/state conflict | Giữ input, tải bản hiện tại theo quyền, người dùng quyết định đối chiếu; không overwrite tự động |
| Validation code đã đối chiếu là rejection trước commit | Giữ input và lỗi có thể sửa; cho explicit retry chỉ sau điều kiện đã rõ |
| Timeout/network/5xx/malformed ACK/unrecognized code sau dispatch | OutcomeUnknown; khóa gửi lại; cho phép đối chiếu có kiểm soát |
| Known-offline trước dispatch | Không gửi, không queue; reconnect không phát lệnh |

Với code lạ, cần source và transaction semantics trước khi coi là rejected an toàn. Session response muộn không được kích toast/nav/form reset. Không tự retry business writes bằng fetch wrapper, Query, service worker hoặc event page-enter. Đặc biệt Create chưa có operation receipt/idempotency key: tìm đơn tương tự trong list không chứng minh đó là ACK đã mất. [Session and drafts](SESSION_AND_DRAFTS.md) quy định giới hạn reconciliation.

## 7. API vòng đời cho IMW-02

Các endpoint đã có ở backend nhưng chưa thuộc implementation foundation. `POST /Services/Sales/SalesOrder/{Confirm,Cancel,Close}` nhận `{ Id, Revision }` string, ACK đúng Id/revision kế tiếp/state đích; sau đó Retrieve dữ liệu chuẩn.

| Lệnh | State đầu | Quyền | Kết quả |
|---|---|---|---|
| Confirm | Draft 1 | Warehouse:Confirm | Confirmed 2, chốt tổng và reserve trong transaction |
| Cancel | Draft 1 hoặc Confirmed 2, không delivery mở | Warehouse:Cancel | Cancelled 4, giải phóng lượng giữ còn lại |
| Close | Confirmed 2, không delivery mở | Warehouse:Close | Closed 3, giải phóng lượng giữ còn lại |

Backend kiểm tra lại warehouse/revision/state/open delivery, không dựa vào nút UI. `HasOpenDeliveries` từ Retrieve chỉ là snapshot. Không tự thêm operation ID của SalesDelivery vào SalesOrder requests; đó là contract khác. [Sales endpoint][sales-endpoints] · [Sales service][sales-service].

## 8. Giới hạn phân quyền và thay đổi contract

Trial dùng account tổng hợp không-admin với MasterData:Read, Warehouse:View/Create/Update và grant kho rõ. Tập quyền đó cũng cho phép bề mặt nghiệp vụ khác ở backend; đây không phải Sales-only role. Real rollout cần decision và backend qualification riêng. Không tự cấp MasterData:Manage hoặc quyền kho rộng hơn để làm picker hoạt động.

Fixtures phải ghi SHA backend, dữ liệu tổng hợp và shape đã đọc. API change làm diff parser/fixtures/session/docs; version mismatch khóa ghi. Backend CI upstream, fixture frontend và cặp runtime Ionic/backend thật có receipt riêng. [Testing policy](TESTING_CI_POLICY.md).

[backend-contract]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/docs/engineering/MW-BE-01-MOBILE-API.md
[bootstrap]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Mobile/MobileBootstrapController.cs
[session-filter]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Common/Authentication/SessionRequestFilter.cs
[session]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Membership/Account/AccountPage.Session.cs
[account]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Membership/Account/AccountPage.cs
[sales-endpoints]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Sales/SalesEndpoints.cs
[sales-dto]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Sales/SalesRequests.cs
[sales-details]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Sales/SalesDetails.cs
[sales-lists]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Sales/SalesLists.cs
[sales-service]: https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/src/MyWHMS.Web/Modules/Sales/Services/SalesOrders.cs
