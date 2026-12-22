package vn.htsports.tv.player

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.exoplayer.trackselection.AdaptiveTrackSelection
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import androidx.media3.exoplayer.upstream.DefaultAllocator
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy
import androidx.media3.extractor.DefaultExtractorsFactory
import okhttp3.OkHttpClient
import vn.htsports.tv.model.NetworkProfile
import vn.htsports.tv.model.StreamOption
import java.lang.ref.WeakReference
import kotlin.math.min

/**
 * Bộ máy phát ExoPlayer dùng chung (Singleton) tối ưu cho Android TV / TV Box RAM 2GB:
 * 1. Tái sử dụng 1 ExoPlayer duy nhất + truyền tải qua OkHttp (nền Cronet HTTP/3 QUIC)
 * 2. Giới hạn cứng targetBufferBytes & backBuffer = 0 để chặn tăng RAM gây giật/GC/OOM
 * 3. Dùng decoder phần cứng ưu tiên + fallback mềm, tắt tunneling (tránh lag chip TV Box giá rẻ)
 * 4. Dùng WeakReference cho statusListener để không rò rỉ Activity sau mỗi lần chuyển trận
 */
@OptIn(UnstableApi::class)
object PlayerEngine {

    private var exoPlayer: ExoPlayer? = null
    private var currentProfile: NetworkProfile = NetworkProfile.AUTO
    private val mainHandler = Handler(Looper.getMainLooper())
    private var retryAttempt = 0
    private var currentStreams: List<StreamOption> = emptyList()
    private var currentStreamIndex = 0
    private var okHttpRef: OkHttpClient? = null
    private var statusListenerRef: WeakReference<(String) -> Unit>? = null

    fun acquire(
        context: Context,
        httpClient: OkHttpClient,
        profile: NetworkProfile,
        onStatus: (String) -> Unit
    ): ExoPlayer {
        okHttpRef = httpClient
        statusListenerRef = WeakReference(onStatus)

        val existing = exoPlayer
        if (existing != null && currentProfile == profile) {
            return existing
        }

        existing?.release()
        currentProfile = profile

        val loadControl = buildLoadControl(profile)
        val trackSelector = DefaultTrackSelector(
            context.applicationContext,
            AdaptiveTrackSelection.Factory()
        ).apply {
            val builder = buildUponParameters()
                .setTunnelingEnabled(false)
                .setAllowVideoMixedMimeTypeAdaptiveness(true)
                .setAllowAudioMixedMimeTypeAdaptiveness(true)
                .setForceLowestBitrate(profile == NetworkProfile.WEAK)

            when (profile) {
                NetworkProfile.WEAK -> {
                    builder.setMaxVideoSize(1280, 720)
                    builder.setMaxVideoBitrate(2_500_000)
                }
                NetworkProfile.AUTO -> {
                    builder.setMaxVideoSize(1920, 1080)
                    builder.setMaxVideoBitrate(5_000_000)
                }
                NetworkProfile.HD -> {
                    builder.setMaxVideoSize(1920, 1080)
                }
            }
            setParameters(builder)
        }

        // Ưu tiên bộ giải mã phần cứng của TV Box, fallback phần mềm khi gặp codec lạ
        val renderersFactory = DefaultRenderersFactory(context.applicationContext)
            .setEnableDecoderFallback(true)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_OFF)

        val player = ExoPlayer.Builder(context.applicationContext, renderersFactory)
            .setTrackSelector(trackSelector)
            .setLoadControl(loadControl)
            .build()
            .apply {
                playWhenReady = true
                addListener(object : Player.Listener {
                    override fun onPlaybackStateChanged(state: Int) {
                        when (state) {
                            Player.STATE_BUFFERING -> notifyStatus("Đang đệm luồng…")
                            Player.STATE_READY -> {
                                retryAttempt = 0
                                notifyStatus("Đang phát")
                            }
                            Player.STATE_ENDED -> tryNextFallback()
                            Player.STATE_IDLE -> Unit
                        }
                    }

                    override fun onPlayerError(error: PlaybackException) {
                        scheduleRetryOrFallback()
                    }
                })
            }

        exoPlayer = player
        return player
    }

    private fun buildLoadControl(profile: NetworkProfile): DefaultLoadControl {
        // Allocator thu hồi segment ngay khi không dùng (trimOnReset = true) giảm áp lực RAM 2GB
        val allocator = DefaultAllocator(true, C.DEFAULT_BUFFER_SEGMENT_SIZE)
        return when (profile) {
            NetworkProfile.WEAK -> DefaultLoadControl.Builder()
                .setAllocator(allocator)
                .setBufferDurationsMs(
                    8_000,  // minBufferMs
                    24_000, // maxBufferMs
                    1_200,  // bufferForPlaybackMs
                    3_000   // bufferForPlaybackAfterRebufferMs
                )
                .setBackBuffer(0, false)
                .setTargetBufferBytes(10 * 1024 * 1024) // Giới hạn 10MB RAM
                .setPrioritizeTimeOverSizeThresholds(false)
                .build()

            NetworkProfile.AUTO -> DefaultLoadControl.Builder()
                .setAllocator(allocator)
                .setBufferDurationsMs(8_000, 22_000, 800, 2_200)
                .setBackBuffer(0, false)
                .setTargetBufferBytes(14 * 1024 * 1024) // Giới hạn 14MB RAM
                .setPrioritizeTimeOverSizeThresholds(false)
                .build()

            NetworkProfile.HD -> DefaultLoadControl.Builder()
                .setAllocator(allocator)
                .setBufferDurationsMs(10_000, 28_000, 1_200, 2_800)
                .setBackBuffer(0, false)
                .setTargetBufferBytes(20 * 1024 * 1024) // Giới hạn 20MB RAM
                .setPrioritizeTimeOverSizeThresholds(false)
                .build()
        }
    }

    /**
     * Đổi kênh mượt mà ngay trên cùng ExoPlayer instance (không recreate codec)
     */
    fun switchStream(streams: List<StreamOption>, streamIndex: Int = 0) {
        val player = exoPlayer ?: return
        val http = okHttpRef ?: return
        if (streams.isEmpty()) return

        mainHandler.removeCallbacksAndMessages(null)
        currentStreams = streams
        currentStreamIndex = streamIndex.coerceIn(0, streams.lastIndex)
        retryAttempt = 0

        val stream = currentStreams[currentStreamIndex]
        val headers = HashMap(stream.headers)
        val userAgent = headers.remove("User-Agent")
            ?: "Mozilla/5.0 (Linux; Android 11; TV) AppleWebKit/537.36"

        // OkHttp bên dưới đã gắn CronetInterceptor (HTTP/3, QUIC) từ NetworkClientFactory
        val dataSourceFactory = OkHttpDataSource.Factory(http)
            .setUserAgent(userAgent)
            .setDefaultRequestProperties(headers)

        val lowerUrl = stream.url.lowercase()
        val isHls = stream.format == "hls" || lowerUrl.contains(".m3u8")
        val isFlv = stream.format == "flv" || lowerUrl.contains(".flv")

        val mediaSource = when {
            isHls -> {
                val targetOffset = when (currentProfile) {
                    NetworkProfile.WEAK -> 3_500L
                    NetworkProfile.AUTO -> 2_800L
                    NetworkProfile.HD -> 2_200L
                }
                val liveConfig = MediaItem.LiveConfiguration.Builder()
                    .setTargetOffsetMs(targetOffset)
                    .setMinOffsetMs(1_500L)
                    .setMaxOffsetMs(12_000L)
                    .setMinPlaybackSpeed(0.96f)
                    .setMaxPlaybackSpeed(1.04f)
                    .build()
                val mediaItem = MediaItem.Builder()
                    .setUri(stream.url)
                    .setMimeType(MimeTypes.APPLICATION_M3U8)
                    .setLiveConfiguration(liveConfig)
                    .build()
                HlsMediaSource.Factory(dataSourceFactory)
                    .setAllowChunklessPreparation(true)
                    .setLoadErrorHandlingPolicy(DefaultLoadErrorHandlingPolicy(3))
                    .createMediaSource(mediaItem)
            }
            isFlv -> {
                // Ép MIME VIDEO_FLV + FlvExtractor để phát ổn định ngay cả khi CDN thiếu Content-Type
                val mediaItem = MediaItem.Builder()
                    .setUri(stream.url)
                    .setMimeType(MimeTypes.VIDEO_FLV)
                    .build()
                ProgressiveMediaSource.Factory(dataSourceFactory, DefaultExtractorsFactory())
                    .setLoadErrorHandlingPolicy(DefaultLoadErrorHandlingPolicy(3))
                    .createMediaSource(mediaItem)
            }
            else -> {
                DefaultMediaSourceFactory(dataSourceFactory)
                    .setLoadErrorHandlingPolicy(DefaultLoadErrorHandlingPolicy(3))
                    .createMediaSource(MediaItem.fromUri(stream.url))
            }
        }

        // Không gọi release() để tránh lag trên TV Box yếu
        player.stop()
        player.clearMediaItems()
        player.setMediaSource(mediaSource, true)
        player.prepare()
        player.playWhenReady = true
        notifyStatus("Chuyển kênh: ${stream.label}")
    }

    private fun scheduleRetryOrFallback() {
        if (retryAttempt < 2) {
            retryAttempt++
            val delayMs = min(1500L * retryAttempt, 4000L)
            notifyStatus("Mạng yếu, đang kết nối lại ($retryAttempt/2)…")
            mainHandler.postDelayed({
                switchStream(currentStreams, currentStreamIndex)
            }, delayMs)
        } else {
            tryNextFallback()
        }
    }

    private fun tryNextFallback() {
        if (currentStreamIndex + 1 < currentStreams.size) {
            notifyStatus("Tự động chuyển server dự phòng…")
            switchStream(currentStreams, currentStreamIndex + 1)
        } else {
            notifyStatus("Không thể kết nối luồng hiện tại")
        }
    }

    private fun notifyStatus(message: String) {
        statusListenerRef?.get()?.invoke(message)
    }

    fun clearStatusListener() {
        statusListenerRef = null
    }

    fun pause() {
        exoPlayer?.playWhenReady = false
    }

    fun trimForLowMemory(isCritical: Boolean) {
        mainHandler.removeCallbacksAndMessages(null)
        if (isCritical) {
            releaseAll()
        } else {
            exoPlayer?.stop()
            exoPlayer?.clearMediaItems()
        }
    }

    fun releaseAll() {
        mainHandler.removeCallbacksAndMessages(null)
        statusListenerRef = null
        exoPlayer?.release()
        exoPlayer = null
    }
}
