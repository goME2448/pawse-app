import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
    id("com.google.dagger.hilt.android")
    id("com.google.devtools.ksp")
    id("com.google.gms.google-services")
}

// Read Maps API key from local.properties (gitignored)
val localProperties = Properties().apply {
    val file = rootProject.file("local.properties")
    if (file.exists()) load(file.inputStream())
}
val mapsApiKey: String = localProperties.getProperty("MAPS_API_KEY", "")

android {
    namespace = "com.pawseapp.student"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.lockinapp.student"
        minSdk = 30
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

        ksp {
            arg("room.schemaLocation", "$projectDir/schemas")
        }

        manifestPlaceholders["MAPS_API_KEY"] = mapsApiKey
    }

    buildTypes {
        debug {
            buildConfigField("String", "API_BASE_URL", "\"https://api.pawseapp.com\"")
            manifestPlaceholders["API_BASE_URL"] = "https://api.pawseapp.com"
        }
        release {
            isMinifyEnabled = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            buildConfigField("String", "API_BASE_URL", "\"https://api.pawseapp.com\"")
            manifestPlaceholders["API_BASE_URL"] = "https://api.pawseapp.com"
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
        compose = true
        buildConfig = true
    }

    testOptions {
        unitTests {
            // Deliberately NOT setting isReturnDefaultValues: these tests drive plain
            // Kotlin/OkHttp code and fake the one framework type they touch, so nothing
            // should reach an android.jar stub. Leaving the default in place means a
            // future test that does reach one fails loudly with "not mocked" instead of
            // silently receiving a zero value.

            all {
                // A `-D` on the Gradle command line reaches the Gradle daemon, not the
                // test JVM, so it has to be forwarded explicitly. This is how
                // tools/rotation-auth-tests/run.sh hands TokenRotationLiveBackendTest
                // the address of the live backend it seeded; with no harness running
                // the properties are absent and that suite skips itself.
                it.systemProperty("pawse.liveBackend.baseUrl", System.getProperty("pawse.liveBackend.baseUrl") ?: "")
                it.systemProperty("pawse.liveBackend.refreshTokens", System.getProperty("pawse.liveBackend.refreshTokens") ?: "")
            }
        }
    }
}

dependencies {
    // Compose BOM
    val composeBom = platform("androidx.compose:compose-bom:2025.01.01")
    implementation(composeBom)

    // Compose
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.ui:ui-tooling-preview")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation("androidx.lifecycle:lifecycle-viewmodel-compose:2.8.7")
    implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")

    // Navigation
    implementation("androidx.navigation:navigation-compose:2.8.5")
    implementation("androidx.hilt:hilt-navigation-compose:1.2.0")

    // Core
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")

    // Hilt
    implementation("com.google.dagger:hilt-android:2.54")
    ksp("com.google.dagger:hilt-android-compiler:2.54")

    // Retrofit + OkHttp
    implementation("com.squareup.retrofit2:retrofit:2.9.0")
    implementation("com.squareup.retrofit2:converter-gson:2.9.0")
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.squareup.okhttp3:logging-interceptor:4.12.0")
    implementation("com.google.code.gson:gson:2.10.1")

    // Room
    implementation("androidx.room:room-runtime:2.6.1")
    implementation("androidx.room:room-ktx:2.6.1")
    ksp("androidx.room:room-compiler:2.6.1")

    // Haze (backdrop blur)
    implementation("dev.chrisbanes.haze:haze:1.7.2")
    implementation("dev.chrisbanes.haze:haze-materials:1.7.2")

    // Security (EncryptedSharedPreferences)
    implementation("androidx.security:security-crypto:1.1.0-alpha06")

    // CameraX (QR scanning)
    val cameraXVersion = "1.4.1"
    implementation("androidx.camera:camera-core:$cameraXVersion")
    implementation("androidx.camera:camera-camera2:$cameraXVersion")
    implementation("androidx.camera:camera-lifecycle:$cameraXVersion")
    implementation("androidx.camera:camera-view:$cameraXVersion")

    // ML Kit Barcode (QR scanning)
    implementation("com.google.mlkit:barcode-scanning:17.3.0")

    // Google Play Services Location (heartbeat GPS)
    implementation("com.google.android.gms:play-services-location:21.3.0")

    // Google Maps Compose (geofence map in settings)
    implementation("com.google.maps.android:maps-compose:6.4.1")
    implementation("com.google.android.gms:play-services-maps:19.0.0")

    // Firebase
    implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
    implementation("com.google.firebase:firebase-messaging-ktx")

    // Glance (home screen widget)
    implementation("androidx.glance:glance-appwidget:1.1.1")
    implementation("androidx.glance:glance-material3:1.1.1")

    // WorkManager (service watchdog)
    implementation("androidx.work:work-runtime-ktx:2.10.0")

    // Coroutines Play Services (for Firebase .await())
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-play-services:1.8.1")

    // Debug
    debugImplementation("androidx.compose.ui:ui-tooling")

    // Unit tests (JVM). MockWebServer lets the real OkHttp/Retrofit stack —
    // including TokenAuthenticator — run against a scripted server, so token
    // persistence is exercised through the shipping code path rather than a mock.
    testImplementation("junit:junit:4.13.2")
    testImplementation("com.squareup.okhttp3:mockwebserver:4.12.0")
}
