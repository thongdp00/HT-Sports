package vn.htsports.tv.ui

import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.ui.PlayerView
import vn.htsports.tv.HTSportsApp
import vn.htsports.tv.R
import vn.htsports.tv.data.DeviceSessionManager
import vn.htsports.tv.data.SessionPlaylistStore
import vn.htsports.tv.model.MatchItem
import vn.htsports.tv.model.NetworkProfile
import vn.htsports.tv.player.PlayerEngine

/**
 * Màn hình phát video tự động phóng to toàn màn hình (Immersive Fullscreen)
 * - Bấm DPAD_UP/DOWN hoặc nút Kênh trước / sau để chuyển kênh không bị lag
 * - Bấm nút Server để đổi nhanh nguồn .m3u8 dự phòng
 */
class PlayerActivity : AppCompatActivity() {

    companion object {
        const val EXTRA_MATCH_ID = "extra_match_id"
        const val EXTRA_MATCH = "extra_match"
    }

    private lateinit var playerView: PlayerView
    private lateinit var overlayBar: View
    private lateinit var titleText: TextView
    private lateinit var statusText: TextView
    private lateinit var sessionManager: DeviceSessionManager

    private var playlist: List<MatchItem> = emptyList()
    private var currentMatchIndex = 0
    private var currentStreamIndex = 0
    private val hideHandler = Handler(Looper.getMainLooper())

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        setContentView(R.layout.activity_player)
        enterImmersiveFullscreen()

        sessionManager = DeviceSessionManager(this)
        playerView = findViewById(R.id.playerView)
        overlayBar = findViewById(R.id.playerOverlay)
        titleText = findViewById(R.id.playerMatchTitle)
        statusText = findViewById(R.id.playerStatus)

        val matchId = intent.getStringExtra(EXTRA_MATCH_ID)
        @Suppress("DEPRECATION")
        val fallbackMatch = if (matchId == null) {
            intent.getSerializableExtra(EXTRA_MATCH) as? MatchItem
        } else null

        val cachedList = SessionPlaylistStore.getAll()
        val initialMatch = SessionPlaylistStore.findById(matchId) ?: fallbackMatch

        playlist = cachedList.takeIf { it.isNotEmpty() }
            ?: listOfNotNull(initialMatch)
        currentMatchIndex = playlist.indexOfFirst { it.id == initialMatch?.id }.coerceAtLeast(0)

        findViewById<Button>(R.id.btnPrevChannel).setOnClickListener { switchMatch(-1) }
        findViewById<Button>(R.id.btnNextChannel).setOnClickListener { switchMatch(1) }
        findViewById<Button>(R.id.btnSwitchServer).setOnClickListener { switchServer() }
        findViewById<Button>(R.id.btnBack).setOnClickListener { finish() }

        val profile = runCatching {
            NetworkProfile.valueOf(sessionManager.getNetworkProfile())
        }.getOrDefault(NetworkProfile.WEAK)

        val app = application as HTSportsApp
        val player = PlayerEngine.acquire(this, app.sharedOkHttp, profile) { msg ->
            runOnUiThread { statusText.text = msg }
        }
        playerView.player = player

        playCurrentMatch()
        showOverlayTemporarily()
    }

    private fun enterImmersiveFullscreen() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    private fun playCurrentMatch() {
        val match = playlist.getOrNull(currentMatchIndex) ?: return
        currentStreamIndex = 0
        val scoreSuffix = if (match.isLive && match.scoreA != null && match.scoreB != null) {
            " (${match.scoreA}-${match.scoreB})"
        } else {
            ""
        }
        titleText.text = "${match.source} · ${match.title}$scoreSuffix"
        PlayerEngine.switchStream(match.streams, 0)
        showOverlayTemporarily()
    }

    private fun switchMatch(delta: Int) {
        if (playlist.isEmpty()) return
        currentMatchIndex = (currentMatchIndex + delta + playlist.size) % playlist.size
        playCurrentMatch()
    }

    private fun switchServer() {
        val match = playlist.getOrNull(currentMatchIndex) ?: return
        if (match.streams.size <= 1) return
        currentStreamIndex = (currentStreamIndex + 1) % match.streams.size
        PlayerEngine.switchStream(match.streams, currentStreamIndex)
        showOverlayTemporarily()
    }

    private fun showOverlayTemporarily() {
        overlayBar.visibility = View.VISIBLE
        hideHandler.removeCallbacksAndMessages(null)
        hideHandler.postDelayed({ overlayBar.visibility = View.GONE }, 4500)
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        return when (keyCode) {
            KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE -> {
                // Bấm Back 1 lần quay thẳng lại màn hình chọn trận
                finish()
                true
            }
            KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_CHANNEL_UP -> {
                switchMatch(-1); true
            }
            KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_CHANNEL_DOWN -> {
                switchMatch(1); true
            }
            KeyEvent.KEYCODE_DPAD_CENTER,
            KeyEvent.KEYCODE_ENTER,
            KeyEvent.KEYCODE_NUMPAD_ENTER,
            KeyEvent.KEYCODE_BUTTON_A -> {
                if (overlayBar.visibility != View.VISIBLE) {
                    showOverlayTemporarily()
                    findViewById<Button>(R.id.btnNextChannel).requestFocus()
                    true
                } else {
                    super.onKeyDown(keyCode, event)
                }
            }
            else -> super.onKeyDown(keyCode, event)
        }
    }

    override fun onPause() {
        super.onPause()
        PlayerEngine.pause()
    }

    override fun onDestroy() {
        hideHandler.removeCallbacksAndMessages(null)
        PlayerEngine.clearStatusListener()
        playerView.player = null
        super.onDestroy()
    }
}
