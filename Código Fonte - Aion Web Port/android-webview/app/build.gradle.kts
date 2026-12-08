plugins {
    id("com.android.application")
}

android {
    namespace = "com.aionwebport.client"
    compileSdk = 36

    defaultConfig {
        applicationId = "com.aionwebport.client"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "1.2.9"

        // Default target URL for the Aion Classic 5.0 Browser Port (override via -PAION_WEB_URL=...)
        val webUrl = (project.findProperty("AION_WEB_URL") as String?)
            ?: "http://10.0.2.2:3000/?platform=android-webview"
        buildConfigField("String", "AION_WEB_URL", "\"$webUrl\"")
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    buildFeatures {
        buildConfig = true
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17)
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.8.0")
    implementation("androidx.webkit:webkit:1.11.0")
}
