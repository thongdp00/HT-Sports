# HT Sports — Android TV (Kotlin + Media3 ExoPlayer)

Ứng dụng xem thể thao trực tiếp tối ưu cho **Android TV / Android TV Box cấu hình thấp**, tự động cào nguồn từ `https://livesport.io.vn/easport`, **loại bỏ hoàn toàn nguồn Vua Sân Cỏ TV**.

## Điểm tối ưu chính
1. **Tự động cào nguồn `easport`**: Dùng `OkHttp` với `User-Agent: okhttp/4.12.0` để nhận playlist `#EXTM3U`, phân tách theo nguồn (`Cola TV`, `Xôi Lạc Z TV`, `Sút Bóng TV`, `Khô Gà TV`, ...) và theo môn (`Bóng đá`, `Tennis`, `Bóng rổ`, `Bóng chuyền`, `Billiards`). Tự động đọc `#EXTVLCOPT:http-referrer` và `#EXTVLCOPT:http-user-agent` cho từng link `.m3u8`.
2. **Xóa nguồn Vua Sân Cỏ TV**: Lọc cứng trong `EasportScraper.kt` (không phân biệt hoa/thường và dấu tiếng Việt).
3. **Tối ưu TV Box cấu hình thấp**:
   - Dùng `RecyclerView` + shared `RecycledViewPool` + `setHasFixedSize(true)`.
   - Giới hạn cache ảnh `Coil` ở mức 15% RAM + RGB_565 (tiết kiệm 50% RAM ảnh logo từ `imgts.sportpulseapiz.com`).
   - Không dùng blur/overdraw nặng, hỗ trợ đầy đủ D-pad remote.
4. **Mượt mà khi Wi-Fi yếu, chập chờn**:
   - `DefaultLoadControl` cấu hình riêng cho chế độ `Mạng yếu` (buffer dài hơn, ngưỡng phát lại sớm để không bị đứng hình).
   - `AdaptiveTrackSelection` tự hạ bitrate khi băng thông sụt.
   - Cơ chế retry tự động với exponential backoff & tự chuyển sang server dự phòng khi link lỗi.
5. **Chuyển kênh tức thì không lag**:
   - `PlayerEngine` giữ duy nhất 1 instance `ExoPlayer` dùng chung, chỉ gọi `setMediaItem()` khi đổi kênh/đổi trận — không giải phóng hay khởi tạo lại bộ giải mã video phần cứng.
   - Tái sử dụng `OkHttpClient` connection pool cho các domain stream như `live3979.zundrixmediapipeline.com`.
6. **Đăng nhập nhiều thiết bị mượt mà**:
   - `DeviceSessionManager` lưu phiên nhẹ cục bộ, cache lịch thi đấu offline (Stale-While-Revalidate) và đồng bộ phiên thiết bị bất đồng bộ không khóa luồng giao diện.
7. **Tự động phóng to toàn màn hình**:
   - Chọn trận từ `MainActivity` mở ngay `PlayerActivity` ở chế độ immersive fullscreen (`SYSTEM_UI_FLAG_IMMERSIVE_STICKY` / `WindowInsetsControllerCompat`).

## Hướng dẫn build APK
1. Mở thư mục `HT-Sports-Android-Kotlin` bằng **Android Studio Ladybug** trở lên.
2. Đợi Gradle sync (SDK 35, JDK 17).
3. Logo `ic_ht_sports_logo.webp` đã được nhúng sẵn tại `app/src/main/res/drawable-nodpi/ic_ht_sports_logo.webp`.
4. Chọn **Build > Build Bundle(s) / APK(s) > Build APK(s)** để cài lên Android TV Box.
