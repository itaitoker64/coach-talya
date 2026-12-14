import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

// The app is installed from a file (not the Play Store), so every build is signed with the same sideload key — an
// update installs over the previous version only when the key matches. The key protects nothing secret: the app only
// opens coach-talya.vercel.app, and anyone who could replace the key could already change the website itself.
val code = (System.getenv("CT_VERSION_CODE") ?: "1").toInt()

android {
    namespace = "app.coachtalya"
    compileSdk = 35
    defaultConfig {
        applicationId = "app.coachtalya"
        minSdk = 26
        targetSdk = 35
        versionCode = code
        versionName = "1.0.$code"
    }
    signingConfigs {
        create("sideload") {
            storeFile = file("sideload.keystore")
            storePassword = "coachtalya"
            keyAlias = "sideload"
            keyPassword = "coachtalya"
        }
    }
    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("sideload")
        }
        getByName("debug") { signingConfig = signingConfigs.getByName("sideload") }
    }
    testOptions {
        unitTests.isIncludeAndroidResources = true
        unitTests.all {
            it.systemProperty("robolectric.dependency.repo.url", "https://maven-central.storage-download.googleapis.com/maven2/")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { compilerOptions { jvmTarget.set(JvmTarget.JVM_17) } }

dependencies {
    implementation("androidx.core:core:1.15.0")
    implementation("androidx.webkit:webkit:1.12.1")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.14.1")
    testImplementation("androidx.test:core:1.6.1")
}
