package vn.htsports.tv.ui

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.ImageView
import android.widget.TextView
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import coil.load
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

        holder.container.setOnClickListener {
            selected = item
            notifyDataSetChanged()
            onSelect(item)
        }

        holder.container.setOnFocusChangeListener { v, hasFocus ->
            v.animate()
                .scaleX(if (hasFocus) 1.05f else 1.0f)
                .scaleY(if (hasFocus) 1.05f else 1.0f)
                .setDuration(140)
                .start()
        }
    }
}

class SourceRowAdapter(
    private val sharedPool: RecyclerView.RecycledViewPool,
    private val onMatchClick: (MatchItem) -> Unit
) : RecyclerView.Adapter<SourceRowAdapter.VH>() {

    private var groups: List<SourceGroup> = emptyList()

    fun submitList(newGroups: List<SourceGroup>) {
        groups = newGroups
        notifyDataSetChanged()
    }

    class VH(view: View) : RecyclerView.ViewHolder(view) {
        val title: TextView = view.findViewById(R.id.sourceTitle)
        val rowRecycler: RecyclerView = view.findViewById(R.id.matchRowRecycler)
    }

    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): VH {
        val v = LayoutInflater.from(parent.context).inflate(R.layout.item_source_row, parent, false)
        return VH(v).apply {
            rowRecycler.layoutManager = LinearLayoutManager(
                parent.context,
                LinearLayoutManager.HORIZONTAL,
                false
            )
            // Dùng chung view pool giảm cấp phát bộ nhớ trên Android TV Box yếu
            rowRecycler.setRecycledViewPool(sharedPool)
            rowRecycler.setHasFixedSize(true)
            rowRecycler.itemAnimator = null
        }
    }

    override fun getItemCount(): Int = groups.size

    override fun onBindViewHolder(holder: VH, position: Int) {
        val group = groups[position]
        holder.title.text = group.name
        holder.rowRecycler.adapter = MatchCardAdapter(group.matches, onMatchClick)
    }
}

class MatchCardAdapter(
    private val matches: List<MatchItem>,
    private val onMatchClick: (MatchItem) -> Unit
) : RecyclerView.Adapter<MatchCardAdapter.VH>() {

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
        holder.timeText.text = match.displayTime
        holder.liveBadge.visibility = if (match.isLive) View.VISIBLE else View.GONE
        holder.title.text = match.title

        if (!match.logoUrl.isNullOrBlank()) {
            holder.logoA.load(match.logoUrl) {
                size(120, 120)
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
        holder.itemView.setOnFocusChangeListener { v, hasFocus ->
            v.animate()
                .scaleX(if (hasFocus) 1.045f else 1.0f)
                .scaleY(if (hasFocus) 1.045f else 1.0f)
                .setDuration(140)
                .start()
            holder.cardSurface.elevation = if (hasFocus) 14f else 2f
        }
    }
}
