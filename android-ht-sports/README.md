# HT Sports — Android TV (Kotlin + Media3 ExoPlayer)

Ứng dụng xem thể thao trực tiếp tối ưu cho **Android TV / Android TV Box cấu hình thấp**, tự động cào nguồn từ `https://livesport.io.vn/easport`, **loại bỏ hoàn toàn nguồn Vua Sân Cỏ TV**.

## Điểm tối ưu chính
1. **Cronet làm engine truyền tải bên dưới OkHttp (`cronet-transport-for-okhttp`)**:
   - `NetworkClientFactory` gắn `CronetInterceptor` (từ `com.google.net.cronet:cronet-okhttp:0.1.2` + `play-services-cronet:18.1.1`) trực tiếp vào `OkHttpClient`, bật **HTTP/2, QUIC (HTTP/3), Brotli** và cache đĩa 10MB.
   - Khởi tạo bất đồng bộ trên luồng nền (không khóa giao diện lúc mở app) và tự động fallback an toàn về OkHttp thường nếu TV Box thiếu Google Play Services.
2. **Tự động cào nguồn `easport` & `LivingInterior` (xóa Vua Sân Cỏ TV)**:
   - Dùng `OkHttp/Cronet` với `User-Agent: okhttp/4.12.0` để nhận playlist `#EXTM3U`, phân tách theo nguồn & môn, tự đọc `#EXTVLCOPT:http-referrer` / `http-user-agent`, và hiển thị tỷ số trực tiếp khi có.
3. **Sửa giật lag trên Android TV / TV Box RAM 2GB**:
   - `SessionPlaylistStore` giữ danh sách trận trong RAM, chỉ truyền `matchId` qua `Intent` (tránh lag/crash Binder IPC > 1MB).
   - `SourceRowAdapter` tái sử dụng adapter mỗi hàng + `DiffUtil` + tắt `itemAnimator` + giới hạn `RecycledViewPool` & `itemViewCacheSize`.
   - Thay bóng đổ `elevation` động khi di chuyển D-pad bằng viền drawable selector nhẹ GPU, rút gọn animation focus (`90ms`, hủy animation cũ).
   - `Coil` dùng `RGB_565`, kích thước `96x96`, `memoryCache` 10% RAM, `diskCache` 24MB và giải phóng bộ nhớ trong `onTrimMemory()` / `onLowMemory()`.
4. **Mượt mà khi Wi-Fi yếu & chuyển kênh tức thì**:
   - `PlayerEngine` giữ duy nhất 1 instance `ExoPlayer` dùng chung, dùng `SurfaceView`, ưu tiên giải mã phần cứng + tắt tunneling, giới hạn cứng `targetBufferBytes` (10MB / 14MB / 20MB) và `backBuffer = 0` để tránh tràn RAM.
   - Dùng `WeakReference` và `clearStatusListener()` trong `onDestroy()` để không rò rỉ `PlayerActivity`.
   - Cơ chế retry tự động với exponential backoff & tự chuyển sang server dự phòng khi link lỗi.
5. **Tự động phóng to toàn màn hình & Back 1 lần**:
   - Chọn trận từ `MainActivity` mở ngay `PlayerActivity` immersive fullscreen; bấm `Back` hoặc `Escape` 1 lần để quay lại chọn trận khác.

## Hướng dẫn build APK
1. Mở thư mục `HT-Sports-Android-Kotlin` bằng **Android Studio Ladybug** trở lên.
2. Đợi Gradle sync (SDK 35, JDK 17).
3. Logo `ic_ht_sports_logo.webp` đã được nhúng sẵn tại `app/src/main/res/drawable-nodpi/ic_ht_sports_logo.webp`.
4. Chọn **Build > Build Bundle(s) / APK(s) > Build APK(s)** để cài lên Android TV Box.
