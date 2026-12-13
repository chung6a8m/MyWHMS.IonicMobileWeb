# Quyết định và phạm vi MyWHMS.IonicMobileWeb

Ghi nhận **2026-12-14 (Asia/Bangkok)**. Owner: Phạm Chung. Nguồn quyết định là yêu cầu trong phiên khởi tạo repo: kế thừa bộ khung MobileWeb, dùng Ionic React + React Router, Node 26 phù hợp laptop, nâng baseline backend và ưu tiên LaptopWinX64; soạn đầy đủ tài liệu và commit vào repo chính.

## 1. Quyết định được giao trong phiên này

| ID | Quyết định | Hệ quả |
|---|---|---|
| OWN-IMW-01 | Repo chính `chung6a8m/MyWHMS.IonicMobileWeb`; kế thừa bộ khung triển khai MyWHMS.MobileWeb | Repo/build/deploy riêng, Caddy cùng origin, dùng lại backend MyWHMS và cách quản lý bằng chứng theo ảnh hưởng. |
| OWN-IMW-02 | Dùng **Ionic React + React Router** | Thay Ant Design Mobile và TanStack Router. Không mang adapter render Ant Design hoặc route tree TanStack vào client mới. |
| OWN-IMW-03 | Dùng **Node 26** tương thích laptop | Khóa một bản 26.x cụ thể và qualification trên Windows; không tự đổi yêu cầu sang Node 24 vì backend đang dùng 24. |
| OWN-IMW-04 | Nâng backend baseline đến hiện tại; ưu tiên **LaptopWinX64** | Chọn main tại thời điểm khảo sát, ghi full SHA; dùng script BuildProfile cho laptop Release, CI backend giữ Default. |
| OWN-IMW-05 | Khởi tạo bộ tài liệu đầy đủ và commit vào repo chính | Cho phép commit hồ sơ nền tảng hiện tại; chưa phải lệnh triển khai ứng dụng, nghiệm thu runtime hoặc phát hành production. |
| OWN-IMW-06 | Triển khai tuần tự IMW-01A đến IMW-04 trên checkout hiện tại, được dùng sub-agents | Mỗi increment có receipt LOCAL VERIFIED, một PR và merge sau khi kiểm chứng trên laptop. Owner chấp nhận kết quả laptop và cho phép merge khi hosted CI còn đang chạy. |
| OWN-IMW-07 | Giới hạn IMW-04 ở laptop | Dùng dữ liệu tổng hợp trong pilot laptop. Ghi riêng Android Chrome và iOS Safari trên thiết bị thật là NOT_VERIFIED. |

Tên link người dùng hiển thị là “DEVELOPMENT”, URL thực tế trỏ tới `docs/engineering/DEPLOYMENT.md`. Hồ sơ kế thừa cả Deployment, Development Workflow và tài liệu liên quan tại cùng [source SHA](https://github.com/chung6a8m/MyWHMS.MobileWeb/tree/d88e96b61aad551fbcf353a8b5f77e2e91f085bc).

## 2. Mặc định kỹ thuật cho kế hoạch

Đây là lựa chọn thiết kế cụ thể để công việc có thể triển khai, không phải những câu hỏi Owner đã trả lời riêng. Có thể điều chỉnh bằng PR và ghi ảnh hưởng nếu vẫn giữ các quyết định trên.

| ID | Mặc định | Lý do / ràng buộc |
|---|---|---|
| ENG-IMW-01 | `/im/`; Vite base `/im/`, IonReactRouter basename `/im` | Cho phép tồn tại cùng client cũ `/m/`. Một origin có thể định tuyến cả hai; mỗi profile trial dùng một cổng nếu chạy riêng. |
| ENG-IMW-02 | TypeScript strict, Vite static SPA, TanStack Query | Giữ phần stack không bị yêu cầu thay đổi; Node chỉ dev/build, không cần Node server production. |
| ENG-IMW-03 | Candidate Node **26.15.0** / npm **11.21.3**; Ionic **9.1.0**; React Router **7.18.7** | Dựa trên nguồn chính thức; peer/engine phù hợp mới là bước đầu, Windows runtime qualification còn chờ. Chi tiết ở [Dependencies](../engineering/DEPENDENCIES.md). |
| ENG-IMW-04 | Backend `main` tại **03f70f882282daaafd5065207a0a6017d27d3df5** | Không theo nhánh chưa merge hoặc tự lấy PostgreSQL trong nhánh v2. Xem [baseline](../engineering/BACKEND_BASELINE.md). |
| ENG-IMW-05 | Cookie/session và `mobile-v1` hiện hữu; API URL gốc cùng origin | Không thêm JWT, BFF, auth host hoặc scrape Razor để lấy context. |
| ENG-IMW-06 | Mẫu đầu là đơn bán Draft với sản phẩm vật lý, UOM cơ sở, `TaxId: null` | Giữ phạm vi mẫu cũ; đơn không hỗ trợ phải chỉ đọc, không đổi dữ liệu ngầm. |
| ENG-IMW-07 | Một form-state owner; React Hook Form + Zod là ứng viên | Ionic cung cấp control; Query giữ server state, DraftStore giữ input theo account/draft. Không gắn vòng đời input vào unmount của IonPage. |
| ENG-IMW-08 | Bootstrap mock trước, live read, live Draft writes, trial tĩnh theo thứ tự | Bóc tách rủi ro UI/routing khỏi API và artifact; mỗi increment có evidence riêng. |
| ENG-IMW-09 | Tiếng Việt chính, seam vi/en; code identifier tiếng Anh | Nội dung nghiệp vụ và label Ionic cần localize đồng bộ; định dạng wire không phụ thuộc locale. |
| ENG-IMW-10 | Bản chưa lưu mặc định ở bộ nhớ tab; không service worker/offline queue | Back/Forward trong SPA không mất input; reload/OS eviction không được hứa khôi phục trước khi IMW-03 được triển khai và kiểm chứng. |

## 3. Nội dung kế thừa có giới hạn

Các nguyên tắc nghiệp vụ MyWHMS như single-company/multi-warehouse, permissions + warehouse scope, revision, transaction, reservation và giá trị chính xác tiếp tục do backend quyết định. Client không tạo quy tắc tính tồn, trạng thái hay thuế mới.

Nguồn MobileWeb đã có MW-01A..MW-03 được nghiệm thu ở repo đó. Repo Ionic bắt đầu từ IMW-00; không sao chép các trạng thái CLOSED, runtime logs hay Owner acceptance thành kết quả của mình. Có thể dùng fixture tổng hợp/đặc tả và evidence backend không bị ảnh hưởng sau delta review, giữ nguyên tested SHA.

## 4. Quyết định cần có trước khi mở rộng tương ứng

| Phạm vi | Điều kiện trước khi làm / phát hành |
|---|---|
| Confirm/Cancel/Close (IMW-02) | Giao việc increment cụ thể; giữ luật và quyền hiện hữu, thêm ca lost ACK/reservation. |
| IndexedDB recovery (IMW-03) | Chỉ thị triển khai roadmap bao gồm trial tổng hợp opt-in với expiry 24 giờ. Chính sách retention cho dữ liệu thật cần quyết định riêng. |
| Sales thật, dữ liệu người dùng thật | Chốt role và phạm vi khách hàng/đơn theo nhân viên; quyền kho chung hiện tại không chứng minh Sales-only. |
| PWA, đồng bộ offline, native/Capacitor, camera, barcode, GPS, push | Yêu cầu và qualification riêng; chọn Ionic không tự mở phạm vi native. |
| LAN/device, domain, VPS, DNS, production rollout | Chọn thiết bị, trust CA/HTTPS, cấu hình đích, người vận hành và lệnh triển khai cụ thể. |
| Thuế/UOM chuyển đổi, giao hàng, xuất kho, thu tiền | Spec nghiệp vụ, DTO và backend permission/transaction được kiểm chứng. |

Các bước này không chặn commit tài liệu hiện tại. Điều chỉnh thông thường về file, bố cục, test chọn lọc hoặc tên component trong phạm vi được giao do người triển khai tự quyết và ghi lại khi cần.
