/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseApplication.kt
 * @description Hilt-enabled Application class that serves as the Dagger component root and initializes WorkManager watchdog
 * @module student
 */
package com.pawseapp.student

import android.app.Application
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.pawseapp.student.service.ServiceWatchdogWorker
import dagger.hilt.android.HiltAndroidApp
import java.util.concurrent.TimeUnit

/**
 * Application subclass annotated with [HiltAndroidApp] to trigger Hilt's
 * code generation and serve as the parent component for dependency injection.
 *
 * Enqueues a periodic [ServiceWatchdogWorker] every 15 minutes to ensure
 * the foreground service stays alive despite OEM battery optimizations.
 */
@HiltAndroidApp
class PawseApplication : Application() {

    override fun onCreate() {
        super.onCreate()
        enqueueServiceWatchdog()
    }

    /** Enqueues the periodic service watchdog worker with KEEP policy (no duplicate work). */
    private fun enqueueServiceWatchdog() {
        val watchdogRequest = PeriodicWorkRequestBuilder<ServiceWatchdogWorker>(
            15, TimeUnit.MINUTES
        ).build()

        WorkManager.getInstance(this).enqueueUniquePeriodicWork(
            ServiceWatchdogWorker.UNIQUE_WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            watchdogRequest
        )
    }
}
