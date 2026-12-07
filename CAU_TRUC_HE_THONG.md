# Smart Garden — Cấu trúc mã nguồn và tra cứu vấn đáp

ESP32 đo độ ẩm đất, đo nhiệt độ và điều khiển bơm. ESP32 trao đổi với backend qua MQTT. Backend cập nhật web qua Socket.IO, lưu số đo vào MongoDB và cung cấp REST API cho tài khoản, lịch sử và trạng thái thiết bị.

Mã chức năng CN01–CN08 lấy từ [thuyết minh dự án](proposal.pdf). Các luồng dưới đây mô tả mã nguồn hiện tại. Tìm cụm `Vấn đáp` trong mã để đến các đoạn cần chỉ trực tiếp.

## 1. Tra nhanh theo chức năng

| Mã | Chức năng | Đoạn mã cần mở |
| --- | --- | --- |
| CN01 | Đọc độ ẩm đất và đưa lên web | [Đọc ADC](chip.c%2B%2B#L63) → [publish MQTT](chip.c%2B%2B#L264) → [backend nhận](backend/src/server.ts#L182) → [backend phát Socket.IO](backend/src/server.ts#L62) → [frontend nhận](frontend/src/services/garden.socket.ts#L52) → [hiển thị](frontend/src/pages/Home.tsx#L203). |
| CN02 | Bật/tắt bơm và tưới AUTO/MANUAL | [Nút điều khiển](frontend/src/pages/Home.tsx#L326) → [gửi Socket.IO](frontend/src/services/garden.socket.ts#L16) → [nhận lệnh](backend/src/server.ts#L234) → [publish MQTT](backend/src/server.ts#L148) → [ESP32 xử lý](chip.c%2B%2B#L121) → [xuất GPIO](chip.c%2B%2B#L81). [Tưới AUTO](chip.c%2B%2B#L103) chạy tại ESP32. |
| CN03 | Đo nhiệt độ môi trường | [DHT22 đọc nhiệt độ](chip.c%2B%2B#L253) → cùng bản tin MQTT với độ ẩm đất → trường `temperatureC` → [thẻ nhiệt độ](frontend/src/pages/Home.tsx). |
| CN04 | Lưu số đo theo thời gian | [TelemetryReceiver.receive](backend/src/modules/infos/telemetry.ts#L85) → [SaveTelemetryService](backend/src/modules/infos/info.service.ts#L21) → [schema MongoDB](backend/src/modules/infos/info.model.ts#L4). |
| CN05 | Vẽ biểu đồ lịch sử | [Hook tải dữ liệu](frontend/src/hooks/useSensorHistory.ts#L16) → [REST có JWT](backend/src/modules/infos/info.route.ts) → [gom mẫu trong MongoDB](backend/src/modules/infos/info.chart.ts#L40) → [vẽ bằng Chart.js](frontend/src/components/SensorHistoryChart.tsx). |
| CN06 | Báo đất khô và mất tín hiệu qua email | [Bộ theo dõi](backend/src/modules/alerts/garden-alert.ts#L25) → [lấy người nhận và giãn cách gửi](backend/src/modules/alerts/email-alert.service.ts#L77) → [Gmail SMTP hoặc Brevo](backend/src/modules/alerts/email-transport.ts#L91). |
| CN07 | Đăng ký, đăng nhập và xác thực | [Biểu mẫu](frontend/src/pages/Login.tsx#L20) → [route tài khoản](backend/src/modules/users/user.route.ts) → [bcrypt và MongoDB](backend/src/modules/users/user.service.ts#L52) → [JWT](backend/src/utils/token.ts#L10) → [middleware](backend/src/middlewares/auth.middleware.ts#L7). |
| CN08 | Website quản lý do nhóm xây dựng | [Gắn ứng dụng React](frontend/src/main.tsx) → [định tuyến](frontend/src/App.tsx#L9) → [trang giám sát](frontend/src/pages/Home.tsx#L20). [server.ts](backend/src/server.ts) tích hợp Express, Socket.IO, MQTT và MongoDB. |

## 2. Số đo từ cảm biến đến giao diện

```mermaid
flowchart LR
    Soil["Cảm biến đất · GPIO34"] --> ESP["ESP32"]
    DHT["DHT22 · GPIO21"] --> ESP
    ESP -->|MQTT telemetry| Broker["MQTT broker"]
    Broker -->|MQTT telemetry| API["Node.js / Express"]
    API -->|Socket.IO telemetry| Web["React · Thẻ số đo"]
    API -->|Lưu mẫu| DB["MongoDB"]
    DB -->|Tổng hợp lịch sử| API
    API -->|REST /api/infos/chart| Chart["React · Chart.js"]
```

1. **Đọc và gửi.** `readSoilPercent()` đọc ADC 12 bit trên GPIO34, nội suy giữa mốc khô và ướt rồi giới hạn kết quả trong 0–100%. `loop()` lấy mẫu mỗi 5 giây. `chip.c++` gửi CSV theo thứ tự `nhiệt_độ,độ_ẩm_đất` khi nhiệt độ hợp lệ và có kết nối MQTT. `esp32/main.ino` gửi JSON gồm `temperatureC`, `humidityPercent` từ DHT22 và `soilMoisturePercent` từ ADC. [Gửi CSV](chip.c%2B%2B#L264) · [Gửi JSON](esp32/main.ino#L198)
2. **Nhận và chuẩn hóa.** Backend subscribe `garden/garden-01/telemetry`. Nhánh `case topicTelemetry` gọi `ParseTelemetryPayload()` rồi `telemetry.receive()`. `NormalizeTelemetry()` ưu tiên `soilMoisturePercent` khi có trường này, kiểm tra nhiệt độ hữu hạn và độ ẩm đất 0–100%, rồi lấy giờ backend làm `updatedAt`. [Nhận MQTT](backend/src/server.ts#L182) · [Chuẩn hóa](backend/src/modules/infos/telemetry.ts#L35)
3. **Đẩy lên web.** Receiver giữ mẫu trong bộ nhớ rồi gọi callback `onTelemetry`. Callback tại **`backend/src/server.ts:62`** gọi **`io.emit("telemetry", sample)`** để phát mẫu đến các client Socket.IO. [Dòng phát sự kiện](backend/src/server.ts#L62)
4. **Cập nhật giao diện.** `garden.socket.ts` đăng ký `socket.on("telemetry", handlers.onTelemetry)`. Store chuyển mẫu qua `mergeTelemetry()` để kiểm tra tính hợp lệ và timestamp. `Home.tsx` đọc `humidity` từ store và hiển thị bằng `formatHumidity(humidity)`. [Listener](frontend/src/services/garden.socket.ts#L52) · [Store](frontend/src/store/garden.store.ts#L40) · [Thẻ độ ẩm](frontend/src/pages/Home.tsx#L203)
5. **Đồng bộ lại.** Khi Socket.IO kết nối, frontend gửi `request_state` để nhận `initial_state`. Frontend cũng gọi `GET /api/device/status` định kỳ 15 giây và khi quay lại trang hoặc có mạng trở lại. `mergeTelemetry()` giữ mẫu mới hơn nếu snapshot HTTP đến chậm. Giao diện dựa vào giờ backend ước lượng để báo số đo cũ khi quá 15 giây. [Đồng bộ trạng thái](frontend/src/store/garden.store.ts) · [So timestamp](frontend/src/utils/telemetry.ts) · [Trạng thái giao diện](frontend/src/pages/Home.tsx)

| Vị trí | Tên trường cho độ ẩm đất |
| --- | --- |
| ESP32 gửi CSV | Phần tử thứ hai trong `nhiệt_độ,độ_ẩm_đất`. |
| ESP32 gửi JSON | `soilMoisturePercent`. `humidityPercent` trong JSON gốc là độ ẩm không khí từ DHT22. |
| Backend chuẩn hóa và phát Socket.IO | `humidityPercent` chứa giá trị độ ẩm đất. |
| Zustand và thẻ trực tiếp | `humidity`, đi cùng `humidityUpdatedAt`. |
| MongoDB và API biểu đồ | `moisture`. Một điểm biểu đồ chứa giá trị trung bình theo nhóm. |

## 3. Lệnh bơm và trạng thái thiết bị

1. Nút trên `Home.tsx` gọi `turnOn`, `turnOff` hoặc `changeMode` trong store. Socket.IO gửi `pump_control` và `mode_control`. Khi bấm bật/tắt, frontend gửi thêm yêu cầu về `MANUAL`. [Nút điều khiển](frontend/src/pages/Home.tsx#L326) · [Gửi sự kiện](frontend/src/services/garden.socket.ts)
2. Backend kiểm tra giá trị lệnh rồi gọi `sendPumpCommand()` hoặc `sendModeCommand()`. Hai hàm publish lên `pump/set` hoặc `mode/set` dưới tiền tố `garden/garden-01/`. Lệnh dùng chuỗi phân tách bằng dấu phẩy. Ví dụ `ON,10` và `AUTO,35,55` khi có tham số tùy chọn. [Gửi lệnh](backend/src/server.ts#L132)
3. `chip.c++` nhận chuỗi lệnh qua `onMqttMessage()`, gọi hàm xử lý theo topic và đổi GPIO27 qua `setPump()`. ESP32 gửi trạng thái điều khiển và chế độ lên `pump/state`. Backend phát `pump_state` về web. Giao diện cập nhật ngay từ lệnh và cập nhật tiếp khi có phản hồi từ ESP32. [Firmware](chip.c%2B%2B#L77) · [Phản hồi backend](backend/src/server.ts)
4. AUTO dùng hai ngưỡng mặc định. Đất **dưới 35%** và đã nghỉ đủ thì bật bơm, đất **trên 55%** thì tắt. Giới hạn chạy mặc định 10 giây và thời gian nghỉ AUTO 30 giây. MANUAL nhận thao tác từ web và cũng có giới hạn chạy. [AUTO](chip.c%2B%2B#L103) · [MANUAL](chip.c%2B%2B)

| Topic MQTT dưới `garden/garden-01/` | Chiều truyền | Nội dung |
| --- | --- | --- |
| `telemetry` | ESP32 → backend | Nhiệt độ và độ ẩm đất dưới dạng CSV hoặc JSON. |
| `availability` | ESP32 hoặc broker → backend | `online` khi kết nối và Last Will `offline` khi rớt kết nối. |
| `pump/set` | Backend → ESP32 | ON/OFF, có thể kèm giới hạn thời gian chạy. |
| `mode/set` | Backend → ESP32 | AUTO/MANUAL, có thể kèm cặp ngưỡng. |
| `pump/state` | ESP32 → backend | Trạng thái chân điều khiển bơm và chế độ. |

Backend hiện publish lệnh theo giao thức của `chip.c++`. `esp32/main.ino` giải mã **lệnh JSON**, nên hai firmware cùng được backend hỗ trợ ở chiều ESP32 gửi số đo và trạng thái. [Backend publish](backend/src/server.ts#L132) · [Firmware đọc JSON](esp32/main.ino#L251)

## 4. Lưu dữ liệu, biểu đồ, cảnh báo và đăng nhập

### MongoDB và biểu đồ

- Backend phát `telemetry` ngay khi có mẫu hợp lệ rồi lưu `temperature`, `moisture`, `createdAt` và `updatedAt`. Timestamp Socket.IO và timestamp bản ghi lấy từ giờ backend tiếp nhận. Khi MongoDB kết nối lại, backend có thể khôi phục mẫu đã lưu gần nhất với giờ gốc. [Xử lý mẫu](backend/src/modules/infos/telemetry.ts) · [Lưu và đọc mẫu](backend/src/modules/infos/info.service.ts)
- Sau khi lưu thành công, backend phát `history_updated`. Hook đợi khoảng 250 ms để gộp các sự kiện rồi gọi `GET /api/infos/chart?range=30m` với Bearer token. Hook cũng tải định kỳ 15 giây. [Backend](backend/src/server.ts#L64) · [Hook](frontend/src/hooks/useSensorHistory.ts#L58) · [HTTP client](frontend/src/services/history.service.ts)
- Pipeline lọc mẫu theo `createdAt`, gom theo mốc đầu nhóm, tính trung bình nhiệt độ và độ ẩm đất, rồi đếm số mẫu. API chấp nhận `30m`/1 phút, `1h`/5 phút, `24h`/1 giờ và `7d`/6 giờ. Giao diện hiện vẽ **hai đường** trong **30 phút** gần nhất, dùng hai trục Y theo đơn vị của từng cảm biến. [Pipeline](backend/src/modules/infos/info.chart.ts) · [Biểu đồ](frontend/src/components/SensorHistoryChart.tsx)

### Cảnh báo email

- Đất khô khi các mẫu hợp lệ **dưới 35% trong ít nhất 5 phút liên tục**. Khoảng ngắt mẫu lớn hơn 15 giây sẽ bắt đầu lại chuỗi theo dõi. Cảnh báo mất tín hiệu khi backend chờ **hơn 60 giây** mà chưa có mẫu hợp lệ hoặc tín hiệu `online` mới. [Điều kiện cảnh báo](backend/src/modules/alerts/garden-alert.ts)
- Backend lấy email đã đăng ký trong MongoDB và gửi riêng từng địa chỉ. Thời gian giãn cách là 30 phút theo người nhận, thiết bị và loại cảnh báo. Khi nhà cung cấp báo lỗi tạm thời, hệ thống có thể thử lại sau một phút. Cấu hình Gmail hợp lệ được ưu tiên. Khi các biến Gmail vắng mặt, hệ thống dùng Brevo nếu cấu hình Brevo đầy đủ. [Điều phối gửi](backend/src/modules/alerts/email-alert.service.ts) · [Nhà cung cấp](backend/src/modules/alerts/email-transport.ts)

### Đăng ký và đăng nhập

Form gọi store và gửi HTTP đến `POST /api/users/register` hoặc `POST /api/users/login`. Backend kiểm tra thông tin, băm mật khẩu khi tạo tài khoản hoặc so bản băm khi đăng nhập. JWT hết hạn sau 7 ngày. Frontend lưu token trong `localStorage`, dùng khi gọi `GET /api/users/auth` và API biểu đồ. [Biểu mẫu](frontend/src/pages/Login.tsx) · [Dịch vụ người dùng](backend/src/modules/users/user.service.ts) · [JWT](backend/src/utils/token.ts) · [Phiên frontend](frontend/src/store/auth.store.ts)

## 5. Danh mục file theo chức năng

Các đường dẫn trong bảng bắt đầu từ thư mục gốc của repo.

### Firmware và tài liệu

| File | Nhiệm vụ |
| --- | --- |
| `chip.c++` | Firmware dùng giao thức CSV của backend hiện tại. Đọc ADC và DHT22, gửi mẫu MQTT, nhận lệnh, điều khiển bơm và báo trạng thái. |
| `esp32/main.ino` | Firmware dùng JSON. Có cấu hình chân, hiệu chuẩn ADC, Wi-Fi/MQTT, đọc DHT22, nhận lệnh JSON, chạy AUTO và giới hạn thời gian chạy bơm. |
| `proposal.pdf` | Thuyết minh của nhóm, gồm thiết kế, mục tiêu CN01–CN08, phân công và tiêu chí nghiệm thu dự kiến. |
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

### Backend — Số đo, lịch sử và cảnh báo

| File | Nhiệm vụ |
| --- | --- |
| `backend/src/modules/infos/telemetry.ts` | Giải mã CSV/JSON, xác thực và chuẩn hóa mẫu, lưu mẫu gần nhất trong RAM, phát sự kiện và điều phối lưu. |
| `backend/src/modules/infos/info.route.ts` | Định tuyến ghi mẫu, đọc số đo gần nhất và đọc biểu đồ. |
| `backend/src/modules/infos/info.controller.ts` | Đọc body và query của HTTP, gọi service và trả dữ liệu. |
| `backend/src/modules/infos/info.service.ts` | Ghi số đo, lấy mẫu gần nhất và lấy lịch sử đã gom nhóm từ MongoDB. |
| `backend/src/modules/infos/info.model.ts` | Schema số đo, điều kiện giá trị hợp lệ và chỉ mục theo `createdAt`. |
| `backend/src/modules/infos/info.chart.ts` | Xác thực `range`, xác định độ rộng nhóm và dựng MongoDB aggregation pipeline. |
| `backend/src/modules/infos/info.types.ts` | Kiểu bản ghi, bộ lọc thời gian, điểm và phản hồi biểu đồ. |
| `backend/src/modules/alerts/garden-alert.ts` | Theo dõi độ ẩm dưới ngưỡng và thời gian mất tín hiệu. |
| `backend/src/modules/alerts/email-alert.service.ts` | Soạn thư, lấy người nhận, lưu trạng thái giãn cách theo địa chỉ và điều phối gửi. |
| `backend/src/modules/alerts/email-transport.ts` | Gửi thư qua Gmail SMTP hoặc Brevo và phân loại kết quả của nhà cung cấp. |

### Frontend — Giao diện và xử lý dữ liệu

| File | Nhiệm vụ |
| --- | --- |
| `frontend/index.html` | Trang HTML có điểm gắn React và nạp `main.tsx`. |
| `frontend/src/main.tsx` | Tạo React root, nạp CSS và khởi tạo BrowserRouter. |
| `frontend/src/App.tsx` | Kiểm tra phiên, điều hướng trang đăng nhập/trang chủ và gắn thông báo. |
| `frontend/src/pages/Home.tsx` | Hiển thị nhiệt độ, độ ẩm đất, trạng thái chip, kết nối, nút tưới và biểu đồ. |
| `frontend/src/pages/Login.tsx` | Biểu mẫu đăng ký và đăng nhập, kiểm tra dữ liệu đầu vào. |
| `frontend/src/components/Navbar.tsx` | Thanh điều hướng, tên người dùng và nút đăng xuất. |
| `frontend/src/components/SensorHistoryChart.tsx` | Vẽ hai đường Chart.js, hiển thị tooltip, trạng thái tải/lỗi/trống và bảng số liệu cho trình đọc màn hình. |
| `frontend/src/hooks/useSensorHistory.ts` | Tải và làm mới lịch sử, gộp yêu cầu và dọn listener khi rời trang. |
| `frontend/src/services/api.config.ts` | Xác định địa chỉ backend và URL nhóm API tài khoản từ biến môi trường Vite. |
| `frontend/src/services/auth.service.ts` | Đọc token và gọi các REST API tài khoản. |
| `frontend/src/services/garden.socket.ts` | Quản lý Socket.IO, gửi lệnh bơm/chế độ và nhận sự kiện thiết bị. |
| `frontend/src/services/history.service.ts` | Gọi REST API để tải lịch sử và snapshot thiết bị. |
| `frontend/src/store/auth.store.ts` | Giữ tài khoản và JWT, kiểm tra phiên, đăng ký, đăng nhập và đăng xuất. |
| `frontend/src/store/garden.store.ts` | Giữ số đo trực tiếp, trạng thái bơm, chế độ và kết nối. Đồng bộ qua Socket.IO và HTTP. |
| `frontend/src/types/auth.ts` | Kiểu dữ liệu tài khoản, đăng nhập/đăng ký và kết quả HTTP. |
| `frontend/src/types/garden.ts` | Kiểu telemetry, snapshot, trạng thái bơm và dữ liệu biểu đồ. |
| `frontend/src/utils/dateTime.ts` | Định dạng giờ Việt Nam, nhiệt độ và độ ẩm. |
| `frontend/src/utils/telemetry.ts` | Từ chối mẫu thiếu timestamp hoặc không hợp lệ và ngăn mẫu cũ ghi đè mẫu mới. |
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
| `backend/tests/telemetry.test.ts` | Kiểm tra giải mã, lọc, timestamp, thứ tự phát/lưu và khôi phục số đo. |
| `backend/tests/info-chart.test.ts` | Kiểm tra tham số, tổng hợp, JWT và trạng thái API biểu đồ. |
| `backend/tests/email-alert.test.ts` | Kiểm tra điều kiện cảnh báo, nội dung, nhà cung cấp và thử gửi lại bằng dữ liệu giả lập. |
| `frontend/package.json` | Thư viện frontend và các lệnh dev, build, lint, preview, test. |
| `frontend/package-lock.json`, `frontend/yarn.lock` | Khóa phiên bản cây phụ thuộc frontend cho npm và Yarn tương ứng. |
| `frontend/tsconfig.json` | Tham chiếu cấu hình TypeScript của ứng dụng và của Vite. |
| `frontend/tsconfig.app.json` | Cấu hình TypeScript và JSX cho `frontend/src/`. |
| `frontend/tsconfig.node.json` | Cấu hình TypeScript cho `vite.config.ts`. |
| `frontend/vite.config.ts` | Đăng ký plugin React và Tailwind CSS. |
| `frontend/.oxlintrc.json` | Cấu hình Oxlint, gồm quy tắc React Hooks và export component. |
| `frontend/.gitignore` | Bỏ qua các file build, phụ thuộc, nhật ký và file làm việc cục bộ. |
| `frontend/tests/sensors.test.ts` | Kiểm tra định dạng số, giờ Việt Nam, số 0%, timestamp và ghép dữ liệu cảm biến. |
| `frontend/README.md` | Hướng dẫn khởi chạy, cấu hình email, mô phỏng và kiểm tra. Phần biểu đồ mô tả giao diện và API ở phiên bản trước. |

## 6. Đối chiếu với thuyết minh và bộ test

- **Phần cứng.** Thuyết minh dự kiến DHT20 qua I²C. Hai firmware trong repo cấu hình DHT22 qua GPIO21. [Thuyết minh](proposal.pdf) · [Firmware CSV](chip.c%2B%2B) · [Firmware JSON](esp32/main.ino)
- **Lịch sử.** Schema hiện lưu số đo nhiệt độ và độ ẩm đất theo thời gian. Trạng thái/lệnh bơm được trao đổi qua MQTT và Socket.IO, và trạng thái gần nhất được giữ trong bộ nhớ backend. API biểu đồ lọc theo thời gian. [Schema](backend/src/modules/infos/info.model.ts) · [Trạng thái thiết bị](backend/src/server.ts) · [Pipeline](backend/src/modules/infos/info.chart.ts)
- **Xác thực.** React yêu cầu token để mở trang giám sát. Backend kiểm tra Bearer JWT ở `GET /api/users/auth` và `GET /api/infos/chart`. Các handler điều khiển Socket.IO và REST kiểm tra nội dung lệnh. [Điều hướng](frontend/src/App.tsx) · [Route người dùng](backend/src/modules/users/user.route.ts) · [Route số đo](backend/src/modules/infos/info.route.ts) · [Điều khiển](backend/src/server.ts)
- **Kiểm thử.** Frontend đạt 8/8 ca. Backend đạt 19/23 cả trước và sau khi thêm chú thích. Bốn ca thất bại đều nằm trong `info-chart.test.ts`, với kỳ vọng cũ về danh sách khoảng thời gian, mặc định `24h`, tham số `deviceId` và dữ liệu giả lập thiếu `lastSampleAt`. [Bộ test biểu đồ](backend/tests/info-chart.test.ts)
