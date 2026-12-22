package vn.htsports.tv.data

import vn.htsports.tv.model.MatchItem

/**
 * Lưu danh sách trận đấu trong RAM để mở PlayerActivity chỉ truyền matchId.
 * Tránh serialize hàng trăm MatchItem qua Binder IPC (giới hạn 1MB) gây khựng/lag
 * hoặc lỗi TransactionTooLargeException trên Android TV Box RAM 2GB.
 */
object SessionPlaylistStore {

    @Volatile
    private var currentPlaylist: List<MatchItem> = emptyList()

    fun update(matches: List<MatchItem>) {
        currentPlaylist = matches
    }

    fun getAll(): List<MatchItem> = currentPlaylist

    fun findById(matchId: String?): MatchItem? {
        if (matchId.isNullOrBlank()) return null
        return currentPlaylist.firstOrNull { it.id == matchId }
    }
}
