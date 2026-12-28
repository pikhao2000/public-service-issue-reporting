package com.example.issue_report

import com.google.firebase.FirebaseApp
import com.google.firebase.appdistribution.FirebaseAppDistribution
import io.flutter.plugin.common.MethodChannel

internal object TesterUpdates {
    const val enabled = true
    private var checking = false

    fun check(result: MethodChannel.Result) {
        if (checking) {
            result.success("busy")
            return
        }
        checking = true
        try {
            check(FirebaseApp.getInstance().options.projectId == "fypdemo-7745f")
            FirebaseAppDistribution.getInstance().updateIfNewReleaseAvailable()
                .addOnCompleteListener { task ->
                    checking = false
                    result.success(
                        when {
                            task.isCanceled -> "cancelled"
                            task.isSuccessful -> "finished"
                            else -> "unavailable"
                        },
                    )
                }
        } catch (_: RuntimeException) {
            checking = false
            result.success("unavailable")
        }
    }
}
