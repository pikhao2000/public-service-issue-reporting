package com.example.issue_report

import io.flutter.plugin.common.MethodChannel

internal object TesterUpdates {
    const val enabled = false

    fun check(result: MethodChannel.Result) {
        result.notImplemented()
    }
}
