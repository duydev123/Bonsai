# Smart Garden — Giám sát cảm biến và biểu đồ Chart.js

Chạy backend và frontend trong hai terminal (đã kiểm tra với Node.js 24):

```powershell
# Terminal 1, từ thư mục gốc
cd backend
npm install
npm run dev
```

```powershell
# Terminal 2, từ thư mục gốc
cd frontend
npm install
npm run dev
```

Backend đọc `MONGO_URL`, `JWT_SECRET`, `MQTT_BROKER` và `PORT` từ `backend/.env`. Giữ các thông tin bí mật ở backend.

Nếu chạy backend ở địa chỉ khác, tạo `frontend/.env.local`, sau đó khởi động lại Vite:

```dotenv
VITE_BACKEND_URL=http://localhost:3000
```

Cấu hình cũ `VITE_API_URL=http://localhost:3000/api/users` vẫn được hỗ trợ.

## Số đo hiện tại và thời gian cập nhật

- Nhiệt độ hiển thị đúng một chữ số sau dấu phẩy, ví dụ **27,5 °C**. Độ ẩm 0% được hiển thị bằng thanh 0%.
- Mỗi thẻ hiển thị **ngày giờ của mẫu đo thực**, không dùng giờ hiện tại để làm thời điểm cập nhật giả. Hiển thị theo **giờ Việt Nam (UTC+7)**, kể cả khi trình duyệt dùng múi giờ khác.
- Backend dùng một timestamp lúc nhận MQTT cho cả telemetry Socket.IO và `createdAt` trong MongoDB.
- ESP32 hiện gửi mỗi **5 giây**. Thẻ cập nhật ngay qua Socket.IO; quá **15 giây** không có mẫu mới sẽ báo dữ liệu cũ. Trạng thái thiết bị ngoại tuyến được hiển thị riêng.
- Listener được gắn trước khi Socket.IO kết nối. Khi kết nối lại, frontend gửi `request_state` để lấy snapshot có `serverNow`, đồng bộ giờ và số đo mới nhất.
- HTTP `GET /api/device/status` chạy bù mỗi **15 giây**, đồng thời khi quay lại tab/cửa sổ hoặc có mạng trở lại. Snapshot cũ đến muộn không ghi đè số đo mới hơn.
- Sau khi backend khởi động lại hoặc MongoDB kết nối lại, backend nạp số đo đã lưu mới nhất với timestamp gốc. Dữ liệu cũ vẫn được đánh dấu đúng tuổi.

## Biểu đồ CN05

Dùng **Chart.js trực tiếp**: nhiệt độ dạng **đường**, độ ẩm dạng **cột**, có giá trị trên từng điểm và đầu cột. Rê chuột/chạm để xem thông tin; bấm chú giải để ẩn/hiện từng chuỗi.

| Khoảng chọn | Nhóm mẫu trung bình |
| --- | --- |
| 1 giờ | 5 phút |
| 24 giờ | 1 giờ |
| 7 ngày | 6 giờ |

Số trên biểu đồ là **trung bình các mẫu đã lưu trong nhóm**, còn thẻ bên trái là **mẫu mới nhất**. Biểu đồ có thể cuộn ngang để đọc đủ nhãn.

Luồng dữ liệu: frontend → `GET /api/infos/chart?range=1h|24h|7d&deviceId=...` kèm Bearer token → backend lọc MongoDB theo thiết bị/thời gian → Chart.js. Tải lại trang vẫn lấy lịch sử đã lưu.

Sau mỗi lần ghi MongoDB thành công, backend phát `history_updated`; frontend tải lại sau khoảng 250 ms. Nếu không nhận được sự kiện, vẫn tải bù mỗi **15 giây**. Khi API chậm, các yêu cầu được gộp; đổi khoảng sẽ hủy yêu cầu cũ. Không vẽ mẫu chưa lưu lên lịch sử.

Nếu chưa có bản ghi, hiển thị trạng thái trống. Tải lại lỗi thì giữ biểu đồ cũ và báo chưa cập nhật. Các API cũ `/api/infos/history` và điều khiển bơm vẫn được giữ.

## Cảnh báo email CN06

Để gửi qua Gmail SMTP, bật xác minh hai bước trên tài khoản Google rồi tạo **Mật khẩu ứng dụng** tên `Bonsai CN06`. [Bật xác minh hai bước](https://myaccount.google.com/signinoptions/two-step-verification) · [Tạo mật khẩu ứng dụng](https://myaccount.google.com/apppasswords)

```dotenv
GMAIL_USER=
GMAIL_APP_PASSWORD=
```

Điền địa chỉ Gmail và mật khẩu ứng dụng vào `backend/.env`, rồi khởi động lại backend. Nhật ký sẽ ghi `[EMAIL] Đã bật cảnh báo qua Gmail SMTP`. Nếu Google ẩn mục **Mật khẩu ứng dụng**, xem các yêu cầu của loại tài khoản trong [trợ giúp Google](https://support.google.com/accounts/answer/185833).

Khi cả hai biến Gmail để trống, backend dùng Brevo nếu `BREVO_API_KEY` và `BREVO_SENDER_EMAIL` đã được thiết lập. [Hướng dẫn Brevo](https://developers.brevo.com/docs/send-a-transactional-email)

- Backend gửi thư riêng đến từng email đã đăng ký trong MongoDB, kể cả khi người dùng đã đóng website.
- **Đất khô** khi độ ẩm đất dưới 35% liên tục ít nhất 5 phút. Khoảng ngắt giữa hai mẫu hợp lệ vượt 15 giây sẽ bắt đầu lại phép tính thời gian.
- **Mất tín hiệu** khi backend không nhận được mẫu hợp lệ hay tín hiệu MQTT `online` mới trong hơn 60 giây. Thư ghi mã thiết bị, thời điểm phát hiện, nhiệt độ và độ ẩm đất gần nhất nếu có, theo giờ Việt Nam.
- Với từng người nhận, thiết bị và loại cảnh báo, MongoDB lưu khoảng giãn cách 30 phút. Backend thử lại sau ít nhất 1 phút khi điều kiện cảnh báo còn hiệu lực và dịch vụ báo lỗi tạm thời. Lỗi tạm thời gồm SMTP `4xx` của Gmail và HTTP `429` hoặc `5xx` của Brevo.

Để nghiệm thu, đăng ký bằng email thử nghiệm và chạy `chip.c++`. Giữ độ ẩm đất dưới 35% trong 5 phút để thử cảnh báo đất khô, hoặc ngắt ESP32 hơn 60 giây để thử cảnh báo mất tín hiệu. Đối chiếu log `[EMAIL]` với thư trong hộp thư người nhận.

## Kiểm tra

```powershell
# Tại backend
npm run build
npm test

# Tại frontend
npm run build
npm run lint
npm test
```

Khi trình diễn, thử thay đổi cảm biến, tải lại trang, ngắt/kết nối lại mạng và kiểm tra số đo cùng timestamp trong MongoDB.

### Cảm biến trong bản mô phỏng

`chip.c++` đọc nhiệt độ từ DHT22 trên GPIO21 và độ ẩm đất từ đầu vào analog GPIO34. Để chạy trên Wokwi, đặt `WIFI_SSID` thành `Wokwi-GUEST`. Bản cấu hình Cirkit dùng `CirkitWifi`.

Firmware gửi CSV `nhiệt_độ,độ_ẩm_đất` mỗi 5 giây lên `garden/garden-01/telemetry` khi có mẫu hợp lệ và đã kết nối MQTT. Với nguồn JSON cũ, backend ưu tiên `soilMoisturePercent` nếu có. Đối chiếu broker trong firmware với `MQTT_BROKER` ở backend nếu số đo đổi trên Serial Monitor mà website chưa cập nhật.

Tài liệu: [Chart.js mixed charts](https://www.chartjs.org/docs/latest/charts/mixed.html), [Chart.js plugins](https://www.chartjs.org/docs/latest/developers/plugins.html).
