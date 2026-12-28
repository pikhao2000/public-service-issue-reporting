import java.util.Base64
import java.util.Properties

plugins {
    id("com.android.application")
    id("kotlin-android")
    // The Flutter Gradle Plugin must be applied after the Android and Kotlin Gradle plugins.
    id("dev.flutter.flutter-gradle-plugin")
}

val releaseSigningProperties = Properties()
val releaseSigningFile = rootProject.file("key.properties")
if (releaseSigningFile.isFile) {
    releaseSigningFile.inputStream().use { releaseSigningProperties.load(it) }
}

val dartDefines = providers.gradleProperty("dart-defines").orNull.orEmpty()
    .split(",")
    .filter { it.isNotEmpty() }
    .map { String(Base64.getDecoder().decode(it), Charsets.UTF_8) }
val testerUpdatesEnabled = "FYP_TESTER_UPDATES=true" in dartDefines

android {
    namespace = "com.example.issue_report"
    compileSdk = flutter.compileSdkVersion
    ndkVersion = flutter.ndkVersion

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_11
        targetCompatibility = JavaVersion.VERSION_11
    }

    kotlinOptions {
        jvmTarget = JavaVersion.VERSION_11.toString()
    }

    defaultConfig {
        // TODO: Specify your own unique Application ID (https://developer.android.com/studio/build/application-id.html).
        applicationId = "com.example.issue_report"
        // You can update the following values to match your application needs.
        // For more information, see: https://flutter.dev/to/review-gradle-config.
        minSdk = maxOf(24, flutter.minSdkVersion)
        val mapsKey = dartDefines
            .firstOrNull { it.startsWith("GOOGLE_MAPS_ANDROID_API_KEY=") }
            ?.substringAfter("=")
        manifestPlaceholders["mapsApiKey"] = mapsKey.orEmpty()
        targetSdk = flutter.targetSdkVersion
        versionCode = flutter.versionCode
        versionName = flutter.versionName
    }

    signingConfigs {
        create("release") {
            storeFile = releaseSigningProperties.getProperty("storeFile")?.let { rootProject.file(it) }
            keyAlias = releaseSigningProperties.getProperty("keyAlias")
            storePassword = providers.environmentVariable("FYP_ANDROID_STORE_PASSWORD").orNull
            keyPassword = providers.environmentVariable("FYP_ANDROID_KEY_PASSWORD").orNull
        }
    }

    buildTypes {
        release {
            signingConfig = signingConfigs.getByName("release")
        }
    }
}

kotlin.sourceSets.named("main") {
    kotlin.srcDir(if (testerUpdatesEnabled) "src/testerUpdates/kotlin" else "src/noTesterUpdates/kotlin")
}

dependencies {
    if (testerUpdatesEnabled) {
        implementation("com.google.firebase:firebase-appdistribution-api:16.0.0-beta21")
        implementation("com.google.firebase:firebase-appdistribution:16.0.0-beta21")
    }
}

flutter {
    source = "../.."
}
