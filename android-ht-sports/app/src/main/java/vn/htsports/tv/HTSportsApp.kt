package vn.htsports.tv

import android.app.Application
import android.content.ComponentCallbacks2
import android.graphics.Bitmap
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.disk.DiskCache
import coil.memory.MemoryCache
import okhttp3.OkHttpClient
import vn.htsports.tv.data.NetworkClientFactory
import vn.htsports.tv.player.PlayerEngine

class HTSportsApp : Application(), ImageLoaderFactory {

    val sharedOkHttp: OkHttpClient by lazy {
        NetworkClientFactory.createSharedClient(this)
    }

    private var imageLoaderRef: ImageLoader? = null

    override fun newImageLoader(): ImageLoader {
        // Cấu hình RAM chặt chẽ cho Android TV Box 2GB RAM
        val loader = ImageLoader.Builder(this)
            .okHttpClient(sharedOkHttp)
            .bitmapConfig(Bitmap.Config.RGB_565)
            .allowRgb565(true)
            .memoryCache {
                MemoryCache.Builder(this)
                    .maxSizePercent(0.10)
                    .build()
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(cacheDir.resolve("ht_logos_cache"))
                    .maxSizeBytes(24L * 1024 * 1024)
                    .build()
            }
            .crossfade(false)
            .respectCacheHeaders(false)
            .build()
        imageLoaderRef = loader
        return loader
    }

    override fun onTrimMemory(level: Int) {
        super.onTrimMemory(level)
        if (level >= ComponentCallbacks2.TRIM_MEMORY_RUNNING_MODERATE) {
            imageLoaderRef?.memoryCache?.clear()
            sharedOkHttp.connectionPool.evictAll()
        }
        if (level >= ComponentCallbacks2.TRIM_MEMORY_BACKGROUND) {
            PlayerEngine.trimForLowMemory(isCritical = level >= ComponentCallbacks2.TRIM_MEMORY_COMPLETE)
        }
    }

    override fun onLowMemory() {
        super.onLowMemory()
        imageLoaderRef?.memoryCache?.clear()
        sharedOkHttp.connectionPool.evictAll()
        PlayerEngine.trimForLowMemory(isCritical = true)
    }

    override fun onTerminate() {
        PlayerEngine.releaseAll()
        NetworkClientFactory.release()
        super.onTerminate()
    }
}
