# Kiến trúc Ionic mobile web

## 1. Ranh giới và topology

MyWHMS.IonicMobileWeb sở hữu UI Ionic, navigation, form, session boundary, API adapter và static artifact. MyWHMS sở hữu authentication, authorization, warehouse scope, master data, chứng từ và transaction SQL. Caddy ghép các phần dưới cùng **scheme + hostname + port**.

```mermaid
flowchart TD
  B["Trình duyệt"] --> C["Caddy: cùng origin"]
  C -->|"/im/*"| I["Ionic artifact hoặc Vite dev"]
  C -->|"/m/* nếu đã cấu hình"| M["MobileWeb hiện hữu"]
  C -->|"API, login, MVC"| A["MyWHMS ASP.NET Core"]
  A --> D["SQL Server"]
```

Sơ đồ mô tả topology dự kiến, chưa phải hệ thống đã deploy. Nếu dùng profile riêng chỉ có Ionic, `/m/*` không tự xuất hiện: nó tiếp tục theo cấu hình đang phục vụ ở origin đó. [Deployment](../engineering/DEPLOYMENT.md) quy định cách thêm nhánh Ionic mà không chiếm đường dẫn client cũ.

Node 26 chỉ là toolchain frontend. Production phục vụ file tĩnh qua Caddy; không cần SSR, Node application server hoặc sao chép source backend vào repo UI. API tương thích là điều kiện để phát hành hai repo độc lập; tách repo không chứng minh mọi cặp phiên bản đều chạy được.

## 2. Phân phối URL

| URL | Xử lý | Invariant |
|---|---|---|
| `/im` | Redirect về `/im/` | Giữ query; chỉ navigation GET/HEAD |
| `/im/assets/*` | Assets của client Ionic | File có hash, MIME đúng; thiếu file 404 |
| `/im/`, deep link `/im/sales/orders/:id` | SPA | Chỉ GET/HEAD nhận HTML được fallback |
| `/Services/*` | Backend | Giữ nguyên path/status/body/session headers |
| `/Account/*` | Backend | Cookie/CSRF/login/return URL nội bộ |
| `/m/*` | Nhánh MobileWeb hiện hữu nếu có | Không bị Ionic matcher chiếm |
| MVC, `/esm/*`, `/DynamicData/*`, upload | Backend/cấu hình hiện hữu | Không đổi thành HTML Ionic |

Vite `base: '/im/'`; IonReactRouter `basename="/im"`; path nội bộ `/sales/orders`, `/sales/orders/new`, `/sales/orders/:id`. External return URL dùng `/im/`. API luôn `/Services/...`, không `/im/Services/...`.

## 3. Các lớp ứng dụng

| Lớp | Trách nhiệm | Không sở hữu |
|---|---|---|
| Transport | Same-origin fetch, cookie, CSRF, expected account, content type/status, abort/generation | Tự gia hạn phiên hoặc tự retry business mutation |
| Wire DTO/parser | PascalCase, validation schema, string ID/revision/decimal, error mapping | Giả định dữ liệu thiếu thành zero/empty success |
| Gateway/application model | Model dành cho sales UI, mock/live adapter, unsupported fields | Che backend permission hoặc đổi nghiệp vụ |
| Session boundary | Bootstrap, account generation, permission/scope refresh, cache/page reset | Lưu password/token vào browser storage |
| Query | Server state được phân vùng theo account/contract/kho/filter | Bản form đang sửa hoặc mutation queue |
| DraftStore/form | Input và unresolved operation theo account + draft, validation và edit state | Tự ghi lại khi reconnect hoặc khi route được hiện |
| Ionic UI/router | IonPage, page stack, modal, focus, URL/back | Quyết định transaction/authorization cuối cùng |

## 4. Cấu trúc source cần tạo theo increment

Các đường dẫn trong bảng là kế hoạch; IMW-00 chưa có source runtime.

| Path | Vai trò |
|---|---|
| `src/main.tsx`, `src/app/App.tsx` | setupIonicReact, CSS Ionic, provider, IonApp |
| `src/app/AppRoutes.tsx`, `navigation.ts` | Một IonReactRouter/IonRouterOutlet, navigation dùng chung, basename |
| `src/pages/` | Routed leaf pages, mỗi page có IonPage; không chồng BrowserRouter |
| `src/features/session/` | Bootstrap, generation, SessionBoundary và account-safe router reset |
| `src/features/sales/` | List/editor/line/actions, DraftStore, safe save state |
| `src/features/lookups/` | Customer/Product IonModal, search/pagination, stale response cancellation |
| `src/shared/api/` | DTO, parse, gateway, live transport, error taxonomy |
| `src/shared/ui/` | String decimal input và wrapper Ionic có nhu cầu thực tế |
| `src/shared/i18n/` | Từ điển vi/en, format display tách wire format |
| `src/mocks/` | Fixture tổng hợp, label mock, scenario controls chỉ demo/test |
| `tests/unit/`, `tests/browser/`, `tests/integration/` | Logic, browser/Ionic behavior và backend thật riêng biệt |
| `scripts/`, `deploy/` | Manifest, launcher, Caddy được hiện thực ở IMW-01B/D |

Tên file/interface cụ thể của foundation nằm trong [plan IMW-01A](../superpowers/plans/2026-12-14-ionic-foundation.md). Tách các increment trước khi mở rộng, không tạo monorepo/native scaffold chỉ để lấy Ionic.

## 5. Ràng buộc riêng của Ionic

`IonRouterOutlet` có thể giữ page trong DOM. Không coi page ẩn là đã unmount; cache của page A không được hiện khi chuyển account B. Boundary cấp app phải che dữ liệu ngay, bỏ kết quả cũ, dismiss overlays và reset toàn bộ subtree account khi cần. Revalidation khi foreground/page enter phải qua cùng coordinator, không tạo nhiều request hoặc reset form dirty.

Dùng state ở DraftStore ngoài page để Back/Forward trong document còn sống bảo toàn bản nhập. NavBar/button exit có confirm; browser history và gesture phải được kiểm chứng riêng. `beforeunload` chỉ hỗ trợ cảnh báo trong một số tình huống, không chống OS thu hồi tab. Chi tiết [Ionic routing](../engineering/IONIC_ROUTING_AND_UI.md) và [Session and drafts](../engineering/SESSION_AND_DRAFTS.md).

## 6. Hợp đồng phát hành

Mỗi artifact ghi client SHA, dirty state, lock hash, toolchain, base path, API version, backend target SHA và hash inventory. Runtime receipt ghi backend DLL/provenance và process thực sự chạy. Bootstrap xác nhận contract/account; nó không trả hoặc chứng minh source SHA backend. Rollback client phải dùng backend còn tương thích; không rollback database để đổi UI.

## Nguồn

- [Khung kiến trúc MobileWeb](https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/docs/architecture/ARCHITECTURE.md).
- [Kiến trúc backend đã pin](https://github.com/chung6a8m/MyWHMS/blob/03f70f882282daaafd5065207a0a6017d27d3df5/docs/architecture/APPLICATION_ARCHITECTURE.md).
- [Ionic React navigation](https://ionicframework.com/docs/react/navigation), [lifecycle](https://ionicframework.com/docs/react/lifecycle).
- [React Router BrowserRouter](https://reactrouter.com/api/declarative-routers/BrowserRouter), [Vite base](https://vite.dev/config/shared-options#base).
