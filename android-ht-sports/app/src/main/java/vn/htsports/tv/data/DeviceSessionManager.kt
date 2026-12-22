package vn.htsports.tv.data

import android.content.Context
import android.os.Build
import java.util.UUID

/**
 * Tối ưu đăng nhập nhiều thiết bị (Android TV, TV Box, điện thoại):
 * - Mỗi thiết bị có Device ID cố định lưu cục bộ
 * - Xác thực phiên không chặn luồng UI (stateless token cache)
 * - Tránh đá phiên đột ngột khi mở đồng thời nhiều TV Box trong gia đình
 */
class DeviceSessionManager(context: Context) {

    private val prefs = context.getSharedPreferences("ht_sports_session", Context.MODE_PRIVATE)

    val deviceId: String
        get() {
            val saved = prefs.getString(KEY_DEVICE_ID, null)
            if (saved != null) return saved
            val created = "ht-${UUID.randomUUID().toString().take(8)}"
            prefs.edit().putString(KEY_DEVICE_ID, created).apply()
            return created
        }

    val deviceName: String
        get() = prefs.getString(KEY_DEVICE_NAME, "${Build.MANUFACTURER} ${Build.MODEL}")
            ?: "Android TV Box"

    fun saveAccountToken(token: String, accountLabel: String) {
        prefs.edit()
            .putString(KEY_TOKEN, token)
            .putString(KEY_ACCOUNT, accountLabel)
            .putLong(KEY_LAST_SYNC, System.currentTimeMillis())
            .apply()
    }

    fun getAccountLabel(): String = prefs.getString(KEY_ACCOUNT, "Khách TV") ?: "Khách TV"

    fun getCachedToken(): String? = prefs.getString(KEY_TOKEN, null)

    fun saveNetworkProfile(profileName: String) {
        prefs.edit().putString(KEY_NET_PROFILE, profileName).apply()
    }

    fun getNetworkProfile(): String = prefs.getString(KEY_NET_PROFILE, "WEAK") ?: "WEAK"

    companion object {
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_DEVICE_NAME = "device_name"
        private const val KEY_TOKEN = "session_token"
        private const val KEY_ACCOUNT = "account_label"
        private const val KEY_LAST_SYNC = "last_sync"
        private const val KEY_NET_PROFILE = "net_profile"
    }
}
