# Smart Garden — Cấu trúc mã nguồn và tra cứu vấn đáp

ESP32 đo độ ẩm đất, đo nhiệt độ và điều khiển bơm. ESP32 trao đổi với backend qua MQTT. Backend cập nhật web qua Socket.IO, lưu số đo vào MongoDB và cung cấp REST API cho tài khoản, lịch sử và trạng thái thiết bị.

Bảng tra cứu bên dưới liên kết các chức năng CN01–CN08 với các đoạn mã dùng khi vấn đáp. [Thuyết minh dự án](proposal.pdf)

## 1. Tra nhanh theo chức năng

| Mã | Chức năng | Đoạn mã cần mở |
| --- | --- | --- |
| CN01 | Đọc độ ẩm đất và đưa lên web | [Đọc ADC](esp32/esp32_real.ino#L61) → [gửi MQTT](esp32/esp32_real.ino#L259) → [backend nhận](backend/src/server.ts#L131) → [phát Socket.IO](backend/src/server.ts#L116) → [frontend nhận](frontend/src/services/garden.socket.ts#L41) → [hiển thị](frontend/src/pages/Home.tsx#L189). |
| CN02 | Bật/tắt bơm và tưới AUTO/MANUAL | [Nút điều khiển](frontend/src/pages/Home.tsx#L286) → [gửi Socket.IO](frontend/src/services/garden.socket.ts#L13) → [nhận lệnh](backend/src/server.ts#L171) → [gửi MQTT](backend/src/server.ts#L94) → [ESP32 xử lý](esp32/esp32_real.ino#L172) → [xuất GPIO](esp32/esp32_real.ino#L88). [Tưới AUTO](esp32/esp32_real.ino#L109) chạy tại ESP32. |
| CN03 | Đo nhiệt độ môi trường | [DHT11 bản thật](esp32/esp32_real.ino#L250) hoặc [DHT22 bản demo](esp32/esp32_demo.ino#L239) → gửi cùng độ ẩm đất → trường `temperatureC` → [thẻ nhiệt độ](frontend/src/pages/Home.tsx#L146). |
| CN04 | Lưu số đo theo thời gian | [Xử lý bản tin MQTT](backend/src/server.ts#L111) → [SaveTelemetryService](backend/src/modules/infos/info.service.ts#L33) → [schema MongoDB](backend/src/modules/infos/info.model.ts#L4). |
| CN05 | Vẽ biểu đồ lịch sử | [Hook tải dữ liệu](frontend/src/hooks/useSensorHistory.ts#L14) → [REST có JWT](backend/src/modules/infos/info.route.ts#L8) → [gom mẫu trong MongoDB](backend/src/modules/infos/info.service.ts#L86) → [vẽ bằng Chart.js](frontend/src/components/SensorHistoryChart.tsx#L172). |
| CN06 | Báo đất khô và mất tín hiệu qua email | [Bộ theo dõi](backend/src/modules/alerts/garden-alert.ts#L29) → [lấy người nhận và giãn cách gửi](backend/src/modules/alerts/alert.service.ts#L56) → [soạn thư](backend/src/modules/alerts/alert.utils.ts#L25) → [Gmail SMTP](backend/src/modules/email/email.service.ts#L33). |
| CN07 | Đăng ký, đăng nhập và xác thực | [Biểu mẫu](frontend/src/pages/Login.tsx#L19) → [route tài khoản](backend/src/modules/users/user.route.ts#L8) → [bcrypt và MongoDB](backend/src/modules/users/user.service.ts#L48) → [JWT](backend/src/utils/token.ts#L10) → [middleware](backend/src/middlewares/auth.middleware.ts#L5). |
| CN08 | Website quản lý do nhóm xây dựng | [Gắn ứng dụng React](frontend/src/main.tsx) → [định tuyến](frontend/src/App.tsx#L8) → [trang giám sát](frontend/src/pages/Home.tsx#L21). [server.ts](backend/src/server.ts) tích hợp Express, Socket.IO, MQTT và MongoDB. |

## 2. Số đo từ cảm biến đến giao diện

```mermaid
flowchart LR
    Soil["Cảm biến đất · GPIO34"] --> ESP["ESP32"]
    DHT["DHT11 hoặc DHT22 · GPIO21"] --> ESP
    ESP -->|MQTT telemetry| Broker["MQTT broker"]
    Broker -->|MQTT telemetry| API["Node.js / Express"]
    API -->|Socket.IO telemetry| Web["React · Thẻ số đo"]
    API -->|Lưu mẫu| DB["MongoDB"]
    DB -->|Tổng hợp lịch sử| API
    API -->|REST /api/infos/chart| Chart["React · Chart.js"]
```

1. **Đọc và gửi.** Hai firmware đọc ADC 12 bit trên GPIO34 và quy đổi theo hai mốc khô/ướt về 0–100%. Bản thật dùng MKE-S13, lấy trung bình 10 lần đọc với mốc khô/ướt là 4095/1200. Bản demo dùng biến trở với mốc 0/4095. Mỗi 5 giây, `loop()` đọc cảm biến và gửi CSV `nhiệt_độ,độ_ẩm_đất` khi nhiệt độ hợp lệ và MQTT đã kết nối. [Bản thật](esp32/esp32_real.ino#L249) · [Bản demo](esp32/esp32_demo.ino#L238)
2. **Nhận và chuẩn hóa.** Backend subscribe `garden/garden-01/telemetry`. `handleTelemetryMessage()` gọi `ParseTelemetryPayload()` trong `info.service.ts` để đọc hai giá trị CSV, kiểm tra nhiệt độ hữu hạn và độ ẩm đất trong 0–100%, rồi lấy giờ backend làm `updatedAt`. [Nhận MQTT](backend/src/server.ts#L131) · [Giải mã CSV](backend/src/modules/infos/info.service.ts#L10)
3. **Đẩy lên web.** `handleTelemetryMessage()` giữ mẫu trong `latestTelemetry` và gọi `io.emit("telemetry", sample)` trước khi lưu MongoDB. [Dòng phát sự kiện](backend/src/server.ts#L116)
4. **Cập nhật giao diện.** `garden.socket.ts` nhận sự kiện `telemetry`. `updateTelemetry()` trong Zustand nhận hai trường số và cập nhật `temperature`, `humidity` cùng `updatedAt`. Hai thẻ trên `Home.tsx` hiển thị số đo và thời điểm cập nhật theo giờ Việt Nam. [Listener](frontend/src/services/garden.socket.ts#L41) · [Store](frontend/src/store/garden.store.ts#L33) · [Thẻ độ ẩm](frontend/src/pages/Home.tsx#L189)
5. **Đồng bộ lại.** Khi Socket.IO kết nối hoặc kết nối lại, frontend gửi `request_state`. Backend trả `initial_state` gồm trạng thái ESP32, trạng thái bơm, chế độ và mẫu gần nhất. Giao diện dùng đồng hồ trình duyệt để đánh dấu số đo cũ khi `updatedAt` đã quá 15 giây. [Yêu cầu trạng thái](frontend/src/services/garden.socket.ts#L35) · [Phản hồi](backend/src/server.ts#L169) · [Trạng thái giao diện](frontend/src/pages/Home.tsx#L50)

| Vị trí | Tên trường cho độ ẩm đất |
| --- | --- |
| ESP32 gửi CSV | Phần tử thứ hai trong `nhiệt_độ,độ_ẩm_đất`. |
| Backend chuẩn hóa và phát Socket.IO | `humidityPercent` chứa giá trị độ ẩm đất. |
| Zustand và thẻ trực tiếp | `humidity`, dùng chung `updatedAt` với nhiệt độ. |
| MongoDB và API biểu đồ | `moisture`. Một điểm biểu đồ chứa giá trị trung bình theo nhóm. |

## 3. Lệnh bơm và trạng thái thiết bị

1. Nút trên `Home.tsx` gọi `turnOn`, `turnOff` hoặc `changeMode` trong store. Socket.IO gửi `pump_control` khi bật/tắt và `mode_control` khi đổi chế độ. Khi bật/tắt, store cập nhật chế độ thành `MANUAL`. [Nút điều khiển](frontend/src/pages/Home.tsx#L286) · [Store](frontend/src/store/garden.store.ts#L58) · [Gửi sự kiện](frontend/src/services/garden.socket.ts#L13)
2. Backend kiểm tra giá trị lệnh rồi gọi `sendPumpCommand()` hoặc `sendModeCommand()`. Backend chuyển trạng thái sang `MANUAL` khi xử lý `pump_control`, phát `pump_state` về web và gửi chuỗi `ON`/`OFF` lên `pump/set` hoặc `AUTO`/`MANUAL` lên `mode/set`. [Gửi lệnh](backend/src/server.ts#L94) · [Nhận lệnh Socket.IO](backend/src/server.ts#L171)
3. Cả hai firmware nhận lệnh qua `onMqttMessage()` và chuyển sang `MANUAL` khi xử lý lệnh bật/tắt. `setPump()` điều khiển GPIO27. ESP32 gửi trạng thái logic của đầu ra và chế độ lên `pump/state` theo dạng `ON,MANUAL`. Backend phát lại `pump_state` để đồng bộ giao diện theo phản hồi ESP32. [Nhận lệnh](esp32/esp32_real.ino#L172) · [Điều khiển GPIO và báo trạng thái](esp32/esp32_real.ino#L78) · [Phản hồi backend](backend/src/server.ts#L147)
4. AUTO bật bơm khi đất **dưới 35%** và đã nghỉ đủ, tắt khi đất **trên 55%** hoặc đã chạy đủ thời lượng. Giới hạn chạy mặc định là 10 giây cho cả AUTO và MANUAL. AUTO nghỉ ít nhất 30 giây sau khi tắt bơm. [AUTO](esp32/esp32_real.ino#L109) · [MANUAL](esp32/esp32_real.ino#L101)

| Topic MQTT dưới `garden/garden-01/` | Chiều truyền | Nội dung |
| --- | --- | --- |
| `telemetry` | ESP32 → backend | CSV `nhiệt_độ,độ_ẩm_đất`. |
| `availability` | ESP32 hoặc broker → backend | `online` khi kết nối và Last Will `offline` khi rớt kết nối. |
| `pump/set` | Backend → ESP32 | `ON` hoặc `OFF`. |
| `mode/set` | Backend → ESP32 | `AUTO` hoặc `MANUAL`. |
| `pump/state` | ESP32 → backend | Chuỗi `trạng_thái_bơm,chế_độ`, ví dụ `OFF,AUTO`. |

Hai firmware cũng đọc tham số tùy chọn nếu chuỗi lệnh có kèm thời lượng hoặc ngưỡng, ví dụ `ON,10` và `AUTO,35,55`. [Xử lý lệnh trong firmware](esp32/esp32_real.ino#L126)

## 4. Lưu dữ liệu, biểu đồ, cảnh báo và đăng nhập

### MongoDB và biểu đồ

- `SaveTelemetryService()` lưu `temperature`, `moisture`, `createdAt` và `updatedAt`. Thời điểm bản ghi lấy từ `updatedAt` của mẫu đã phát qua Socket.IO. Sau khi kết nối MongoDB lúc khởi động, backend khôi phục mẫu đã lưu mới nhất với timestamp gốc nếu bộ nhớ chưa có mẫu. [Lưu và đọc mẫu](backend/src/modules/infos/info.service.ts#L33) · [Khôi phục lúc khởi động](backend/src/server.ts#L196)
- Sau khi lưu thành công, backend phát `history_updated`. Hook gọi `GET /api/infos/chart` với Bearer token khi mở biểu đồ, khi Socket.IO kết nối, khi nhận `history_updated` và mỗi 15 giây. Mỗi lần tải sẽ hủy yêu cầu trước còn chạy. [Backend](backend/src/server.ts#L119) · [Hook](frontend/src/hooks/useSensorHistory.ts#L14) · [HTTP client](frontend/src/services/history.service.ts#L7)
- `GetChartHistoryService()` lấy cửa sổ **30 phút** gần nhất với mốc bắt đầu làm tròn xuống đầu phút. MongoDB lọc theo `createdAt`, gom theo từng phút, tính trung bình nhiệt độ và độ ẩm đất, rồi đếm số mẫu. Chart.js vẽ **hai đường** với hai trục Y theo đơn vị của từng cảm biến. [Pipeline](backend/src/modules/infos/info.service.ts#L75) · [Biểu đồ](frontend/src/components/SensorHistoryChart.tsx#L172)

### Cảnh báo email

- Ở chế độ mặc định, đất khô khi các mẫu hợp lệ **dưới 35% trong ít nhất 5 phút liên tục**. Khoảng ngắt mẫu trên 15 giây làm chuỗi theo dõi bắt đầu lại. Cảnh báo mất tín hiệu khi đã **hơn 60 giây** kể từ mẫu hợp lệ hoặc tín hiệu `online` mới nhất. Bộ theo dõi chỉ dùng các bản tin mới, bỏ qua bản tin retained khi tính thời gian cảnh báo. [Điều kiện cảnh báo](backend/src/modules/alerts/garden-alert.ts) · [Nhận MQTT](backend/src/server.ts#L111)
- `StartGardenAlerts()` lấy email đã đăng ký trong MongoDB và gửi riêng từng địa chỉ qua Nodemailer/Gmail SMTP. Cần `GMAIL_USER` và `GMAIL_APP_PASSWORD` để bật cảnh báo. Backend giữ mốc giãn cách 30 phút theo người nhận và loại cảnh báo trong RAM. Khi gửi thất bại, hệ thống có thể thử lại sau 60 giây nếu điều kiện còn hiệu lực. [Điều phối gửi](backend/src/modules/alerts/alert.service.ts) · [Gmail SMTP](backend/src/modules/email/email.service.ts)
- `EMAIL_ALERT_DEMO=1` đặt thời gian đất khô, mất tín hiệu, giãn cách gửi và thử lại thành 10 giây. Ngưỡng đất khô là 35% ở cả hai chế độ. [Cấu hình demo](backend/src/modules/alerts/alert.service.ts#L20)

### Đăng ký và đăng nhập

Form gọi store và gửi HTTP đến `POST /api/users/register` hoặc `POST /api/users/login`. Backend kiểm tra thông tin, băm mật khẩu khi tạo tài khoản hoặc so bản băm khi đăng nhập. JWT hết hạn sau 7 ngày. Frontend lưu token trong `localStorage`, dùng khi gọi `GET /api/users/auth` và API biểu đồ. [Biểu mẫu](frontend/src/pages/Login.tsx) · [Dịch vụ người dùng](backend/src/modules/users/user.service.ts) · [JWT](backend/src/utils/token.ts) · [Phiên frontend](frontend/src/store/auth.store.ts)

## 5. Danh mục file theo chức năng

Các đường dẫn trong bảng bắt đầu từ thư mục gốc của repo.

### Firmware và tài liệu

| File | Nhiệm vụ |
| --- | --- |
| `esp32/esp32_real.ino` | Firmware bản thật dùng MKE-S13 và DHT11. Đọc trung bình ADC, gửi CSV qua MQTT, xử lý AUTO/MANUAL và điều khiển bơm. |
| `esp32/esp32_demo.ino` | Firmware mô phỏng dùng biến trở và DHT22. Dùng cùng topic MQTT và định dạng bản tin như bản thật. |
| `proposal.pdf` | Thuyết minh của nhóm, gồm thiết kế, mục tiêu CN01–CN08, phân công và tiêu chí nghiệm thu dự kiến. |
| `20_24127264_24127355_FINAL.md`, `output/pdf/20_24127264_24127355_FINAL.PDF` | Báo cáo cuối kỳ và bản PDF đã xuất. |
| `anh-bao-cao/` | Ảnh chụp trang đăng ký, đăng nhập và giám sát dùng trong báo cáo. |
| `TCTA_YÊU CẦU BÁO CÁO CUỐI KỲ.pdf` | Yêu cầu nội dung báo cáo cuối kỳ. |
| `yeu-cau-de/TCTA_QUY ĐỊNH ĐỒ ÁN CUỐI KỲ.pdf` | Quy định của môn học và cách đánh giá các luồng xử lý, sản phẩm và vấn đáp. |
| `yeu-cau-de/TCTA_YÊU CẦU THUYẾT MINH DỰ ÁN.pdf` | Yêu cầu nội dung và định dạng bản thuyết minh. |
| `CAU_TRUC_HE_THONG.md` | Danh mục file và bản đồ tra cứu vấn đáp theo mã nguồn hiện tại. |
| `.gitignore` | Quy tắc bỏ qua file môi trường và thư mục phụ thuộc. |

### Backend — Khởi tạo, xác thực và tiện ích

| File | Nhiệm vụ |
| --- | --- |
| `backend/src/server.ts` | Entry point. Gắn route REST, kết nối MQTT, phát và nhận Socket.IO, điều phối số đo, trạng thái và lệnh bơm. |
| `backend/src/configs/db.ts` | Mở kết nối MongoDB qua Mongoose bằng `MONGO_URL`. |
| `backend/src/middlewares/auth.middleware.ts` | Đọc Bearer token, xác thực JWT và gắn thông tin vào `req.user`. |
| `backend/src/modules/users/user.route.ts` | Khai báo route đăng ký, đăng nhập và kiểm tra phiên. |
| `backend/src/modules/users/user.controller.ts` | Nhận request, gọi service và trả kết quả qua HTTP. |
| `backend/src/modules/users/user.service.ts` | Kiểm tra và chuẩn hóa dữ liệu, kiểm tra trùng, băm/so mật khẩu, tạo JWT và lấy thông tin tài khoản. |
| `backend/src/modules/users/user.model.ts` | Schema và model Mongoose cho tài khoản. |
| `backend/src/modules/users/types.ts` | Kiểu dữ liệu tài khoản, đầu vào đăng nhập/đăng ký và phản hồi xác thực. |
| `backend/src/utils/token.ts` | Ký JWT có ID tài khoản và kiểm tra token khi nhận yêu cầu. |
| `backend/src/utils/CatchAsync.ts` | Chuyển lỗi từ handler bất đồng bộ đến middleware lỗi Express. |
| `backend/src/utils/ErrorHandler.ts` | Định nghĩa lỗi có mã HTTP, ghi log và tạo phản hồi lỗi JSON. |
| `backend/src/utils/SendResponse.ts` | Tạo cấu trúc JSON cho phản hồi thành công. |
| `backend/src/utils/logger.ts` | In log theo nhóm WEB, DB, SOCKET, ESP32 và EMAIL. |
| `backend/src/types/express.d.ts` | Bổ sung trường `req.user` vào kiểu Request của Express. |
| `backend/src/types/global.types.ts` | Kiểu chung cho ID và timestamp của bản ghi MongoDB. |
| `backend/src/types/jsonwebtoken.d.ts` | Khai báo kiểu cho phần API `jsonwebtoken` được sử dụng. |
| `backend/src/modules/index.ts`, `backend/src/modules/users/index.ts`, `backend/src/utils/index.ts` | Tập hợp các export của nhóm module, tài khoản và tiện ích. |

### Backend — Số đo, lịch sử và cảnh báo

| File | Nhiệm vụ |
| --- | --- |
| `backend/src/modules/infos/info.route.ts` | Khai báo `GET /api/infos/chart` có middleware JWT. |
| `backend/src/modules/infos/info.controller.ts` | Gọi service lấy lịch sử và trả kết quả qua HTTP. |
| `backend/src/modules/infos/info.service.ts` | Giải mã CSV, ghi số đo, lấy mẫu gần nhất và tổng hợp lịch sử theo phút trong MongoDB. |
| `backend/src/modules/infos/info.model.ts` | Schema số đo, điều kiện giá trị hợp lệ và chỉ mục theo `createdAt`. |
| `backend/src/modules/infos/info.types.ts` | Kiểu mẫu telemetry, điểm và phản hồi biểu đồ. |
| `backend/src/modules/alerts/garden-alert.ts` | Theo dõi độ ẩm dưới ngưỡng và thời gian mất tín hiệu. |
| `backend/src/modules/alerts/alert.service.ts` | Chọn thời gian cảnh báo thường hoặc demo, lấy người nhận và quản lý giãn cách gửi trong RAM. |
| `backend/src/modules/alerts/alert.utils.ts` | Soạn tiêu đề và nội dung email, định dạng thời gian và số đo theo kiểu Việt Nam. |
| `backend/src/modules/email/email.service.ts` | Đọc cấu hình Gmail và gửi thư bằng Nodemailer qua SMTP. |
| `backend/src/modules/infos/index.ts`, `backend/src/modules/alerts/index.ts`, `backend/src/modules/email/index.ts` | Tập hợp các export của từng module. |

### Frontend — Giao diện và xử lý dữ liệu

| File | Nhiệm vụ |
| --- | --- |
| `frontend/index.html` | Trang HTML có điểm gắn React và nạp `main.tsx`. |
| `frontend/src/main.tsx` | Tạo React root, nạp CSS và khởi tạo BrowserRouter. |
| `frontend/src/App.tsx` | Kiểm tra phiên, điều hướng trang đăng nhập/trang chủ và gắn thông báo. |
| `frontend/src/pages/Home.tsx` | Hiển thị nhiệt độ, độ ẩm đất, trạng thái chip, kết nối, nút tưới và biểu đồ. |
| `frontend/src/pages/Login.tsx` | Biểu mẫu đăng ký và đăng nhập, kiểm tra dữ liệu đầu vào. |
| `frontend/src/components/Navbar.tsx` | Thanh điều hướng, tên người dùng và nút đăng xuất. |
| `frontend/src/components/SensorHistoryChart.tsx` | Vẽ hai đường Chart.js, hiển thị tooltip, trạng thái tải/lỗi/trống và nút làm mới. |
| `frontend/src/hooks/useSensorHistory.ts` | Tải và làm mới lịch sử, hủy yêu cầu cũ và dọn listener khi rời trang. |
| `frontend/src/services/api.config.ts` | Xác định địa chỉ backend và URL nhóm API tài khoản từ biến môi trường Vite. |
| `frontend/src/services/auth.service.ts` | Đọc token và gọi các REST API tài khoản. |
| `frontend/src/services/garden.socket.ts` | Quản lý Socket.IO, gửi lệnh bơm/chế độ và nhận sự kiện thiết bị. |
| `frontend/src/services/history.service.ts` | Gọi REST API để tải lịch sử 30 phút kèm Bearer token. |
| `frontend/src/store/auth.store.ts` | Giữ tài khoản và JWT, kiểm tra phiên, đăng ký, đăng nhập và đăng xuất. |
| `frontend/src/store/garden.store.ts` | Giữ số đo trực tiếp, trạng thái bơm, chế độ và kết nối. Đồng bộ qua Socket.IO. |
| `frontend/src/types/auth.ts` | Kiểu dữ liệu tài khoản, đăng nhập/đăng ký và kết quả HTTP. |
| `frontend/src/types/garden.ts` | Kiểu telemetry, snapshot, trạng thái bơm và dữ liệu biểu đồ. |
| `frontend/src/utils/dateTime.ts` | Định dạng giờ Việt Nam, nhiệt độ và độ ẩm. |
| Các file `index.ts` trong `frontend/src/{components,hooks,pages,services,store,types,utils}/` | Tập hợp các export để import theo thư mục. |
| `frontend/src/index.css` | Nạp font và Tailwind CSS, khai báo nền và kiểu thẻ dùng chung. |
| `frontend/public/favicon.svg` | Tệp biểu tượng tab trình duyệt. |

### Cấu hình, hướng dẫn và kiểm thử

| File | Nhiệm vụ |
| --- | --- |
| `backend/package.json` | Thư viện backend và các lệnh dev, build, start, test. |
| `backend/package-lock.json`, `backend/yarn.lock` | Khóa phiên bản cây phụ thuộc backend cho npm và Yarn tương ứng. |
| `backend/tsconfig.json` | Cấu hình TypeScript backend, biên dịch `src/` ra `dist/`. |
| `backend/.gitignore` | Bỏ qua các file build, phụ thuộc, nhật ký và file làm việc cục bộ. |
| `backend/.env` | Cấu hình cục bộ nếu có. Backend đọc các biến kết nối MongoDB, MQTT, cổng HTTP, khóa JWT và dịch vụ email. |
| `frontend/package.json` | Thư viện frontend và các lệnh dev, build, lint, preview, test. |
| `frontend/package-lock.json`, `frontend/yarn.lock` | Khóa phiên bản cây phụ thuộc frontend cho npm và Yarn tương ứng. |
| `frontend/tsconfig.json` | Tham chiếu cấu hình TypeScript của ứng dụng và của Vite. |
| `frontend/tsconfig.app.json` | Cấu hình TypeScript và JSX cho `frontend/src/`. |
| `frontend/tsconfig.node.json` | Cấu hình TypeScript cho `vite.config.ts`. |
| `frontend/vite.config.ts` | Đăng ký plugin React và Tailwind CSS. |
| `frontend/.oxlintrc.json` | Cấu hình Oxlint, gồm quy tắc React Hooks và export component. |
| `frontend/.gitignore` | Bỏ qua các file build, phụ thuộc, nhật ký và file làm việc cục bộ. |
| `frontend/README.md` | Hướng dẫn khởi chạy. Các phần về đồng bộ số đo, biểu đồ, email và kiểm thử mô tả phiên bản trước. |

## 6. Đối chiếu với thuyết minh và kiểm thử

- **Phần cứng.** Thuyết minh dự kiến DHT20 qua I²C. Firmware bản thật dùng DHT11 trên GPIO21, còn bản demo dùng DHT22 trên cùng chân. [Thuyết minh](proposal.pdf) · [Bản thật](esp32/esp32_real.ino#L220) · [Bản demo](esp32/esp32_demo.ino#L209)
- **Lịch sử.** Schema lưu số đo nhiệt độ và độ ẩm đất theo thời gian. Trạng thái/lệnh bơm được trao đổi qua MQTT và Socket.IO, với trạng thái gần nhất giữ trong bộ nhớ backend. API biểu đồ tổng hợp số đo theo phút. [Schema](backend/src/modules/infos/info.model.ts) · [Trạng thái thiết bị](backend/src/server.ts#L34) · [Pipeline](backend/src/modules/infos/info.service.ts#L86)
- **Xác thực.** React yêu cầu token để mở trang giám sát. Backend kiểm tra Bearer JWT ở `GET /api/users/auth` và `GET /api/infos/chart`. Lệnh bơm và đổi chế độ đi qua Socket.IO, nơi backend kiểm tra giá trị lệnh trước khi gửi MQTT. [Điều hướng](frontend/src/App.tsx) · [Route người dùng](backend/src/modules/users/user.route.ts) · [Route số đo](backend/src/modules/infos/info.route.ts) · [Điều khiển](backend/src/server.ts#L171)
- **Kiểm thử.** Các bộ test cũ đã được xóa trong lần tái cấu trúc. Script `npm test` của backend và frontend vẫn trỏ tới `tests/*.test.ts`. [Script backend](backend/package.json#L9) · [Script frontend](frontend/package.json#L11)
