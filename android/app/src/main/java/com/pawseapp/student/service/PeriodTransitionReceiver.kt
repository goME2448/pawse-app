/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PeriodTransitionReceiver.kt
 * @description BroadcastReceiver fired by AlarmManager at period boundaries to recalculate the blocklist
 * @module student/service
 */
package com.pawseapp.student.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.pawseapp.student.data.repository.PolicyRepository
import com.pawseapp.student.data.repository.PolicySyncManager
import com.pawseapp.student.util.Constants
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.components.SingletonComponent
import dagger.hilt.EntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Receives [Constants.ACTION_PERIOD_TRANSITION] broadcasts from [PeriodAlarmScheduler]
 * at period start/end times and triggers a policy re-evaluation.
 *
 * Uses [goAsync] to allow the coroutine to complete after [onReceive] returns,
 * since BroadcastReceivers have a ~10-second execution limit.
 */
class PeriodTransitionReceiver : BroadcastReceiver() {

    /** Hilt entry point for accessing singletons from a non-injectable component. */
    @EntryPoint
    @dagger.hilt.InstallIn(SingletonComponent::class)
    interface PeriodTransitionEntryPoint {
        fun policySyncManager(): PolicySyncManager
    }

    companion object {
        private const val TAG = "PeriodTransition"
    }

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Constants.ACTION_PERIOD_TRANSITION) return

        Log.d(TAG, "Period transition alarm fired — recalculating blocklist")

        val pendingResult = goAsync()
        val entryPoint = EntryPointAccessors.fromApplication(
            context.applicationContext,
            PeriodTransitionEntryPoint::class.java
        )
        val syncManager = entryPoint.policySyncManager()

        CoroutineScope(Dispatchers.IO).launch {
            try {
                syncManager.syncAndEnforce(force = true)
            } catch (e: Exception) {
                Log.e(TAG, "Failed to sync on period transition", e)
            } finally {
                pendingResult.finish()
            }
        }
    }
}
