package com.example.issue_report

import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.example.issue_report/release")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "installedRelease" -> {
                        @Suppress("DEPRECATION")
                        val info = packageManager.getPackageInfo(packageName, 0)
                        @Suppress("DEPRECATION")
                        val build = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                            info.longVersionCode
                        } else {
                            info.versionCode.toLong()
                        }
                        result.success(
                            mapOf(
                                "version" to info.versionName,
                                "build" to build,
                                "testerUpdates" to TesterUpdates.enabled,
                            ),
                        )
                    }
                    "checkForTesterUpdate" -> TesterUpdates.check(result)
                    else -> result.notImplemented()
                }
            }
    }
}
