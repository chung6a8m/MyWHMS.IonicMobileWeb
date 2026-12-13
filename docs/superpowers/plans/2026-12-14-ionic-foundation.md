# IMW-01A Ionic Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tạo một ứng dụng Ionic có luồng đơn Draft mô phỏng, giữ input và ranh giới tài khoản đúng khi điều hướng, cùng toolchain Node 26 và CI frontend có thể kiểm chứng.

**Architecture:** Một `IonApp`/`IonReactRouter` quản lý pages dưới `/im/`; session boundary và DraftStore ở ngoài subtree page có thể bị cache/reset. Gateway mô phỏng cung cấp cùng contract ứng dụng mà adapter live sẽ dùng sau này; Query giữ dữ liệu server fixture, form/DraftStore giữ input riêng. Live mode ở increment này chỉ hiện trạng thái chưa kết nối.

**Tech Stack:** Các ứng viên Node **26.15.0**, npm **11.21.3**, Ionic React/router **9.1.0**, React/DOM **19.3.1**, React Router/DOM **7.18.7**, Vite **8.4.2**, TypeScript **5.9.3**; Query, form và test versions theo Dependencies.

**Spec:** [Mobile Sales MVP](../../product/MOBILE_SALES_MVP.md), [Dependencies](../../engineering/DEPENDENCIES.md), [Ionic routing](../../engineering/IONIC_ROUTING_AND_UI.md), [API](../../engineering/API_CONTRACT.md), [Session and drafts](../../engineering/SESSION_AND_DRAFTS.md), [Acceptance matrix](../../acceptance/ACCEPTANCE_MATRIX.md).

## Global Constraints

- Kế hoạch thuộc **IMW-01A**, trạng thái **PLANNED / NOT_VERIFIED**. Đây là tài liệu trong IMW-00, chưa phải lệnh thực thi ứng dụng hoặc kết quả qualification.
- Node frontend **26.15.0 / npm11.21.3**; phiên bản là ứng viên đối chiếu nguồn. Không force/legacy-peer-deps, tự đổi major Node hoặc cài dependency `latest` trong scripts. Backend giữ graph riêng, không build/publish ở increment này.
- Vite `base: '/im/'`, loopback `127.0.0.1:5174`, `strictPort: true`; IonReactRouter `basename='/im'`; một router, mỗi leaf page một `IonPage`, `swipeGesture={false}`.
- Mock có nhãn **Dữ liệu mô phỏng — không lưu vào MyWHMS**. Không gọi MyWHMS, chạy Caddy, dùng dữ liệu thật, durable storage, service worker, native SDK hoặc Confirm/Cancel/Close.
- `Id`, `Revision`, `LineId`, quantity/price là chuỗi; catalog IDs là Int32 theo API. Giữ raw input chưa hợp lệ; chỉ tạo payload sau validation. Ngày là `yyyy-MM-dd`.
- Không retry/queue/replay mutation; unknown outcome và draft tồn tại ngoài routed page. Account generation bảo vệ cả cached pages, overlays, toast, navigation và ACK muộn.
- Tiếng Việt chính, dictionaries vi/en; UTF-8 không BOM/LF. Một branch/PR cho increment; commits theo task, không tự merge hoặc ghi Owner acceptance.

## Review Focus

1. Chuỗi `''`, `'-'`, `'0,'` hoặc quá scale phải còn nguyên sau Back/Forward; Task 2/4 kiểm tra validation không xóa input.
2. Account A nằm trong cached page/overlay khi B xuất hiện: Task 3/4 kiểm tra mask, teardown, quarantine và response muộn.
3. Bfcache phục hồi DOM trước async check: Task 3/4 kiểm tra mask trước suspend, `pageshow.persisted === true`; fresh context không thay bằng chứng.
4. Mock đã commit Create nhưng ACK mất: Task 5 chứng minh một dispatch và khóa còn qua navigation/reconnect, không hứa idempotency server.
5. Bộ package thỏa peers nhưng lỗi Windows/Ionic browser: Task 1/6 tách install/typecheck/build/overlay evidence; Linux CI không thay Windows laptop.

## Bản đồ file

| Nhóm | File chính / trách nhiệm |
|---|---|
| Toolchain/build | `package.json`, `package-lock.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`: scripts, modes, test harness |
| Contract/fixture | `src/shared/api/{contracts,validation,gateway}.ts`, `src/mocks/{fixtures,mock-gateway}.ts`: wire/model và fixture |
| Context/data | `src/features/session/{session-coordinator,visibility-mask}.ts`, `src/features/sales/{draft-store,save-controller}.ts`: lifecycle không phụ thuộc page |
| Ionic UI | `src/app/{App,AppRoutes}.tsx`, `src/app/navigation.ts`, `src/pages/`, sales/lookups/shared controls: navigation và form |
| Evidence | `tests/unit/`, `tests/browser/`, `.github/workflows/ci.yml`, `docs/acceptance/IMW-01A.md`: hành vi và provenance |

Các path trong tasks dưới đây là file cần tạo, trừ khi ghi Modify. Chỉ thêm `tests/integration/` khi tới increment live; chưa tạo script giả cho việc chưa có.

---

### Task 1: Foundation có thể chạy và qualification dependency graph

**Files:** Create `package.json`, `package-lock.json`, `.npmrc`, `tsconfig.json`, `eslint.config.js`, `index.html`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `src/main.tsx`, `src/app/App.tsx`, `src/app/runtime-mode.ts`, `src/vite-env.d.ts`, `tests/unit/runtime-mode.test.ts`, `tests/browser/shell.spec.ts`. Modify `.node-version` chỉ khi có bằng chứng phải đổi patch trong Node26.

**Interfaces:** `resolveRuntimeMode(mode: string): 'demo' | 'live'` chỉ nhận hai mode đó; live chưa có gateway thì hiện **Chưa kết nối backend**, không nạp fixture. Scripts là giao diện công khai theo [Workflow](../../engineering/DEVELOPMENT_WORKFLOW.md): `dev`, `dev:demo`, `typecheck`, `lint`, `test:unit`, `test:e2e`, `build`, `build:demo`.

- [ ] **1. Ghi preflight và chọn graph exact.** Kiểm tra OS/build, đường dẫn Node/npm và version. Đọc metadata peers/engines/license của các ứng viên trong Dependencies; resolve exact plugin React, ESLint, React types, `@types/node` 26.x và Ionicons tương thích, ghi phiên bản đã chọn trong receipt. Graph sai phải giải quyết bằng version có căn cứ, không overrides che lỗi.
- [ ] **2. Tạo manifest/config và lockfile.** `private: true`, `type: module`, `packageManager: npm@11.21.3`, engines exact; `.npmrc` bật engine-strict/save-exact. Scripts dùng `vite --mode live/demo`, `tsc --noEmit`, `eslint .`, `vitest run`, `playwright test`, `vite build --mode live/demo`; Vite config chọn `dist`/`dist-demo`. Không dùng cú pháp env chỉ chạy trên Unix.
- [ ] **3. Tạo ca mode/shell trước logic.** `runtime-mode.test.ts` có `test('accepts only demo and live')` với `expect(resolveRuntimeMode('demo')).toBe('demo')`, tương tự live và `expect(() => resolveRuntimeMode('production')).toThrow()`. `shell.spec.ts` assert demo banner, live disconnected và không có request `/Services/*`/`/Account/*`. Chạy `npm run test:unit -- tests/unit/runtime-mode.test.ts`; xác nhận thất bại do chưa có logic tương ứng.
- [ ] **4. Hiện thực shell và mode.** Gọi `setupIonicReact` một lần, nạp Ionic CSS và mount một IonApp. Vite emit manifest tối thiểu `{ schemaVersion: 1, mode, basePath: '/im/' }`; full release provenance thuộc IMW-01D. Demo module chỉ vào demo/test graph, live build không chứa fixture/scenario UI.
- [ ] **5. Kiểm chứng.** Chạy `npm ci`, `npm ls --all`, typecheck/lint, unit case, `npm exec -- playwright install --only-shell chromium`, `npm run test:e2e -- tests/browser/shell.spec.ts`, hai build. Kỳ vọng exit0, manifest đúng mode/base và peer graph không invalid. Windows chưa truy cập được thì ghi NOT_VERIFIED; không thay bằng máy khác.
- [ ] **6. Commit** `feat: scaffold Ionic foundation with pinned Node 26 toolchain` cùng log version/lock hash đã loại thông tin không cần thiết.

### Task 2: Contract chính xác và gateway fixture

**Files:** Create `src/shared/api/contracts.ts`, `src/shared/api/validation.ts`, `src/shared/api/gateway.ts`, `src/mocks/fixtures.ts`, `src/mocks/mock-gateway.ts`, `tests/unit/contracts.test.ts`, `tests/unit/mock-gateway.test.ts`.

**Interfaces:** `contracts.ts` định nghĩa `MobileBootstrapV1`, `SalesOrderSaveRequest`, `SalesDocumentResponse` đúng [API](../../engineering/API_CONTRACT.md), cùng model tối thiểu sau:

```ts
type DraftInput = {
  WarehouseId: number | null; CustomerId: number | null;
  OrderDate: string; TaxId: number | null;
  Lines: { LineId: string; ProductId: number | null;
    UnitMeasureId: number | null; Quantity: string; UnitPrice: string }[];
};
type ValidationResult<T> = { ok: true; value: T }
  | { ok: false; errors: Record<string, string> };
type OrderView = {
  document: SalesOrderSaveRequest & SalesDocumentResponse;
  customerName: string; warehouseName: string;
  lineLabels: Record<string, { productName: string; unitName: string }>;
  total: string | null; hasOpenDeliveries: boolean; supported: boolean;
};
```

`buildSaveRequest(input: DraftInput, existing?: { id: string; revision: string }): ValidationResult<SalesOrderSaveRequest>` whitelist fields. `CustomerOption` là `{ id:number, number:string, name:string }`; `ProductOption` thêm `baseUnitMeasureId:number`, `unitName:string`, `unitPriceText:string`, `physical:boolean`. Định nghĩa gateway:

```ts
type Page<T> = { items: T[]; total: number };
interface ContextPort {
  check(expectedAccountId?: string): Promise<MobileBootstrapV1>;
}
interface SalesGateway {
  listOrders(warehouseId: number, skip: number, take: number): Promise<Page<OrderView>>;
  retrieveOrder(id: string): Promise<OrderView>;
  listCustomers(text: string, skip: number, take: number): Promise<Page<CustomerOption>>;
  listProducts(text: string, skip: number, take: number): Promise<Page<ProductOption>>;
  saveDraft(request: SalesOrderSaveRequest): Promise<SalesDocumentResponse>;
}
```

`ContextPort` được export từ `src/shared/api/gateway.ts`; authority fixture giữ account/quyền/kho hiện hành. `createMockGateway(context: ContextPort, expectedAccountId: string): SalesGateway` trong `mock-gateway.ts` bind expected account bất biến; từng action kiểm tra identity/capability/scope từ authority, không tin chỉ `warehouseId` hoặc UI. Account đổi tạo gateway mới sau bootstrap, gateway cũ bị mismatch. Task3 tiêu thụ cùng port, không có phụ thuộc ngược vào session module.

Fixture helper `createValidDraft(): DraftInput` trả kho1/khách1/ngày`2026-12-14`, một dòng LineId`'1'`/product1/unit1/quantity`'1'`/price`'10000'`, TaxId null. Test dùng bản mới mỗi lần, không mutate fixture dùng chung.

- [ ] **1. Tạo ca contract.** Assert `9007199254740993` không đổi; max Int64 `9223372036854775807`; quantity `0,125` thành `0.125`; từ chối exponent, mixed separator, hơn13 chữ số nguyên/6 lẻ, quantity0 và giá âm. Input nguyên không bị mutate; Create bỏ Id/Revision, Update giữ cả hai, labels không vào payload, null total không thành0.

```ts
test('normalizes the payload without replacing raw input', () => {
  const input = createValidDraft();
  input.Lines[0].Quantity = '0,125';
  expect(buildSaveRequest(input)).toMatchObject({
    ok: true, value: { Lines: [{ Quantity: '0.125' }] }
  });
  expect(input.Lines[0].Quantity).toBe('0,125');
});
```

- [ ] **2. Chạy** `npm run test:unit -- tests/unit/contracts.test.ts`; kỳ vọng FAIL trước parser/validator.
- [ ] **3. Hiện thực types/validation và gateway fixture.** Fixtures tổng hợp có account `101` kho1 đủ quyền và `202` kho2 chỉ đọc, ít nhất hai products/customer options và một đơn ID lớn. Mock list/search/page deterministic; save tăng revision bằng integer chính xác, giữ LineId, state Draft và không reservation. Fixture reset chỉ là thao tác mô phỏng rõ nhãn.
- [ ] **4. Kiểm chứng gateway.** `mock-gateway.test.ts` assert direct gateway call bị từ chối khi account202 chỉ đọc ghi dữ liệu, truy cập kho ngoài scope hoặc gateway101 gặp authority202; không cần UI guard để ca này đúng. Thêm paging/search, Create/Update/Retrieve round-trip, stale revision và unsupported tax/UOM/state giữ nguyên. Chạy cả hai test files/typecheck; kỳ vọng PASS, chưa có claim backend.
- [ ] **5. Commit** `feat: add precise sales contracts and synthetic gateway`.

### Task 3: Session, DraftStore và mask ngoài page

**Files:** Create `src/features/session/session-coordinator.ts`, `src/features/session/visibility-mask.ts`, `src/features/session/SessionBoundary.tsx`, `src/features/sales/draft-store.ts`, `src/app/query-client.ts`, `tests/unit/session-drafts.test.ts`, `tests/unit/visibility-mask.test.ts`.

**Interfaces:** Tiêu thụ `ContextPort` từ Task2. `ContextToken = { accountId:string; generation:number }`; `SessionCoordinator` nhận port khi tạo và cung cấp `getSnapshot()`, `subscribe(listener):unsubscribe`, `revalidate():Promise<void>`, `invalidate(reason:'hidden'|'pagehide'|'changed'|'expired'):void`, `isCurrent(token):boolean`; snapshot chứa `phase:'checking'|'ready'|'masked'|'blocked'`, `token`, `context` nullable. `DraftRecord` chứa `ownerId`, `key`, `input:DraftInput`, `id?`, `revision?`, `dirty`, `nextLineId:string`. `DraftStore.get(ownerId,key)`, `upsert(record)`, `discardInput(ownerId,key)`, `quarantine(ownerId)` giữ records trong RAM. Key là `new:<UUID>` hoặc `existing:<Id>`; new key tạo một lần.

- [ ] **1. Tạo ca state.** Account101 input raw `'-'` giữ qua invalidate/check cùng account; account202 không lấy/render input101; query key khác account; check đồng thời dùng chung promise; late response token cũ không đổi snapshot hiện hành. `discardInput` không có quyền xóa operation registry của Task5.
- [ ] **2. Chạy** `npm run test:unit -- tests/unit/session-drafts.test.ts tests/unit/visibility-mask.test.ts`; kỳ vọng FAIL trước implementation.
- [ ] **3. Hiện thực coordinator/store và mask.** Store nằm ngoài router subtree, mọi raw change được ghi ngay. `pagehide`/visibility hidden che đồng bộ cả business root/overlay portal và khóa action trước suspend; không đợi React render async. Foreground/pageshow giữ mask đến check xong; account khác reset outlet, dismiss overlays, quarantine drafts và bỏ stale query/results. Giữ shared promise và generation thống nhất.
- [ ] **4. Kiểm chứng mask.** Unit assert mask đã gắn ngay trong event handler, input/pending data còn nguyên; check lỗi vẫn khóa; ACK token cũ không thể unmask. Chạy test files và typecheck. Unit mô phỏng `pageshow` không được ghi là bfcache runtime PASS.
- [ ] **5. Commit** `feat: preserve account-scoped drafts across session boundaries`.

### Task 4: Ionic pages, form và navigation với fixture

**Files:** Create `src/app/AppRoutes.tsx`, `src/app/navigation.ts`, `src/pages/{SalesOrderListPage,SalesOrderNewPage,SalesOrderDetailPage,NotFoundPage}.tsx`, `src/features/sales/SalesDraftEditor.tsx`, `src/features/lookups/LookupModal.tsx`, `src/shared/ui/DecimalInput.tsx`, `src/shared/i18n/messages.ts`, `src/mocks/DemoControls.tsx`, `tests/browser/navigation.spec.ts`, `tests/browser/account-boundary.spec.ts`, `tests/browser/bfcache.spec.ts`, `tests/browser/fixture-context-plugin.ts`. Modify `App.tsx`, `vite.config.ts`, `playwright.config.ts`.

**Interfaces:** `DecimalInput({value:string,onChange:(raw:string)=>void,label:string,error?:string})`; `SalesDraftEditor({ownerId:string,draftKey:string})` bind một React Hook Form instance với DraftStore; Query không reset dirty form. `requestNavigation(target:string, draftKey?:string):Promise<'stay'|'left'>` phục vụ nút app; browser Back dùng store bảo toàn. `LookupModal` chỉ một overlay active, trả option đã chọn, đồng bộ `isOpen` khi dismiss.

- [ ] **1. Tạo ca navigation/UI.** Assert direct `/im/sales/orders/9007199254740993`, `/new`, refresh; basename một lần; input `''`, `'-'`, `'0,'`, quá scale giữ sau modal/Back/Forward; hai dòng thêm/xóa giữ LineId. Overlay Back/X không thoát hai cấp; focus về nút mở; dirty exit chọn ở lại/giữ bản nhập, discard mới xóa.
- [ ] **2. Hiện thực pages/form.** Một IonReactRouter/IonRouterOutlet, các route đúng spec, mỗi leaf IonPage, swipe off; không `useBlocker`, Prompt hoặc router thứ hai. Dictionaries vi/en bao gồm accessible names, lỗi và toast. Tax/UOM/nonphysical/state/metadata không hỗ trợ chỉ xem. DemoControls đổi account và tình huống chỉ trong demo.
- [ ] **3. Kiểm chứng account và overlay.** `npm run test:e2e -- tests/browser/navigation.spec.ts tests/browser/account-boundary.spec.ts` ở360/390 CSS px; assert A ẩn/cached/overlay bị mask/reset khi B vào và Back không lộ A. Kiểm tra accessible name của dialog, focus trap/return và console errors. Sửa lỗi rồi chạy lại ca chịu ảnh hưởng.
- [ ] **4. Tạo ca bfcache thực.** Test-only Vite plugin khi `command === 'serve'` và `IMW_BROWSER_FIXTURES=1` giữ context fixture trong RAM: GET `/__imw_fixture__/context` trả bootstrap, POST chỉ cho chuyển account101/202; `ContextPort` của browser-test profile đọc authority này. Playwright `webServer.env` bật flag; build từ chối flag này và không chứa endpoint/module test. A mở Draft, navigate rời document, tab khác chọn B ở fixture authority, Back về document cũ; require `pageshow.persisted === true`, mask trước suspend và không có stale frame/ACK. Thêm nhánh cùng A giữ raw input. Không vào bfcache thì NOT_VERIFIED, không thay bằng context mới hoặc synthetic event.
- [ ] **5. Chạy** `npm run test:e2e -- tests/browser/bfcache.spec.ts`, typecheck/lint; lưu kết quả đúng browser. Commit `feat: build Ionic mock sales workflow with safe navigation`. Không suy rộng các test này thành OS snapshot/device qualification.

### Task 5: Save mô phỏng và xử lý ACK trong UI

**Files:** Create `src/features/sales/save-controller.ts`, `src/features/sales/operation-registry.ts`, `tests/unit/save-controller.test.ts`, `tests/browser/save-outcomes.spec.ts`. Modify mock gateway, DemoControls và SalesDraftEditor.

**Interfaces:** `OperationRegistry.get(ownerId,key)` trả record có `operationId:string`, `state:'pending'|'unknown'|'acknowledged'|'rejected'`, token, request, ACK/code tùy chọn. `begin(ownerId,key,{operationId,token,request}):void` tạo pending nhưng từ chối khi record đang pending/unknown. `settle(ownerId,key,operationId,result):boolean` chỉ đổi record trùng operationId; result là unknown, acknowledged kèm ACK, hoặc rejected kèm code đã xác định. Không dùng set tùy ý để ACK cũ dọn lệnh mới. Registry độc lập DraftStore/page; known rejection cho phép lần bấm mới, không tự retry.

`SaveController.save(ownerId:string,key:string):Promise<'saved'|'rejected'|'unknown'|'blocked'|'stale'>` dùng coordinator/store/gateway; `reconcileExisting(ownerId,key):Promise<OrderView>` chỉ đọc fixture. Demo scenarios exact: `ready`, `validation`, `expired`, `account-changed`, `scope-revoked`, `offline`, `revision-conflict`, `commit-then-drop-ack`, `delayed-ack`, `malformed-ack`.

- [ ] **1. Tạo ca save outcomes.** Double tap có một gateway dispatch; offline0 dispatch rồi reconnect vẫn0; validation giữ raw input; commit-then-drop-ack có một fixture commit và unknown lock. Rời route/discard input không xóa lock. Known rejection chỉ settle operation khớp và cho explicit lần bấm mới; ACK muộn của operation cũ trả false, không settle operation mới đang pending. Delay ACK rồi đổi generation không toast/nav/reset form hiện hành.
- [ ] **2. Chạy** `npm run test:unit -- tests/unit/save-controller.test.ts`; kỳ vọng FAIL trước controller.
- [ ] **3. Hiện thực controller/UI.** Preflight cần ready/đúng owner/quyền/kho; lock input khi gửi. Cấu hình mutation `retry:false`, `networkMode:'always'`, known-offline guard, không persistence/resume. ACK phải đúng contract/state/ID/revision, Create1 hoặc Update kế tiếp; success đúng context mới hydrate từ Retrieve. ACK hợp lệ rồi Retrieve lỗi hiện “đã có ACK, chưa tải lại được”, không tạo Create mới. Code không rõ/ACK hỏng sau dispatch giữ unknown; account cũ chỉ ghi nhận đối chiếu, không side effect UI mới.
- [ ] **4. Kiểm chứng** unit và `npm run test:e2e -- tests/browser/save-outcomes.spec.ts`. Assert mọi scenario trên, conflict không overwrite, mock banner luôn thấy; Create mất ACK không tìm đơn “giống” để tự mở khóa. Gắn `IMW-SAVE-*`, `IMW-OFFLINE-01` trong receipt với nhãn mock.
- [ ] **5. Commit** `feat: guard mocked draft saves and unknown outcomes`.

### Task 6: CI, build modes và hồ sơ qualification

**Files:** Create `.github/workflows/ci.yml`, `docs/acceptance/IMW-01A.md`. Modify README, Dependencies, Roadmap, Acceptance matrix và AGENTS để phản ánh kết quả thực tế; không ghi CLOSED/Owner acceptance chưa có.

**Interfaces:** Hai job frontend `validate` trên hosted Linux và `windows-toolchain` theo Testing policy, cùng `.node-version`, lockfile và scripts Task1. Artifact demo có nhãn; artifact live còn disconnected. CI không gọi backend/SQL/Caddy. Receipt theo [Evidence template](../../acceptance/EVIDENCE_TEMPLATE.md), scope theo [Testing policy](../../engineering/TESTING_CI_POLICY.md).

- [ ] **1. Tạo workflow.** `pull_request`/`push main`, permissions `contents: read`, concurrency hủy run cũ cùng ref; chọn action chính thức tương thích và pin commit SHA đã xác minh. Linux `validate`: npm ci → typecheck/lint → unit → Playwright mock → hai build. `windows-toolchain`: clean install/typecheck/hai build và smoke Windows liên quan; bắt buộc bootstrap và delta toolchain. Cache downloads theo OS/Node/lock, không chia sẻ node_modules. Chỉ upload report cần thiết và outputs phân biệt demo/live; không thêm matrix/backend qualification vượt phạm vi.
- [ ] **2. Chạy qualification trên candidate đã định danh.** Chạy đầy đủ scripts IMW-01A một lần trên Node26 pin, kiểm tra manifests/mode và live không có fixture module/test endpoints. Windows laptop, CI Linux, browser viewport và bfcache có ô kết quả riêng; không lặp suite khi delta chỉ docs và đã có impact analysis.
- [ ] **3. Ghi receipt.** Candidate/tested SHA, lock hash, Node/npm/path/OS, browser, commands/exit codes, case IDs, log/trace cần thiết, thời gian/disk quan sát, failure/blocked/NOT_VERIFIED và delta. Không gán source MobileWeb PASS hoặc backend baseline thành evidence runtime của Ionic.
- [ ] **4. Review theo năm Review Focus và kiểm tra link/doc consistency.** Hành vi còn lỗi thì sửa và requalify phần ảnh hưởng; bfcache/Windows chưa thử ghi giới hạn rõ. Không mở rộng sang live integration để “đóng” gate vượt phạm vi.
- [ ] **5. Commit** `ci: qualify Ionic foundation and record IMW-01A evidence`; trình một PR IMW-01A với scope, kết quả và giới hạn. Merge/acceptance theo task sau; bước kế tiếp trong roadmap là IMW-01B.

## Handoff

Kế hoạch này hoàn tất đặc tả triển khai **IMW-01A**, không chạy các lệnh hoặc tạo runtime trong IMW-00. Khi được giao thực hiện increment, đọc lại các spec và baseline hiện hành, triển khai sáu task theo thứ tự, ghi evidence ở SHA thực và giữ riêng các gate chưa thể xác minh. Công việc hiện tại là bàn giao tài liệu và commit hồ sơ.
