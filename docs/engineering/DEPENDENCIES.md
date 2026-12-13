# Dependencies và qualification Node 26

Khảo sát **2026-12-14**. Các version dưới đây là **ứng viên được đối chiếu nguồn chính thức**, chưa được cài/chạy trên laptop trong IMW-00. Không gọi việc thỏa peer/engine range là runtime PASS. Lockfile ứng dụng sẽ được tạo ở IMW-01A.

## 1. Bộ phiên bản ứng viên

| Thành phần | Version đầu vào IMW-01A | Căn cứ / gate còn lại |
|---|---|---|
| Node.js frontend | **26.15.0 LTS** | Release chính thức 2026-12-09, có gói Windows x64; `.node-version` đã ghi pin này. Cần kiểm tra Windows build, PATH và dependency native thực tế. |
| npm frontend | **11.21.3** | Bản bundled trong tag Node 26.15.0. Cần xác nhận `npm --version`, không suy từ tên thư mục. |
| `@ionic/react`, `@ionic/react-router` | **9.1.0** cùng version | React/DOM peer `^18 || ^19`; router peer nêu dưới đây. Dùng graph resolved nhất quán với `@ionic/core`. |
| `react`, `react-dom` | **19.3.1** cùng version | Giữ ứng viên của MobileWeb và nằm trong Ionic peer range. Kiểm tra StrictMode, overlay, ref và form. |
| `react-router`, `react-router-dom` | **7.18.7** cùng version | Nằm trong range Ionic 9.1.0 `>=6.4.0 <7 || >=7.15.0 <8`; engine Node >=20. |
| Vite | **8.4.2** | Giữ ứng viên nguồn; engine `^20.19.0 || >=22.12.0` bao gồm 26. Kiểm tra plugin React, bundler/native optional packages, HMR và artifact. |
| TypeScript | **5.9.3** | Giữ ứng viên nguồn; engine >=14.17. Typecheck với declarations của graph mới vẫn là gate riêng. |
| `@tanstack/react-query` | **5.108.7** ứng viên kế thừa | Quản lý server state; kiểm tra peers/graph tại lúc cài. Mutation không queue/persist/retry. |
| React Hook Form / Zod | **7.93.0 / 4.6.7** ứng viên kế thừa | Một form-state owner; xác minh tích hợp Ionic events và chuỗi decimal. Không tự thêm resolver nếu chưa chọn và pin. |
| Vitest / Playwright | **5.1.2 / 1.66.0** ứng viên kế thừa | Kiểm tra Node 26, browser binary và Windows; mock browser khác với live integration. |
| Caddy | **2.11.2** ứng viên kế thừa | Đã là version tham chiếu source; verify release/checksum và validate config mới ở IMW-01B/D. Không suy ra config `/im/` đã chạy. |

Nguồn version React/Query/form/test ở [package.json MobileWeb đã pin][source-package] chỉ là điểm xuất phát. IMW-01A phải rà manifest/license/peers của graph thực tế và giải quyết các package dev còn lại như `@vitejs/plugin-react`, ESLint, React types, Node types và Ionicons. `@types/node` chọn một exact 26.x phù hợp; không mang type 24.x sang trong khi tuyên bố toolchain 26 được chốt.

**Không dùng `react-router@latest` một cách tự động.** Range peer của Ionic 9.1.0 loại React Router 8; đây là lý do chọn exact 7.18.7. Không mang các hướng dẫn Ionic cũ với `Switch`, `Redirect`, `Prompt`, `useHistory` từ React Router 5 sang bộ v9/v7. [Tagged manifest Ionic][ionic-peer] · [React Router tagged package][rr-package].

## 2. Chính sách pin khi tạo ứng dụng

Ở IMW-01A, `package.json` đặt `private: true`, `type: module`, `packageManager: npm@11.21.3`, engines exact `node: 26.15.0`, `npm: 11.21.3`; `.npmrc` dùng `engine-strict=true`, `save-exact=true`. Direct dependencies pin exact, `package-lock.json` được commit, CI dùng cùng `.node-version` và `npm ci`. Transitives được khóa bằng lockfile, không tự thêm overrides để che xung đột.

Tài liệu hiện chỉ có `.node-version`; các file package/CI nêu trên chưa tồn tại. Khi cần sửa một ứng viên vì engine/type/runtime không phù hợp, ghi evidence lỗi, chọn version tương thích **trong Node 26 và stack đã chọn**, cập nhật pin/lock/docs đồng bộ. Chỉ việc đổi major Node/framework/route architecture mới cần quyết định phạm vi mới; chọn patch tương thích là công việc engineering thông thường.

Không dùng `--force` hoặc `--legacy-peer-deps` để coi install lỗi là thành công. Không lấy `node_modules` hay lockfile backend làm nền. Toolchain backend và frontend là hai dependency graph riêng.

## 3. Node 26 trên Windows và backend Node 24

Node 26.15.0 có bản Windows x64 dựng sẵn. Hỗ trợ nền tảng phải đọc theo [BUILDING.md đúng tag][node-platform], kể cả điều kiện OS còn được nhà cung cấp hỗ trợ. Chưa đọc được Windows build của laptop Owner trong lần khởi tạo này, vì vậy không đánh dấu local compatibility PASS.

Có thể dùng bản ZIP Node riêng cho từng terminal để tránh đổi PATH toàn máy. Ví dụ sau là thao tác terminal frontend, thay path bằng vị trí thực tế và kiểm chứng checksum từ release trước khi dùng:

```powershell
$ionicNode = 'C:\Tools\node-v26.15.0-win-x64'
$ionicPreviousPath = $env:PATH
$env:PATH = "$ionicNode;$ionicPreviousPath"
node --version
npm --version
# Expected: v26.15.0 / 11.21.3. Run frontend work in this terminal.
# Restore when done with this terminal session:
$env:PATH = $ionicPreviousPath
```

Giữ PATH frontend trong thời gian chạy các lệnh frontend; dòng restore chạy khi kết thúc công việc. Version manager per-shell cũng dùng được nếu ghi được version/path thực tế. Không bắt buộc cài global Ionic CLI; Vite và scripts trong repo đủ cho client web khi đã scaffold.

Backend vẫn dùng Node **24.23.0**, npm **11.21.3** và .NET SDK **10.0.405**. `Initialize-Dev.ps1 -NodeDirectory` của backend hỗ trợ chọn node riêng. [Backend baseline](BACKEND_BASELINE.md) có lệnh chính xác. Không chạy restore/publish backend dưới Node 26 chỉ vì đang đứng trong terminal UI.

## 4. Qualification bắt buộc của bộ dependency

Khi ứng dụng đã được tạo, ghi log version/path và thực hiện theo plan:

1. Kiểm tra package metadata, licenses, peers/engines cho direct dependencies; resolve clean graph và commit lock. `npm ls --all` không có invalid peer/engine; cảnh báo optional package phải được phân loại.
2. `npm ci` trên Windows x64 Node 26 đã pin; lưu OS build và npm/Node thực tế. CI frontend dùng cùng pin trên hosted environment đã chọn; local Windows và hosted Linux là hai bằng chứng riêng.
3. `typecheck`, `lint`, unit tests meaningful, `build`, `build:demo`; kiểm tra artifact dưới `/im/`, không tự thay mock vào live.
4. Browser smoke: direct nested route, refresh, Ionic transitions, modal mở/đóng, decimal raw input, Back/Forward, account change ở trang cached và overlay.
5. Ghi client SHA, lock SHA-256, các command/exit code, browser version và giới hạn. Native addon hoặc browser install chưa chạy thành công phải là BLOCKED/NOT_VERIFIED tương ứng.

Không cần cài Node 26 hay build backend để xác nhận một commit chỉ có tài liệu. IMW-00 chỉ kiểm tra nội dung/source/link.

## 5. Ranh giới sử dụng thư viện

Ionic là UI toolkit chính, React Router qua IonReactRouter là routing duy nhất, Query là server cache. React Hook Form giữ form input; DraftStore giữ bản nháp theo account/draft xuyên qua page lifetime. Không để Query refetch thay giá trị dirty. `IonInput` giữ chuỗi; custom events phải được adapter rõ ràng, không truyền number qua control để rồi mất precision.

Đối với Query mutations: explicit `retry: false`, `networkMode: 'always'`; app chặn known-offline trước dispatch. Không dùng mutation persistence/hydration hoặc `resumePausedMutations` để gửi lại. Read retry chỉ khi error taxonomy cho phép và generation/account vẫn đúng. [TanStack mutation guide][query-mutations].

## 6. Nâng cấp sau qualification

Mỗi upgrade ghi lý do, release note và impact. Đổi Ionic/React ưu tiên cached pages, overlays, focus và forms; đổi Router ưu tiên basename/history/Back; đổi Query ưu tiên identity/mutation; đổi Node/Vite ưu tiên cài Windows, build/HMR và asset inventory. Dùng cùng evidence policy, không chạy lại toàn backend nếu không có ảnh hưởng. Không cài `latest` trong lệnh dev thường ngày.

## Nguồn

- [Node 26.15.0 release][node-release] và [npm bundled][node-npm].
- [Ionic 9.1.0 release](https://github.com/ionic-team/ionic-framework/releases/tag/v9.1.0), [router peers][ionic-peer].
- [React Router 7.18.7 release](https://github.com/remix-run/react-router/releases/tag/react-router%407.18.7).
- [React 19.3.1 manifest](https://github.com/react/react/blob/v19.3.1/packages/react/package.json).
- [Vite 8.4.2 engine](https://github.com/vitejs/vite/blob/v8.4.2/packages/vite/package.json), [TypeScript 5.9.3 engine](https://github.com/microsoft/TypeScript/blob/v5.9.3/package.json).
- [Caddy 2.11.2 release](https://github.com/caddyserver/caddy/releases/tag/v2.11.2).

[source-package]: https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/package.json
[node-release]: https://nodejs.org/en/blog/release/v26.15.0
[node-npm]: https://github.com/nodejs/node/blob/v26.15.0/deps/npm/package.json
[node-platform]: https://github.com/nodejs/node/blob/v26.15.0/BUILDING.md
[ionic-peer]: https://github.com/ionic-team/ionic-framework/blob/v9.1.0/packages/react-router/package.json
[rr-package]: https://github.com/remix-run/react-router/blob/react-router%407.18.7/packages/react-router/package.json
[query-mutations]: https://tanstack.com/query/latest/docs/framework/react/guides/mutations
