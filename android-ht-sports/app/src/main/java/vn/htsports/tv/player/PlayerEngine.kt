package vn.htsports.tv.player

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.exoplayer.trackselection.AdaptiveTrackSelection
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector
import okhttp3.OkHttpClient
import vn.htsports.tv.model.NetworkProfile
import vn.htsports.tv.model.StreamOption
import kotlin.math.min

/**
 * Bộ máy phát ExoPlayer dùng chung (Singleton):
 * 1. Tái sử dụng 1 ExoPlayer duy nhất -> đổi kênh / đổi trận tức thì không giật lag
 * 2. Tối ưu DefaultLoadControl cho mạng Wi-Fi yếu, chập chờn
 * 3. Tự động gắn header riêng (Referer / User-Agent / Origin) theo từng link .m3u8
 * 4. Tự động retry với exponential backoff và fallback sang server dự phòng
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
    private var statusListener: ((String) -> Unit)? = null

    fun acquire(
        context: Context,
        httpClient: OkHttpClient,
        profile: NetworkProfile,
        onStatus: (String) -> Unit
    ): ExoPlayer {
        okHttpRef = httpClient
        statusListener = onStatus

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
            val params = buildUponParameters()
                .setForceLowestBitrate(profile == NetworkProfile.WEAK)
                .setAllowVideoMixedMimeTypeAdaptiveness(true)
                .setAllowAudioMixedMimeTypeAdaptiveness(true)
            setParameters(params)
        }

        // Bật fallback bộ giải mã phần mềm cho TV Box chip cũ
        val renderersFactory = DefaultRenderersFactory(context.applicationContext)
            .setEnableDecoderFallback(true)
            .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_ON)

        val player = ExoPlayer.Builder(context.applicationContext, renderersFactory)
            .setTrackSelector(trackSelector)
            .setLoadControl(loadControl)
            .build()
            .apply {
                playWhenReady = true
                addListener(object : Player.Listener {
                    override fun onPlaybackStateChanged(state: Int) {
                        when (state) {
                            Player.STATE_BUFFERING -> onStatus("Đang đệm luồng…")
                            Player.STATE_READY -> {
                                retryAttempt = 0
                                onStatus("Đang phát")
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
        return when (profile) {
            NetworkProfile.WEAK -> DefaultLoadControl.Builder()
                // Buffer sâu hơn cho Wi-Fi chập chờn nhưng bắt đầu phát nhanh
                .setBufferDurationsMs(
                    15_000, // minBufferMs
                    60_000, // maxBufferMs
                    1_200,  // bufferForPlaybackMs (chuyển kênh nhanh)
                    3_500   // bufferForPlaybackAfterRebufferMs
                )
                .setPrioritizeTimeOverSizeThresholds(true)
                .build()

            NetworkProfile.AUTO -> DefaultLoadControl.Builder()
                .setBufferDurationsMs(10_000, 35_000, 800, 2_500)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build()

            NetworkProfile.HD -> DefaultLoadControl.Builder()
                .setBufferDurationsMs(12_000, 45_000, 1_500, 3_000)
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

        val dataSourceFactory = OkHttpDataSource.Factory(http)
            .setUserAgent(userAgent)
            .setDefaultRequestProperties(headers)

        val mediaItem = MediaItem.fromUri(stream.url)
        val mediaSource = if (stream.format == "hls" || stream.url.contains(".m3u8", true)) {
            HlsMediaSource.Factory(dataSourceFactory)
                .setAllowChunklessPreparation(true)
                .createMediaSource(mediaItem)
        } else {
            DefaultMediaSourceFactory(dataSourceFactory).createMediaSource(mediaItem)
        }

        // Không gọi release() để tránh lag trên TV Box yếu
        player.stop()
        player.setMediaSource(mediaSource, true)
        player.prepare()
        player.playWhenReady = true
        statusListener?.invoke("Chuyển kênh: ${stream.label}")
    }

    private fun scheduleRetryOrFallback() {
        if (retryAttempt < 2) {
            retryAttempt++
            val delayMs = min(1500L * retryAttempt, 4000L)
            statusListener?.invoke("Mạng yếu, đang kết nối lại ($retryAttempt/2)…")
            mainHandler.postDelayed({
                switchStream(currentStreams, currentStreamIndex)
            }, delayMs)
        } else {
            tryNextFallback()
        }
    }

    private fun tryNextFallback() {
        if (currentStreamIndex + 1 < currentStreams.size) {
            statusListener?.invoke("Tự động chuyển server dự phòng…")
            switchStream(currentStreams, currentStreamIndex + 1)
        } else {
            statusListener?.invoke("Không thể kết nối luồng hiện tại")
        }
    }

    fun pause() {
        exoPlayer?.playWhenReady = false
    }

    fun releaseAll() {
        mainHandler.removeCallbacksAndMessages(null)
        exoPlayer?.release()
        exoPlayer = null
    }
}
