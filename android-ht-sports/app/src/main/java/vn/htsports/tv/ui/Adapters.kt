package vn.htsports.tv.ui

import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import coil.load
import coil.size.Precision
import vn.htsports.tv.R
import vn.htsports.tv.model.MatchItem
import vn.htsports.tv.model.SourceGroup
import vn.htsports.tv.model.SportCategory

class CategoryAdapter(
    private val items: List<SportCategory>,
    private var selected: SportCategory,
    private val onSelect: (SportCategory) -> Unit
) : RecyclerView.Adapter<CategoryAdapter.VH>() {

    class VH(view: View) : RecyclerView.ViewHolder(view) {
        val container: View = view.findViewById(R.id.categoryContainer)
        val icon: TextView = view.findViewById(R.id.categoryIcon)
        val label: TextView = view.findViewById(R.id.categoryLabel)
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val v = LayoutInflater.from(parent.context).inflate(R.layout.item_category, parent, false)
        return VH(v)
    }

    override fun getItemCount(): Int = items.size

    override fun onBindViewHolder(holder: VH, position: Int) {
        val item = items[position]
        holder.label.text = item.label
        holder.icon.text = when (item) {
            SportCategory.FOOTBALL -> "⚽"
            SportCategory.TENNIS -> "🎾"
            SportCategory.BASKETBALL -> "🏀"
            SportCategory.VOLLEYBALL -> "🏐"
            SportCategory.BILLIARDS -> "🎱"
            SportCategory.ALL -> "📺"
        }

        val isSelected = item == selected
        holder.container.setBackgroundResource(
            if (isSelected) R.drawable.bg_category_active else R.drawable.bg_category_idle
        )

        val selectCategory: () -> Unit = {
            if (selected != item) {
                val prevIdx = items.indexOf(selected)
                selected = item
                if (prevIdx >= 0) notifyItemChanged(prevIdx)
                val pos = holder.bindingAdapterPosition
                if (pos != RecyclerView.NO_POSITION) notifyItemChanged(pos)
                onSelect(item)
            }
        }

        holder.container.setOnClickListener { selectCategory() }
        holder.container.setOnKeyListener { _, keyCode, event ->
            if (event.action == KeyEvent.ACTION_UP && isConfirmKey(keyCode)) {
                selectCategory()
                true
            } else {
                false
            }
        }

        holder.container.setOnFocusChangeListener { v, hasFocus ->
            v.animate().cancel()
            v.animate()
                .scaleX(if (hasFocus) 1.035f else 1.0f)
                .scaleY(if (hasFocus) 1.035f else 1.0f)
                .setDuration(90)
                .start()
        }
    }
}

private fun isConfirmKey(keyCode: Int): Boolean {
    return keyCode == KeyEvent.KEYCODE_DPAD_CENTER ||
        keyCode == KeyEvent.KEYCODE_ENTER ||
        keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER ||
        keyCode == KeyEvent.KEYCODE_BUTTON_A
}

class SourceRowAdapter(
    private val sharedPool: RecyclerView.RecycledViewPool,
    private val onMatchClick: (MatchItem) -> Unit
) : RecyclerView.Adapter<SourceRowAdapter.VH>() {

    private var groups: List<SourceGroup> = emptyList()

    fun submitList(newGroups: List<SourceGroup>) {
        val diff = DiffUtil.calculateDiff(object : DiffUtil.Callback() {
            override fun getOldListSize(): Int = groups.size
            override fun getNewListSize(): Int = newGroups.size

            override fun areItemsTheSame(oldItemPosition: Int, newItemPosition: Int): Boolean {
                return groups[oldItemPosition].name == newGroups[newItemPosition].name
            }

            override fun areContentsTheSame(oldItemPosition: Int, newItemPosition: Int): Boolean {
                return groups[oldItemPosition] == newGroups[newItemPosition]
            }
        })
        groups = newGroups
        diff.dispatchUpdatesTo(this)
    }

    class VH(view: View, onMatchClick: (MatchItem) -> Unit) : RecyclerView.ViewHolder(view) {
        val title: TextView = view.findViewById(R.id.sourceTitle)
        val rowRecycler: RecyclerView = view.findViewById(R.id.matchRowRecycler)
        // Tái sử dụng 1 adapter duy nhất cho mỗi hàng, tránh hủy/tạo lại view khi cuộn trên TV Box RAM 2GB
        val cardAdapter = MatchCardAdapter(onMatchClick)
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val v = LayoutInflater.from(parent.context).inflate(R.layout.item_source_row, parent, false)
        return VH(v, onMatchClick).apply {
            rowRecycler.layoutManager = LinearLayoutManager(
                parent.context,
                LinearLayoutManager.HORIZONTAL,
                false
            ).apply {
                initialPrefetchItemCount = 4
            }
            rowRecycler.setRecycledViewPool(sharedPool)
            rowRecycler.setHasFixedSize(true)
            rowRecycler.setItemViewCacheSize(2)
            rowRecycler.itemAnimator = null
            rowRecycler.adapter = cardAdapter
        }
    }

    override fun getItemCount(): Int = groups.size

    override fun onBindViewHolder(holder: VH, position: Int) {
        val group = groups[position]
        holder.title.text = group.name
        holder.cardAdapter.submitMatches(group.matches)
    }
}

class MatchCardAdapter(
    private val onMatchClick: (MatchItem) -> Unit
) : RecyclerView.Adapter<MatchCardAdapter.VH>() {

    private var matches: List<MatchItem> = emptyList()

    fun submitMatches(newMatches: List<MatchItem>) {
        if (matches === newMatches) return
        val diff = DiffUtil.calculateDiff(object : DiffUtil.Callback() {
            override fun getOldListSize(): Int = matches.size
            override fun getNewListSize(): Int = newMatches.size

            override fun areItemsTheSame(oldItemPosition: Int, newItemPosition: Int): Boolean {
                return matches[oldItemPosition].id == newMatches[newItemPosition].id
            }

            override fun areContentsTheSame(oldItemPosition: Int, newItemPosition: Int): Boolean {
                return matches[oldItemPosition] == newMatches[newItemPosition]
            }
        })
        matches = newMatches
        diff.dispatchUpdatesTo(this)
    }

    class VH(view: View) : RecyclerView.ViewHolder(view) {
        val cardSurface: View = view.findViewById(R.id.matchCardSurface)
        val timeText: TextView = view.findViewById(R.id.matchTime)
        val liveBadge: TextView = view.findViewById(R.id.liveBadge)
        val logoA: ImageView = view.findViewById(R.id.teamLogoA)
        val matchScore: TextView = view.findViewById(R.id.matchScore)
        val teamBLabel: TextView = view.findViewById(R.id.teamBFallback)
        val title: TextView = view.findViewById(R.id.matchTitle)
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val v = LayoutInflater.from(parent.context).inflate(R.layout.item_match_card, parent, false)
        return VH(v)
    }

    override fun getItemCount(): Int = matches.size

    override fun onBindViewHolder(holder: VH, position: Int) {
        val match = matches[position]
        val focused = holder.itemView.hasFocus()
        holder.cardSurface.isSelected = focused
        holder.itemView.animate().cancel()
        holder.itemView.scaleX = if (focused) 1.03f else 1.0f
        holder.itemView.scaleY = if (focused) 1.03f else 1.0f

        holder.timeText.text = match.displayTime
        holder.liveBadge.visibility = if (match.isLive) View.VISIBLE else View.GONE
        holder.title.text = match.title

        if (!match.logoUrl.isNullOrBlank()) {
            holder.logoA.load(match.logoUrl) {
                size(96, 96)
                precision(Precision.INEXACT)
                placeholder(R.drawable.ic_ht_sports_logo)
                error(R.drawable.ic_ht_sports_logo)
            }
        } else {
            holder.logoA.setImageResource(R.drawable.ic_ht_sports_logo)
        }

        val hasLiveScore = match.isLive && match.scoreA != null && match.scoreB != null
        holder.matchScore.text = if (hasLiveScore) "${match.scoreA}-${match.scoreB}" else "VS"
        holder.matchScore.setTextColor(
            if (hasLiveScore) 0xFFDC2626.toInt() else 0xFF64748B.toInt()
        )

        val initialsB = match.teamB
            .split(" ")
            .filter { it.isNotEmpty() }
            .take(2)
            .joinToString("") { it.first().uppercase() }
            .ifEmpty { "VS" }
        holder.teamBLabel.text = initialsB

        holder.itemView.setOnClickListener { onMatchClick(match) }
        holder.itemView.setOnKeyListener { _, keyCode, event ->
            if (event.action == KeyEvent.ACTION_UP && isConfirmKey(keyCode)) {
                onMatchClick(match)
                true
            } else {
                false
            }
        }
        // Không đổi elevation động (gây giật bóng trên GPU yếu); selector trên cardSurface đổi viền mượt mà
        holder.itemView.setOnFocusChangeListener { v, hasFocus ->
            holder.cardSurface.isSelected = hasFocus
            v.animate().cancel()
            v.animate()
                .scaleX(if (hasFocus) 1.03f else 1.0f)
                .scaleY(if (hasFocus) 1.03f else 1.0f)
                .setDuration(90)
                .start()
        }
    }
}
