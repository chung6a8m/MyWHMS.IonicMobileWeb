# Bản đồ kế thừa và provenance

## 1. Nguồn cố định

Khung được lấy từ **MyWHMS.MobileWeb `d88e96b61aad551fbcf353a8b5f77e2e91f085bc`**, main quan sát ngày 2026-12-14. URL người dùng chỉ định trỏ tới [docs/engineering/DEPLOYMENT.md][source-deployment]; các tài liệu liên quan được đọc cùng snapshot. Source đã có các closeout MW-01A..MW-03; repo Ionic bắt đầu bằng tài liệu IMW-00.

Backend baseline mới: **MyWHMS `03f70f882282daaafd5065207a0a6017d27d3df5`**, main quan sát cùng phiên. [Backend baseline](BACKEND_BASELINE.md) chứa upstream CI và lệnh/profile đã đối chiếu. Những SHA 4609ccaf khảo sát cũ và a4e97dcf implementation merge vẫn có giá trị trong lịch sử MobileWeb, nhưng không còn là target source mới của hồ sơ này.

## 2. Ánh xạ tài liệu

| Nội dung nguồn | Tài liệu đích | Cách kế thừa |
|---|---|---|
| README / AGENTS / docs INDEX | Các file cùng vai trò | Viết lại tên repo, stack, Node 26, baseline, status tài liệu và hướng dẫn agent |
| Owner decisions | [OWNER_DECISIONS](../decisions/OWNER_DECISIONS.md) | Ghi quyết định mới từ phiên này; tách defaults và các chức năng tương lai |
| Architecture | [ARCHITECTURE](../architecture/ARCHITECTURE.md) | Giữ repo/build/deploy riêng, Caddy, backend authority; thay UI/router và account page lifecycle |
| Mobile Sales MVP | [MOBILE_SALES_MVP](../product/MOBILE_SALES_MVP.md) | Giữ Draft workflow/precision/business limits; thiết kế lại Ionic interactions |
| API contract | [API_CONTRACT](API_CONTRACT.md) | Đối chiếu lại mobile-v1/source tại backend mới; không coi bootstrap là endpoint còn phải xây |
| Session/drafts | [SESSION_AND_DRAFTS](SESSION_AND_DRAFTS.md) | Giữ account-bound writes/no retry/lost ACK; thêm cached outlet/overlay/bfcache, namespace riêng |
| Dependencies | [DEPENDENCIES](DEPENDENCIES.md) | Thay Ant Design/TanStack Router; Node 26.15/Ionic 9.1/RR7.18 candidates, pin graph mới |
| Development workflow | [DEVELOPMENT_WORKFLOW](DEVELOPMENT_WORKFLOW.md) | Giữ dev nhẹ và incremental requalification; tách Node 26 frontend/Node 24 backend |
| Deployment | [DEPLOYMENT](DEPLOYMENT.md) | `/im/`, BuildProfile LaptopWinX64, caveat forwarded HTTPS, asset inventory Ionic |
| Roadmap | [ROADMAP](../roadmap/ROADMAP.md) | IMW-* mới; không chuyển CLOSED; bootstrap backend sẵn có |
| Acceptance / closeouts | [ACCEPTANCE_MATRIX](../acceptance/ACCEPTANCE_MATRIX.md), [IMW-00](../acceptance/IMW-00.md) | Tạo gate/case/status mới; source evidence chỉ tham khảo |
| Foundation plan | [Plan IMW-01A](../superpowers/plans/2026-12-14-ionic-foundation.md) | Task/interfaces/tests cho Ionic mới, không chép component Ant Design |
| Nội dung bổ sung | [Ionic routing](IONIC_ROUTING_AND_UI.md), [Backend baseline](BACKEND_BASELINE.md), [Testing policy](TESTING_CI_POLICY.md) | Tách những rủi ro/điểm khác cần người triển khai thấy rõ |

## 3. Những nội dung không chuyển nguyên trạng

- **Source app/lockfile cũ:** chưa đưa runtime code sang trong task tài liệu. Future reuse phải chọn module không phụ thuộc UI/router và review semantic delta; lockfile mới phải qualify Node 26/Ionic.
- **Ant Design render adapter/TanStack route APIs:** bỏ khỏi thiết kế; Ionic controls, page/overlay lifecycle và React Router có quy tắc riêng.
- **Caddy JS/CSS whitelist và launcher cũ:** là nguồn tham khảo, cần tạo lại config/manifest/tests cho `/im/` và assets Ionic thực tế. Chưa copy một config thành file runnable ở IMW-00.
- **Các nguồn ghi “live chưa có” ở tài liệu cũ:** rà lại theo source mới; mobile-v1 backend đã có, nhưng client Ionic live chưa có.
- **Owner acceptance/CI/laptop logs của MW-*:** giữ ở repo nguồn và đúng SHAs. Không đổi tên MW thành IMW trong log hoặc tuyên bố runtime equivalence vì giống yêu cầu.
- **Storage keys:** IndexedDB `imw.drafts.v1` dự kiến khác client cũ. Kênh thông báo phiên `MyWHMS.Session`, nếu dùng, là contract liên app cần đối chiếu backend; không phải kho dữ liệu draft.
- **License/third-party assets:** task này biên soạn tài liệu, không sao vendor/assets. Khi port code/assets, kiểm tra license/attribution thực tế; không tự coi mọi file upstream đều mang một license dự án mới.

## 4. Evidence có thể tái sử dụng

| Evidence | Cách dùng được | Không được kết luận |
|---|---|---|
| Backend source/CI tại 03f70f88 | Chứng minh baseline và upstream checks hiện có | Ionic integration hoặc laptop mới PASS |
| MW-BE-01 backend runtime | Tham khảo contract/session cases; reuse phần không ảnh hưởng sau delta, giữ original SHA | Toàn bộ backend mới đã được chạy lại cùng Ionic |
| MobileWeb browser/laptop acceptance | Thiết kế test, nhận diện lỗi từng gặp | Ionic UI/router/Node 26/static build đã qualification |
| Official peer/engine metadata | Chọn candidate set có căn cứ | Install/build/browser trên máy Owner chắc chắn chạy |

Tính tái lập dựa trên source SHA, lock, artifact, backend runtime và môi trường cụ thể. Không cần nhân bản evidence cũ vào repo mới; liên kết immutable và ghi mức tin cậy/giới hạn. Nếu raw evidence chưa đọc được, chỉ mô tả receipt upstream đã công bố, không nói đã hash file runtime độc lập.

## 5. Tiêu chí hoàn thành hồ sơ kế thừa

Quyết định người dùng có vị trí rõ; docs liên kết được; baseline source đã pin; command backend khớp script; Node frontend/backend tách bạch; thuật ngữ/router/route paths không còn mâu thuẫn; mỗi chức năng có increment/gate; status runtime trung thực. [IMW-00](../acceptance/IMW-00.md) ghi kiểm tra thực tế của commit tài liệu này.

[source-deployment]: https://github.com/chung6a8m/MyWHMS.MobileWeb/blob/d88e96b61aad551fbcf353a8b5f77e2e91f085bc/docs/engineering/DEPLOYMENT.md
