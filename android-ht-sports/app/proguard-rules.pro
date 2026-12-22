# Cronet & cronet-transport-for-okhttp
-keep class org.chromium.net.** { *; }
-dontwarn org.chromium.net.**
-keep class com.google.net.cronet.** { *; }
-dontwarn com.google.net.cronet.**
-keep class com.google.android.gms.net.** { *; }

# OkHttp
-dontwarn okhttp3.**
-dontwarn okio.**
-keepnames class okhttp3.internal.publicsuffix.PublicSuffixDatabase

# Media3 ExoPlayer
-keep class androidx.media3.** { *; }
-dontwarn androidx.media3.**

# App models (Serializable fallback)
-keep class vn.htsports.tv.model.** { *; }
