package vn.htsports.tv.ui

import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.ProgressBar
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import vn.htsports.tv.HTSportsApp
import vn.htsports.tv.R
import vn.htsports.tv.data.EasportScraper
import vn.htsports.tv.data.SessionPlaylistStore
import vn.htsports.tv.model.MatchItem
import vn.htsports.tv.model.SourceGroup
import vn.htsports.tv.model.SportCategory

class MainActivity : AppCompatActivity() {

    private companion object {
        const val AUTO_REFRESH_INTERVAL_MS = 30_000L
    }

    private lateinit var scraper: EasportScraper
    private lateinit var sourceRowAdapter: SourceRowAdapter
    private lateinit var sourceRecycler: RecyclerView
    private lateinit var loadingSpinner: ProgressBar

    private var allGroups: List<SourceGroup> = emptyList()
    private var selectedSport: SportCategory = SportCategory.FOOTBALL
    private var didSetInitialFocus = false
    private var isRefreshingMatches = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val app = application as HTSportsApp
        scraper = EasportScraper(this, app.sharedOkHttp)
        loadingSpinner = findViewById(R.id.loadingSpinner)

        // Thanh danh mục môn thể thao trên cùng như ảnh 9.jpg
        val categoryRecycler = findViewById<RecyclerView>(R.id.categoryRecycler)
        categoryRecycler.layoutManager = LinearLayoutManager(this, LinearLayoutManager.HORIZONTAL, false)
        categoryRecycler.itemAnimator = null
        categoryRecycler.setHasFixedSize(true)
        categoryRecycler.adapter = CategoryAdapter(
            items = listOf(
                SportCategory.FOOTBALL,
                SportCategory.TENNIS,
                SportCategory.BASKETBALL,
                SportCategory.VOLLEYBALL,
                SportCategory.BILLIARDS
            ),
            selected = selectedSport,
            onSelect = { sport ->
                selectedSport = sport
                applyFilter()
            }
        )

        // Danh sách nguồn chia hàng ngang, giới hạn RecycledViewPool & view cache cho TV Box RAM 2GB
        val sharedPool = RecyclerView.RecycledViewPool().apply {
            setMaxRecycledViews(0, 14)
        }
        sourceRowAdapter = SourceRowAdapter(sharedPool) { match ->
            openFullscreenPlayer(match)
        }
        sourceRecycler = findViewById(R.id.sourceRecycler)
        sourceRecycler.layoutManager = LinearLayoutManager(this).apply {
            initialPrefetchItemCount = 3
        }
        sourceRecycler.adapter = sourceRowAdapter
        sourceRecycler.setHasFixedSize(true)
        sourceRecycler.itemAnimator = null
        sourceRecycler.setItemViewCacheSize(2)

        // Hiển thị cache cục bộ ngay lập tức (nếu có) rồi luôn tự làm mới nguồn easport trong nền
        lifecycleScope.launch {
            val cached = scraper.loadCachedGroups()
            if (cached.isNotEmpty() && allGroups.isEmpty()) {
                allGroups = cached
                SessionPlaylistStore.update(allGroups.flatMap { it.matches })
                applyFilter()
            }
        }

        // Tự động làm mới nguồn https://livesport.io.vn/easport mỗi 30 giây khi màn hình đang mở
        // (tự tạm dừng khi đang xem PlayerActivity hoặc ẩn app để tiết kiệm RAM/CPU TV Box)
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.RESUMED) {
                while (isActive) {
                    loadMatches(forceRefresh = true, showSpinner = allGroups.isEmpty())
                    delay(AUTO_REFRESH_INTERVAL_MS)
                }
            }
        }
    }

    private suspend fun loadMatches(forceRefresh: Boolean, showSpinner: Boolean = false) {
        if (isRefreshingMatches) return
        isRefreshingMatches = true
        if (showSpinner) {
            loadingSpinner.visibility = View.VISIBLE
        }
        try {
            val freshGroups = scraper.loadSourceGroups(forceRefresh)
            if (freshGroups.isNotEmpty() || allGroups.isEmpty()) {
                allGroups = freshGroups
                SessionPlaylistStore.update(allGroups.flatMap { it.matches })
                applyFilter()
            }
        } finally {
            isRefreshingMatches = false
            loadingSpinner.visibility = View.GONE
        }
    }

    private fun applyFilter() {
        val filtered = if (selectedSport == SportCategory.ALL) {
            allGroups
        } else {
            allGroups.mapNotNull { group ->
                val hits = group.matches.filter { it.sport == selectedSport }
                if (hits.isEmpty()) null else SourceGroup(group.name, hits)
            }
        }
        sourceRowAdapter.submitList(filtered)
        if (!didSetInitialFocus && filtered.isNotEmpty()) {
            didSetInitialFocus = true
            focusFirstMatchCard()
        }
    }

    private fun focusFirstMatchCard() {
        sourceRecycler.post {
            val rowVH = sourceRecycler.findViewHolderForAdapterPosition(0) ?: return@post
            val innerRecycler = rowVH.itemView.findViewById<RecyclerView>(R.id.matchRowRecycler) ?: return@post
            innerRecycler.post {
                val cardVH = innerRecycler.findViewHolderForAdapterPosition(0)
                cardVH?.itemView?.requestFocus()
            }
        }
    }

    /**
     * Chọn trận thành công -> chỉ truyền matchId qua Intent (tránh lag/crash Binder > 1MB)
     */
    private fun openFullscreenPlayer(match: MatchItem) {
        val intent = Intent(this, PlayerActivity::class.java).apply {
            putExtra(PlayerActivity.EXTRA_MATCH_ID, match.id)
        }
        startActivity(intent)
    }
}
