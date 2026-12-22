plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "vn.htsports.tv"
    compileSdk = 35

    defaultConfig {
        applicationId = "vn.htsports.tv"
        minSdk = 21
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        // Tối ưu dung lượng APK cho TV Box cấu hình thấp
        resourceConfigurations += listOf("vi", "en")
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
        debug {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        viewBinding = true
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.recyclerview:recyclerview:1.3.2")
    implementation("androidx.constraintlayout:constraintlayout:2.2.0")
    implementation("androidx.leanback:leanback:1.0.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.9.0")

    // Media3 ExoPlayer + HLS + OkHttp DataSource (tối ưu mạng yếu & custom header)
    val media3Version = "1.5.1"
    implementation("androidx.media3:media3-exoplayer:$media3Version")
    implementation("androidx.media3:media3-exoplayer-hls:$media3Version")
    implementation("androidx.media3:media3-ui:$media3Version")
    implementation("androidx.media3:media3-datasource-okhttp:$media3Version")

    // OkHttp + Cronet làm engine truyền tải bên dưới (HTTP/3, QUIC, kết nối lại nhanh khi Wi-Fi yếu)
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.net.cronet:cronet-okhttp:0.1.2")
    implementation("com.google.android.gms:play-services-cronet:18.1.1")

    // Coil tải logo đội bóng (imgts.sportpulseapiz.com) nhẹ RAM cho TV Box 2GB
    implementation("io.coil-kt:coil:2.7.0")
}
