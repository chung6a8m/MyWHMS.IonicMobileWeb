# MyWHMS.IonicMobileWeb agent instructions

Read [docs/INDEX.md](docs/INDEX.md), [Owner decisions](docs/decisions/OWNER_DECISIONS.md), the relevant roadmap/spec, [backend baseline](docs/engineering/BACKEND_BASELINE.md), API/session contracts and acceptance cases before work.

## Scope and current state

- This is the independent **Ionic React + React Router** mobile web client of MyWHMS. Keep TypeScript, Vite and TanStack Query. Do not reintroduce Ant Design Mobile, TanStack Router, SSR, native packaging or a second router without corresponding scope authorization.
- IMW-00 is documentation only. There is no application, package lock, runtime CI, Caddy launcher or locally verified Ionic build yet. Implementation increments are PLANNED / NOT_VERIFIED. Source MobileWeb closeouts are reference evidence and never become this client's PASS or Owner acceptance.
- Owner authorized the initial documentation commit to this repository. For later work, use one focused PR per increment and respect the current task's authorization. Do not auto-merge, deploy production or mutate another repository without applicable authorization. Routine implementation choices within the approved scope do not require repeated confirmation.
- Keep actual Owner decisions separate from engineering defaults. Ask only when an unresolved business, data-retention or deployment policy would otherwise be invented. Existing backend business rules remain authoritative.

## Pinned boundaries

- Frontend Node major is **26**; initial candidate **26.15.0**, npm **11.21.3**. Qualify and commit the exact compatible dependency set/lockfile in IMW-01A. Check official peer metadata; never force-install incompatible peers or silently downgrade Node.
- Backend baseline is MyWHMS main `03f70f882282daaafd5065207a0a6017d27d3df5`, API `mobile-v1`. Recheck source/delta before live integration; do not silently move to a branch such as `v2` or claim database support absent from main.
- Backend remains on its own Node **24.23.0**. Prefer `Initialize-Dev.ps1 -BuildProfile LaptopWinX64 -NodeDirectory <backend-node>` for laptop preparation, or the documented build runner. `LaptopWinX64` is a script BuildProfile, not a .pubxml PublishProfile. `Start-Dev.ps1` reopens a selected published release and has no BuildProfile parameter. Backend CI stays Default.
- Vite base `/im/`, IonReactRouter basename `/im`, APIs rooted at `/Services/` and `/Account/`. Prefix routes once. Do not overwrite the existing MobileWeb `/m/` deployment. Storage/build identifiers use the new client name.

## Ionic, identity and unsaved data

- Read [Ionic routing rules](docs/engineering/IONIC_ROUTING_AND_UI.md). One IonApp and one IonReactRouter; each routed leaf is an IonPage. Ionic cached pages and overlays remain part of the account boundary even when hidden.
- On identity/authorization invalidation, mask old data immediately, cancel/ignore stale work, dismiss account-scoped overlays, clear/quarantine caches and reset the router subtree when required. React unmount cleanup alone is insufficient.
- Keep an application-owned, account-and-draft-scoped in-memory DraftStore outside disposable route pages. Controlled navigation prompts; same-document Back/Forward must preserve the draft. IonReactRouter uses BrowserRouter: do not assume a data-router-only useBlocker hook or ionViewWillLeave can cancel navigation. Disable unqualified swipe-back paths. Hard reload/OS eviction durability is not promised by in-memory storage or beforeunload.
- Use Ionic controls first. Keep one form-state owner. Decimal inputs remain strings, including incomplete typed text; do not use numeric coercion to feed controls. Manage focus, modal dismissal, safe areas, keyboard and iOS/Android back behavior explicitly.

## Contract and data rules

- Use server cookie authentication, bootstrap, current CSRF token and expected-account header on same-origin requests. Never put credentials/tokens/secrets in VITE variables, source, logs or persistent browser storage.
- Backend authorizes every action and warehouse. UI capability checks do not create a Sales-only role or narrow broad backend permissions.
- Preserve document Id/Revision/LineId and decimal values as contract strings. Business date remains a calendar date. Unsupported tax/UOM/product/state/metadata means read-only; do not silently normalize it into a supported order.
- Distinguish read POSTs from business mutations. No automatic Create/Update/Confirm/Cancel/Close retry, offline queue, replay after reauthentication or optimistic success. Unknown post-dispatch outcome stays locked until reconciliation; returning to a page must not clear it.
- Mock is visibly labeled and never substitutes for live failure. Query keys include account, contract and warehouse/filter; late replies from an old generation cannot mutate current UI.
- Durable draft recovery is a separate planned IMW-03 scope, off by default and requiring authorization and evidence. Do not copy MW-03 acceptance or storage keys. PWA/offline sync/native SDK are outside initial scope.

## Work and evidence

- Follow [development workflow](docs/engineering/DEVELOPMENT_WORKFLOW.md) and [testing policy](docs/engineering/TESTING_CI_POLICY.md). Reuse a suitable existing backend workspace; one coordinator owns heavy build/SQL/browser work. Do not produce per-agent node_modules or repeated backend publications for UI edits.
- Run checks according to impact. Reused evidence retains its original SHA, environment and limits. Distinguish candidate SHA, tested SHA, artifact/backend identities, required CI, laptop, browser emulation, real devices and Owner acceptance.
- Documentation changes need source, consistency and link checks, not an invented runtime PASS. Avoid tests that merely mirror implementation. Record actual failures and blocked checks.
- Backend trial launcher filters inherited environment variables, including UseForwardedHeaders. An HTTPS Caddy scenario requires a controlled host configuration and actual cookie/scheme tests; setting an ignored variable is not evidence.
- Only the mobile navigation branch gets SPA fallback. APIs, login, MVC and missing assets must keep their proper status/content type. Requalify Caddy, asset types, base path and login return URL together.
- Source/config/docs: UTF-8 without BOM, LF. Future PowerShell: UTF-8 BOM, CRLF as .editorconfig. English code identifiers; Vietnamese primary UI with vi/en dictionaries.
- Preserve trial databases, accepted artifacts and evidence. Cleanup is limited to identified task outputs; do not delete user data or useful caches automatically.
