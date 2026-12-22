package vn.htsports.tv.ui

import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.ProgressBar
import androidx.appcompat.app.AppCompatActivity
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import kotlinx.coroutines.launch
import vn.htsports.tv.HTSportsApp
import vn.htsports.tv.R
import vn.htsports.tv.data.EasportScraper
import vn.htsports.tv.model.MatchItem
import vn.htsports.tv.model.SourceGroup
import vn.htsports.tv.model.SportCategory

class MainActivity : AppCompatActivity() {

    private lateinit var scraper: EasportScraper
    private lateinit var sourceRowAdapter: SourceRowAdapter
    private lateinit var loadingSpinner: ProgressBar

    private var allGroups: List<SourceGroup> = emptyList()
    private var selectedSport: SportCategory = SportCategory.FOOTBALL

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        val app = application as HTSportsApp
        scraper = EasportScraper(this, app.sharedOkHttp)
        loadingSpinner = findViewById(R.id.loadingSpinner)

        // Thanh danh mục môn thể thao trên cùng như ảnh 9.jpg
        val categoryRecycler = findViewById<RecyclerView>(R.id.categoryRecycler)
        categoryRecycler.layoutManager = LinearLayoutManager(this, LinearLayoutManager.HORIZONTAL, false)
        categoryRecycler.adapter = CategoryAdapter(
            items = listOf(
                SportCategory.FOOTBALL,
                SportCategory.TENNIS,
                SportCategory.BASKETBALL,
                SportCategory.VOLLEYBALL,
                SportCategory.BILLIARDS,
                SportCategory.ALL
            ),
            selected = selectedSport,
            onSelect = { sport ->
                selectedSport = sport
                applyFilter()
            }
        )

        // Danh sách nguồn chia hàng ngang
        val sharedPool = RecyclerView.RecycledViewPool()
        sourceRowAdapter = SourceRowAdapter(sharedPool) { match ->
            openFullscreenPlayer(match)
        }
        val sourceRecycler = findViewById<RecyclerView>(R.id.sourceRecycler)
        sourceRecycler.layoutManager = LinearLayoutManager(this)
        sourceRecycler.adapter = sourceRowAdapter
        sourceRecycler.setHasFixedSize(true)

        loadMatches(forceRefresh = false)
    }

    private fun loadMatches(forceRefresh: Boolean) {
        loadingSpinner.visibility = View.VISIBLE
        lifecycleScope.launch {
            allGroups = scraper.loadSourceGroups(forceRefresh)
            applyFilter()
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
    }

    /**
     * Chọn trận thành công -> tự động phóng to toàn màn hình PlayerActivity
     */
    private fun openFullscreenPlayer(match: MatchItem) {
        val intent = Intent(this, PlayerActivity::class.java).apply {
            putExtra(PlayerActivity.EXTRA_MATCH, match)
            putExtra(PlayerActivity.EXTRA_PLAYLIST, ArrayList(allGroups.flatMap { it.matches }))
        }
        startActivity(intent)
    }
}
