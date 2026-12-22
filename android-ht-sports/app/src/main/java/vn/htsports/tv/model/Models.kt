package vn.htsports.tv.model

import java.io.Serializable

enum class SportCategory(val id: String, val label: String) {
    FOOTBALL("football", "Bóng đá"),
    TENNIS("tennis", "Tennis"),
    BASKETBALL("basketball", "Bóng rổ"),
    VOLLEYBALL("volleyball", "Bóng chuyền"),
    BILLIARDS("billiards", "Billiards"),
    ALL("all", "Tất cả")
}

enum class NetworkProfile(val label: String) {
    WEAK("Wi-Fi yếu"),
    AUTO("Tự động"),
    HD("Ưu tiên HD")
}

data class StreamOption(
    val label: String,
    val url: String,
    val format: String,
    val headers: Map<String, String>,
    val isHd: Boolean
) : Serializable

data class MatchItem(
    val id: String,
    val source: String,
    val sport: SportCategory,
    val isLive: Boolean,
    val displayTime: String,
    val title: String,
    val teamA: String,
    val teamB: String,
    val logoUrl: String?,
    val logoBUrl: String? = null,
    val scoreA: Int? = null,
    val scoreB: Int? = null,
    val commentator: String?,
    val streams: List<StreamOption>
) : Serializable

data class SourceGroup(
    val name: String,
    val matches: List<MatchItem>
)

data class DeviceSession(
    val deviceId: String,
    val deviceName: String,
    val platform: String,
    val lastSyncEpoch: Long
)
