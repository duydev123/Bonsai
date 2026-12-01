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

Backend đọc cấu hình `backend/.env`: `MONGO_URL`, `JWT_SECRET`, `MQTT_BROKER`, `DEVICE_ID`, `PORT`. Giữ các thông tin bí mật ở backend.

Nếu chạy backend ở địa chỉ khác, tạo `frontend/.env.local`, sau đó khởi động lại Vite:

```dotenv
VITE_BACKEND_URL=http://localhost:3000
# Tùy chọn; bỏ dòng này để dùng DEVICE_ID của backend:
VITE_DEVICE_ID=garden-01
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

### Nhiệt độ trong bản mô phỏng Wokwi

`frontend/wokwi.c` mặc định dùng **cả nhiệt độ và độ ẩm của DHT22 (GPIO25)**, đọc cùng một lần. Sao chép firmware mới vào sketch trên Wokwi, chạy lại mô phỏng rồi kéo thanh **Temperature** của DHT22; chờ tối đa một chu kỳ 5 giây. Chỉ khởi động lại frontend/backend sẽ không thay đổi firmware đang chạy trên Wokwi.

Serial Monitor in nguồn nhiệt độ và JSON `temperatureC`/`humidityPercent` mỗi lần gửi. Nếu dòng báo `not sent`, kiểm tra kết nối MQTT; nếu số trong Serial đã đổi mà web chưa đổi, đối chiếu Broker và `DEVICE_ID` của ESP32 với backend.

Để dùng NTC độc lập làm nguồn nhiệt độ, đặt `TEMPERATURE_FROM_DHT22 = false` và thay đổi nhiệt độ trên **NTC (GPIO34)**. Với cấu hình này, thanh Temperature của DHT22 không tác động tới nhiệt độ hiển thị. Hai cấu hình không tự chuyển đổi nguồn khi cảm biến lỗi.

DHT22 là cảm biến không khí. Bản mô phỏng một DHT22 không thay thế cấu hình hai cảm biến độc lập trong proposal; khi nghiệm thu mẫu thật phải dùng cảm biến đất và cảm biến nhiệt độ riêng đúng thiết kế.

Tài liệu: [Chart.js mixed charts](https://www.chartjs.org/docs/latest/charts/mixed.html), [Chart.js plugins](https://www.chartjs.org/docs/latest/developers/plugins.html).
