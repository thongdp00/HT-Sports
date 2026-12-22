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
                repeatMode = Player.REPEAT_MODE_OFF
                setWakeMode(C.WAKE_MODE_NETWORK)
                videoScalingMode = C.VIDEO_SCALING_MODE_SCALE_TO_FIT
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
                        // Phục hồi tại chỗ khi rơi ra ngoài cửa sổ phát trực tiếp (không stop/clear gây lặp GOP cũ)
                        if (error.errorCode == PlaybackException.ERROR_CODE_BEHIND_LIVE_WINDOW) {
                            seekToDefaultPosition()
                            prepare()
                            playWhenReady = true
                            notifyStatus("Đang đồng bộ lại trực tiếp…")
                            return
                        }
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
                    10_000, // minBufferMs
                    30_000, // maxBufferMs
                    1_500,  // bufferForPlaybackMs
                    3_000   // bufferForPlaybackAfterRebufferMs
                )
                // Giữ 3 giây back-buffer tránh lỗi decoder tua lặp trên TV Box/Mobile yếu
                .setBackBuffer(3_000, false)
                .setTargetBufferBytes(16 * 1024 * 1024)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build()

            NetworkProfile.AUTO -> DefaultLoadControl.Builder()
                .setAllocator(allocator)
                .setBufferDurationsMs(8_000, 26_000, 1_200, 2_500)
                .setBackBuffer(3_000, false)
                .setTargetBufferBytes(20 * 1024 * 1024)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build()

            NetworkProfile.HD -> DefaultLoadControl.Builder()
                .setAllocator(allocator)
                .setBufferDurationsMs(10_000, 30_000, 1_500, 2_800)
                .setBackBuffer(3_000, false)
                .setTargetBufferBytes(28 * 1024 * 1024)
                .setPrioritizeTimeOverSizeThresholds(true)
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
                    NetworkProfile.WEAK -> 6_000L
                    NetworkProfile.AUTO -> 5_000L
                    NetworkProfile.HD -> 4_000L
                }
                val liveConfig = MediaItem.LiveConfiguration.Builder()
                    .setTargetOffsetMs(targetOffset)
                    .setMinOffsetMs(2_500L)
                    .setMaxOffsetMs(15_000L)
                    .setMinPlaybackSpeed(0.98f)
                    .setMaxPlaybackSpeed(1.03f)
                    .build()
                val mediaItem = MediaItem.Builder()
                    .setUri(stream.url)
                    .setMimeType(MimeTypes.APPLICATION_M3U8)
                    .setLiveConfiguration(liveConfig)
                    .build()
                HlsMediaSource.Factory(dataSourceFactory)
                    .setAllowChunklessPreparation(true)
                    .setLoadErrorHandlingPolicy(DefaultLoadErrorHandlingPolicy(5))
                    .createMediaSource(mediaItem)
            }
            isFlv -> {
                // Ép MIME VIDEO_FLV + tắt constant-bitrate seeking để luồng FLV trực tiếp không bao giờ tua lặp
                val mediaItem = MediaItem.Builder()
                    .setUri(stream.url)
                    .setMimeType(MimeTypes.VIDEO_FLV)
                    .build()
                val extractorsFactory = DefaultExtractorsFactory()
                    .setConstantBitrateSeekingEnabled(false)
                ProgressiveMediaSource.Factory(dataSourceFactory, extractorsFactory)
                    .setContinueLoadingCheckIntervalBytes(64 * 1024)
                    .setLoadErrorHandlingPolicy(DefaultLoadErrorHandlingPolicy(5))
                    .createMediaSource(mediaItem)
            }
            else -> {
                DefaultMediaSourceFactory(dataSourceFactory)
                    .setLoadErrorHandlingPolicy(DefaultLoadErrorHandlingPolicy(4))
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
        if (retryAttempt < 1) {
            retryAttempt++
            val delayMs = min(1500L * retryAttempt, 3000L)
            notifyStatus("Đang kết nối lại luồng ($retryAttempt/1)…")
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
        mainHandler.removeCallbacksAndMessages(null)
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
