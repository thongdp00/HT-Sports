package vn.htsports.tv.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.CacheControl
import okhttp3.OkHttpClient
import okhttp3.Request
import vn.htsports.tv.model.MatchItem
import vn.htsports.tv.model.SourceGroup
import vn.htsports.tv.model.SportCategory
import vn.htsports.tv.model.StreamOption
import java.io.File
import java.text.Normalizer

/**
 * Tự động cào playlist M3U từ https://livesport.io.vn/easport
 * - Loại bỏ tuyệt đối nguồn "Vua Sân Cỏ TV"
 * - Đọc custom headers (#EXTVLCOPT:http-referrer, http-user-agent, http-origin)
 * - Cache file cục bộ để khởi động mượt ngay cả khi Wi-Fi yếu/mất mạng tạm thời
 */
class EasportScraper(
    private val context: Context,
    private val httpClient: OkHttpClient
) {
    private val cacheFile = File(context.cacheDir, "easport_playlist.m3u")

    companion object {
        const val SOURCE_URL = "https://livesport.io.vn/easport"
        const val LIVING_INTERIOR_URL = "https://www.livinginterior.in/"
        private const val IPTV_UA = "okhttp/4.12.0"
        private const val BROWSER_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"

        private val BLOCKED_PATTERNS = listOf(
            "vua san co",
            "vuasanco",
            "vua-san-co",
            "ga vang 24h",
            "gavang24h",
            "ga-vang-24h"
        )

        private const val ANTLIVE_LOGO =
            "https://raw.githubusercontent.com/quanlehong539/TVPub/refs/heads/main/AntLive_logo.webp"
        private const val ANTLIVE_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Safari/537.36"

        private val ANTLIVE_CHANNELS = listOf(
            "18803049" to "MC Bé Soda",
            "08630179" to "MC Minh Anh",
            "81372019" to "MC Xuka",
            "13089167" to "BLV AK47",
            "33168120" to "BLV A Kim",
            "05694781" to "BLV Bon",
            "79717045" to "BLV Cháo Hành",
            "85217803" to "BLV Chí Phèo",
            "59907539" to "BLV Giàng A Hủ",
            "00654178" to "BLV Gullit",
            "02254511" to "BLV Hứa Văn Cường",
            "03228629" to "BLV Hầu Ka",
            "85342749" to "BLV Ji Chang Wook",
            "56477455" to "BLV Kem",
            "37324344" to "BLV Ken",
            "84440961" to "BLV Lucky",
            "37130641" to "BLV Lỏ",
            "19312362" to "BLV No Name",
            "31523779" to "BLV Sói Hoang",
            "57057843" to "BLV Spidey",
            "00580524" to "BLV Thạch Tú"
        )

        private val PREFERRED_ORDER = listOf(
            "Cola TV",
            "Xôi Lạc Z TV",
            "Sút Bóng TV",
            "Khô Gà TV",
            "Gà Vàng 33 TV",
            "Bia Ôm TV",
            "Giờ Vàng TV",
            "Phá Làng TV",
            "Chuối Chiên TV",
            "Sao Kê TV",
            "Live Football",
            "Antilive",
            "LivingInterior"
        )
    }

    suspend fun loadCachedGroups(): List<SourceGroup> = withContext(Dispatchers.IO) {
        if (!cacheFile.exists()) return@withContext emptyList()
        val cached = runCatching { cacheFile.readText(Charsets.UTF_8) }.getOrNull().orEmpty()
        if (cached.isBlank()) return@withContext emptyList()
        val baseGroups = parsePlaylist(cached).toMutableList()
        baseGroups.add(buildAntliveGroup())
        baseGroups
    }

    suspend fun loadSourceGroups(forceRefresh: Boolean = true): List<SourceGroup> =
        withContext(Dispatchers.IO) {
            val freshCacheAvailable =
                cacheFile.exists() && (System.currentTimeMillis() - cacheFile.lastModified()) < 30_000L

            val rawM3u = if (!forceRefresh && freshCacheAvailable) {
                cacheFile.readText(Charsets.UTF_8)
            } else {
                fetchRemote() ?: if (cacheFile.exists()) cacheFile.readText(Charsets.UTF_8) else ""
            }

            val baseGroups = parsePlaylist(rawM3u).toMutableList()
            baseGroups.add(buildAntliveGroup())
            val living = fetchLivingInteriorGroup()
            if (living != null) baseGroups.add(living)
            baseGroups
        }

    private fun buildAntliveGroup(): SourceGroup {
        val headers = mapOf("User-Agent" to ANTLIVE_UA)
        val items = ANTLIVE_CHANNELS.map { (id, name) ->
            MatchItem(
                id = "antilive_$id",
                source = "Antilive",
                sport = SportCategory.FOOTBALL,
                isLive = false,
                displayTime = "AntLive",
                title = name,
                teamA = name,
                teamB = "AntLive",
                logoUrl = ANTLIVE_LOGO,
                logoBUrl = ANTLIVE_LOGO,
                commentator = name,
                streams = listOf(
                    StreamOption(
                        label = "$name · FLV",
                        url = "https://live02.sssjiwjs.app/live/${id}_tsc.flv",
                        format = "flv",
                        headers = headers,
                        isHd = true
                    ),
                    StreamOption(
                        label = "$name · HLS (SV2)",
                        url = "https://live02.sssjiwjs.app/live/${id}_tsc.m3u8",
                        format = "hls",
                        headers = headers,
                        isHd = false
                    )
                )
            )
        }
        return SourceGroup("Antilive", items)
    }

    private fun fetchHtml(url: String, referer: String? = null): String? {
        return try {
            val builder = Request.Builder()
                .url(url)
                .header("User-Agent", BROWSER_UA)
                .header("Accept", "text/html,*/*")
            if (!referer.isNullOrBlank()) builder.header("Referer", referer)
            httpClient.newCall(builder.build()).execute().use { res ->
                if (res.isSuccessful) res.body?.string() else null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun fetchLivingInteriorGroup(): SourceGroup? {
        val html = fetchHtml(LIVING_INTERIOR_URL) ?: return null
        val marker = """\"initialMatchBoard\":"""
        val start = html.indexOf(marker).takeIf { it >= 0 } ?: return null
        val rawSliceEnd = minOf(html.length, start + marker.length + 900_000)
        val unescaped = html.substring(start + marker.length, rawSliceEnd)
            .replace("\\u0026", "&")
            .replace("\\\"", "\"")
            .replace("\\\\", "\\")
        var depth = 0
        var end = -1
        var inStr = false
        var esc = false
        for (i in unescaped.indices) {
            val ch = unescaped[i]
            if (esc) { esc = false; continue }
            if (ch == '\\') { esc = true; continue }
            if (ch == '"') { inStr = !inStr; continue }
            if (!inStr) {
                if (ch == '{') depth++
                else if (ch == '}') { depth--; if (depth == 0) { end = i + 1; break } }
            }
        }
        if (end <= 0) return null
        val board = runCatching { org.json.JSONObject(unescaped.substring(0, end)) }.getOrNull() ?: return null
        val items = mutableListOf<MatchItem>()
        listOf("live" to true, "upcoming" to false).forEach { (key, isLive) ->
            val arr = board.optJSONArray(key) ?: return@forEach
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val homeObj = obj.optJSONObject("home")
                val awayObj = obj.optJSONObject("away")
                val home = homeObj?.optString("name").orEmpty().trim()
                val away = awayObj?.optString("name").orEmpty().trim()
                val lives = obj.optJSONArray("lives") ?: continue
                val streams = mutableListOf<StreamOption>()
                for (j in 0 until lives.length()) {
                    val lv = lives.optJSONObject(j) ?: continue
                    val comm = lv.optString("commentator").ifBlank { null }
                    listOf(lv.optString("linkHls") to "hls", lv.optString("link") to "hls", lv.optString("linkFlv") to "flv")
                        .forEachIndexed { k, (u, fmt) ->
                            if (u.startsWith("http")) {
                                streams.add(
                                    StreamOption(
                                        label = "${comm ?: "Server"} · ${fmt.uppercase()}",
                                        url = u,
                                        format = fmt,
                                        headers = mapOf("Referer" to LIVING_INTERIOR_URL, "Origin" to "https://www.livinginterior.in"),
                                        isHd = k == 0
                                    )
                                )
                            }
                        }
                }
                if (streams.isEmpty()) continue
                val scoreA = if (isLive && obj.has("homeScores")) obj.optInt("homeScores") else null
                val scoreB = if (isLive && obj.has("awayScores")) obj.optInt("awayScores") else null
                val sortedLivingStreams = streams.distinctBy { it.url }.sortedWith(
                    compareByDescending<StreamOption> { it.format == "flv" }
                        .thenByDescending { it.format == "hls" }
                        .thenByDescending { it.isHd }
                )
                items.add(
                    MatchItem(
                        id = "living_${obj.optString("matchId")}",
                        source = "LivingInterior",
                        sport = SportCategory.FOOTBALL,
                        isLive = isLive,
                        displayTime = obj.optString("time", "--:--"),
                        title = if (away.isNotEmpty()) "$home vs $away" else home,
                        teamA = home,
                        teamB = away,
                        logoUrl = homeObj?.optString("logo")?.ifBlank { null },
                        logoBUrl = awayObj?.optString("logo")?.ifBlank { null },
                        scoreA = scoreA,
                        scoreB = scoreB,
                        commentator = sortedLivingStreams.firstOrNull()?.label,
                        streams = sortedLivingStreams
                    )
                )
            }
        }
        return if (items.isEmpty()) null else SourceGroup("LivingInterior", items)
    }

    private fun fetchRemote(): String? {
        return try {
            val request = Request.Builder()
                .url(SOURCE_URL)
                .cacheControl(CacheControl.FORCE_NETWORK)
                .header("Cache-Control", "no-cache")
                .header("Pragma", "no-cache")
                .header("User-Agent", IPTV_UA)
                .header("Accept", "*/*")
                .build()

            httpClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return null
                val body = response.body?.string().orEmpty()
                if (body.contains("#EXTM3U") || body.contains("#EXTINF")) {
                    cacheFile.writeText(body, Charsets.UTF_8)
                    body
                } else {
                    null
                }
            }
        } catch (_: Exception) {
            null
        }
    }

    fun parsePlaylist(rawM3u: String): List<SourceGroup> {
        val lines = rawM3u.lineSequence()
        var currentExtinf = ""
        val currentHeaders = linkedMapOf<String, String>()
        val matchMap = linkedMapOf<String, MatchItem>()

        for (rawLine in lines) {
            val line = rawLine.trim()
            if (line.isEmpty()) continue

            when {
                line.startsWith("#EXTINF") -> {
                    currentExtinf = line
                    currentHeaders.clear()
                }
                line.startsWith("#EXTVLCOPT:") -> {
                    val opt = line.removePrefix("#EXTVLCOPT:")
                    val eq = opt.indexOf('=')
                    if (eq > 0) {
                        val key = opt.substring(0, eq).trim().lowercase()
                        val value = opt.substring(eq + 1).trim()
                        if (value.isNotEmpty()) {
                            when (key) {
                                "http-referrer", "http-referer" -> currentHeaders["Referer"] = value
                                "http-user-agent" -> currentHeaders["User-Agent"] = value
                                "http-origin" -> currentHeaders["Origin"] = value
                                else -> currentHeaders[key] = value
                            }
                        }
                    }
                }
                line.startsWith("#") -> continue
                currentExtinf.isNotEmpty() -> {
                    val group = extractAttr(currentExtinf, "group-title")
                    val logo = extractAttr(currentExtinf, "tvg-logo").ifEmpty { null }
                    val rawTitle = currentExtinf.substringAfterLast(',', "").trim()

                    // Xóa hoàn toàn nguồn Vua Sân Cỏ TV và các mục thông tin hệ thống
                    val headerText = currentHeaders.values.joinToString(" ")
                    if (isBlockedSource(group, rawTitle, headerText) || isMetaGroup(group, line)) {
                        currentExtinf = ""
                        currentHeaders.clear()
                        continue
                    }

                    val (cleanUrl, inlineHeaders) = splitInlineHeaders(line)
                    val mergedHeaders = LinkedHashMap(currentHeaders).apply {
                        putAll(inlineHeaders)
                    }

                    val sport = detectSport(rawTitle, logo.orEmpty())
                    val isLive = rawTitle.contains("🟢") ||
                        rawTitle.contains("🔴") ||
                        rawTitle.contains("🟡") ||
                        rawTitle.contains("LIVE", ignoreCase = true)

                    val parsedTitle = parseTitle(rawTitle)
                    val tagUpper = parsedTitle.formatTag?.uppercase().orEmpty()
                    val format = when {
                        cleanUrl.contains(".m3u8", ignoreCase = true) || tagUpper.contains("HLS") -> "hls"
                        cleanUrl.contains(".flv", ignoreCase = true) || tagUpper.contains("FLV") -> "flv"
                        else -> "other"
                    }
                    val isHd = rawTitle.contains("HD", ignoreCase = true)
                    val label = listOfNotNull(
                        parsedTitle.commentator,
                        parsedTitle.formatTag ?: format.uppercase()
                    ).joinToString(" · ")

                    val dedupeKey = stripDiacritics(
                        "$group|${parsedTitle.timeText}|${parsedTitle.title}"
                    ).lowercase()

                    val option = StreamOption(
                        label = label.ifEmpty { "Server 1" },
                        url = cleanUrl,
                        format = format,
                        headers = mergedHeaders,
                        isHd = isHd
                    )

                    val existing = matchMap[dedupeKey]
                    if (existing != null) {
                        val updatedStreams = if (existing.streams.none { it.url == cleanUrl }) {
                            existing.streams + option
                        } else {
                            existing.streams
                        }
                        matchMap[dedupeKey] = existing.copy(
                            isLive = existing.isLive || isLive,
                            logoUrl = existing.logoUrl ?: logo,
                            streams = updatedStreams
                        )
                    } else {
                        val displayTime = if (parsedTitle.dateText.isNotEmpty() && !isLive) {
                            "${parsedTitle.timeText} ${parsedTitle.dateText}"
                        } else {
                            parsedTitle.timeText
                        }
                        matchMap[dedupeKey] = MatchItem(
                            id = "${matchMap.size}_${dedupeKey.hashCode()}",
                            source = group.ifEmpty { "Khác" },
                            sport = sport,
                            isLive = isLive,
                            displayTime = displayTime,
                            title = parsedTitle.title,
                            teamA = parsedTitle.teamA,
                            teamB = parsedTitle.teamB,
                            logoUrl = logo,
                            commentator = parsedTitle.commentator,
                            streams = listOf(option)
                        )
                    }

                    currentExtinf = ""
                    currentHeaders.clear()
                }
            }
        }

        // Ưu tiên link FLV (luồng liên tục ít bị lặp khung hình), sau đó đến HLS (_tsc.m3u8 ưu tiên hơn raw)
        val grouped = matchMap.values
            .map { match ->
                match.copy(
                    streams = match.streams.sortedWith(
                        compareByDescending<StreamOption> { it.format == "flv" }
                            .thenByDescending { it.format == "hls" }
                            .thenByDescending { it.url.contains("_tsc.m3u8", ignoreCase = true) }
                            .thenByDescending { it.isHd }
                    )
                )
            }
            .sortedByDescending { it.isLive }
            .groupBy { it.source }

        return grouped.entries
            .map { (name, items) -> SourceGroup(name, items) }
            .sortedWith(
                compareBy<SourceGroup> {
                    val idx = PREFERRED_ORDER.indexOf(it.name)
                    if (idx == -1) 999 else idx
                }.thenByDescending { it.matches.size }
            )
    }

    private fun isBlockedSource(group: String, title: String, headers: String): Boolean {
        val hay = stripDiacritics("$group $title $headers").lowercase()
        return BLOCKED_PATTERNS.any { hay.contains(it) }
    }

    private fun isMetaGroup(group: String, url: String): Boolean {
        val g = stripDiacritics(group).lowercase().trim()
        return g.isEmpty() ||
            g.startsWith("info") ||
            g.startsWith("updated ") ||
            url.endsWith("/spo.m3u8")
    }

    private fun extractAttr(line: String, attr: String): String {
        val regex = Regex("""$attr="([^"]*)"""", RegexOption.IGNORE_CASE)
        return regex.find(line)?.groupValues?.getOrNull(1)?.trim().orEmpty()
    }

    private fun splitInlineHeaders(rawUrl: String): Pair<String, Map<String, String>> {
        val pipe = rawUrl.indexOf('|')
        if (pipe <= 0) return rawUrl to emptyMap()
        val url = rawUrl.substring(0, pipe).trim()
        val map = linkedMapOf<String, String>()
        rawUrl.substring(pipe + 1).split('&').forEach { pair ->
            val eq = pair.indexOf('=')
            if (eq > 0) {
                map[pair.substring(0, eq).trim()] = pair.substring(eq + 1).trim()
            }
        }
        return url to map
    }

    private fun detectSport(title: String, logo: String): SportCategory {
        val lower = stripDiacritics(title).lowercase()
        val logoLower = logo.lowercase()
        return when {
            title.contains("🏀") || logoLower.contains("/basketball/") || lower.contains("bong ro") ->
                SportCategory.BASKETBALL
            title.contains("🎾") || logoLower.contains("/tennis/") || lower.contains("tennis") ->
                SportCategory.TENNIS
            title.contains("🏐") || logoLower.contains("/volleyball/") || lower.contains("bong chuyen") ->
                SportCategory.VOLLEYBALL
            title.contains("🎱") || logoLower.contains("/snooker/") || lower.contains("billiard") || lower.contains("snooker") ->
                SportCategory.BILLIARDS
            else -> SportCategory.FOOTBALL
        }
    }

    private data class ParsedTitle(
        val title: String,
        val teamA: String,
        val teamB: String,
        val timeText: String,
        val dateText: String,
        val commentator: String?,
        val formatTag: String?
    )

    private fun parseTitle(raw: String): ParsedTitle {
        var text = raw
            .replace(Regex("^[🟢🔴🟡🔵⚪⚫\\s]+"), "")
            .replace(Regex("[⚽🏀🏐🎾🎱🎯]+"), " ")
            .trim()

        var formatTag: String? = null
        val fmtMatch = Regex("\\[([^\\]]{2,12})\\]\\s*$").find(text)
        if (fmtMatch != null) {
            formatTag = fmtMatch.groupValues[1].uppercase()
            text = text.removeRange(fmtMatch.range).trim()
        }

        var timeText = "--:--"
        var dateText = ""
        val tdMatch = Regex("^(\\d{1,2}:\\d{2})\\s+(\\d{1,2}/\\d{1,2})\\s+(.*)$").find(text)
        if (tdMatch != null) {
            timeText = tdMatch.groupValues[1]
            dateText = tdMatch.groupValues[2]
            text = tdMatch.groupValues[3].trim()
        } else {
            val tMatch = Regex("^(\\d{1,2}:\\d{2})\\s+(.*)$").find(text)
            if (tMatch != null) {
                timeText = tMatch.groupValues[1]
                text = tMatch.groupValues[2].trim()
            }
        }

        var commentator: String? = null
        val commMatch = Regex("\\(([^)]{1,36})\\)\\s*$").find(text)
        if (commMatch != null) {
            commentator = commMatch.groupValues[1].trim()
            text = text.removeRange(commMatch.range).trim()
        }

        text = text.replace(Regex("\\s+"), " ").trim()
        val parts = text.split(Regex("\\s+(?:vs|VS)\\s+"))
        val teamA = parts.getOrNull(0)?.trim().orEmpty().ifEmpty { text }
        val teamB = parts.getOrNull(1)?.trim().orEmpty()
        val title = if (teamB.isNotEmpty()) "$teamA vs $teamB" else text
        return ParsedTitle(title, teamA, teamB, timeText, dateText, commentator, formatTag)
    }

    private fun stripDiacritics(input: String): String {
        val normalized = Normalizer.normalize(input, Normalizer.Form.NFD)
        return normalized
            .replace(Regex("[\\p{InCombiningDiacriticalMarks}]"), "")
            .replace('đ', 'd')
            .replace('Đ', 'D')
    }
}
