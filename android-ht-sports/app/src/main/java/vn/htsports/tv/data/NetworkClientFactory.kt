package vn.htsports.tv.data

import android.content.Context
import com.google.android.gms.net.CronetProviderInstaller
import com.google.net.cronet.okhttptransport.CronetInterceptor
import okhttp3.ConnectionPool
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import org.chromium.net.CronetEngine
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference

/**
 * Tạo OkHttpClient dùng Cronet làm engine truyền tải bên dưới thông qua
 * cronet-transport-for-okhttp (com.google.net.cronet.okhttptransport.CronetInterceptor).
 *
 * - Khởi tạo CronetEngine trên luồng nền để không gây giật/ANR lúc mở app trên TV Box RAM 2GB.
 * - Tự động fallback an toàn về OkHttp HTTP/2 nếu thiết bị TV Box thiếu Google Play Services.
 * - Bật HTTP/2, QUIC (HTTP/3), Brotli và disk cache nhỏ gọn (10MB) giúp chuyển kênh mượt trên Wi-Fi yếu.
 */
object NetworkClientFactory {

    private val cronetInterceptorRef = AtomicReference<CronetInterceptor?>(null)
    private val cronetEngineRef = AtomicReference<CronetEngine?>(null)
    private val initExecutor = Executors.newSingleThreadExecutor { runnable ->
        Thread(runnable, "ht-cronet-init").apply { isDaemon = true }
    }

    @Volatile
    private var initialized = false

    private val liveNoCacheInterceptor = Interceptor { chain ->
        val original = chain.request()
        val urlLower = original.url.toString().lowercase()
        val isLiveMedia = urlLower.contains(".flv") || urlLower.contains(".m3u8") || urlLower.contains(".ts")
        if (isLiveMedia) {
            chain.proceed(
                original.newBuilder()
                    .header("Cache-Control", "no-cache, no-store")
                    .header("Pragma", "no-cache")
                    .build()
            )
        } else {
            chain.proceed(original)
        }
    }

    private val delegatingCronetInterceptor = Interceptor { chain ->
        val urlLower = chain.request().url.toString().lowercase()
        // Luồng FLV trực tiếp mở kết nối vô hạn: đi thẳng OkHttp để tránh kẹt/reset Cronet trên một số TV Box
        if (urlLower.contains(".flv")) {
            return@Interceptor chain.proceed(chain.request())
        }
        val cronetInterceptor = cronetInterceptorRef.get()
        if (cronetInterceptor != null) {
            cronetInterceptor.intercept(chain)
        } else {
            chain.proceed(chain.request())
        }
    }

    fun isCronetActive(): Boolean = cronetInterceptorRef.get() != null

    fun createSharedClient(context: Context): OkHttpClient {
        val appContext = context.applicationContext
        initCronetAsync(appContext)

        return OkHttpClient.Builder()
            .connectionPool(ConnectionPool(6, 90, TimeUnit.SECONDS))
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .writeTimeout(10, TimeUnit.SECONDS)
            // QUAN TRỌNG: Tắt callTimeout (0 = không giới hạn tổng thời gian),
            // vì callTimeout(20s) trước đó cắt ngang luồng FLV trực tiếp mỗi 20 giây gây đứng hình & lặp lại!
            .callTimeout(0, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .followRedirects(true)
            .followSslRedirects(true)
            .addInterceptor(liveNoCacheInterceptor)
            // CronetInterceptor đặt ở cuối để dùng Cronet làm transport engine cho API, ảnh và HLS
            .addInterceptor(delegatingCronetInterceptor)
            .build()
    }

    private fun initCronetAsync(appContext: Context) {
        if (initialized) return
        initialized = true

        initExecutor.execute {
            runCatching {
                val installTask = CronetProviderInstaller.installProvider(appContext)
                // Đợi tối đa 4 giây (trên luồng nền), không chặn main thread
                com.google.android.gms.tasks.Tasks.await(installTask, 4, TimeUnit.SECONDS)
            }

            runCatching {
                val cacheDir = File(appContext.cacheDir, "cronet_http_cache").apply {
                    if (!exists()) mkdirs()
                }

                val engine = CronetEngine.Builder(appContext)
                    .enableHttp2(true)
                    .enableQuic(true)
                    .enableBrotli(true)
                    .setStoragePath(cacheDir.absolutePath)
                    .enableHttpCache(CronetEngine.Builder.HTTP_CACHE_DISK_NO_HTTP, 10L * 1024 * 1024)
                    .addQuicHint("livesport.io.vn", 443, 443)
                    .addQuicHint("www.livinginterior.in", 443, 443)
                    .addQuicHint("imgts.sportpulseapiz.com", 443, 443)
                    .addQuicHint("global-cdn.cdnx.tech", 443, 443)
                    .build()

                cronetEngineRef.set(engine)
                cronetInterceptorRef.set(CronetInterceptor.newBuilder(engine).build())
            }
        }
    }

    fun release() {
        cronetInterceptorRef.set(null)
        cronetEngineRef.getAndSet(null)?.let { engine ->
            runCatching { engine.shutdown() }
        }
    }
}
