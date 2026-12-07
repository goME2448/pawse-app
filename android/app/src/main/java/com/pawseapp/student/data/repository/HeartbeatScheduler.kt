/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file HeartbeatScheduler.kt
 * @description Proactive heartbeat timer with rate limiting, retry queue, and school-hours awareness
 * @module student/data/repository
 */
package com.pawseapp.student.data.repository

import android.util.Log
import com.pawseapp.student.data.model.SchoolHours
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.concurrent.ConcurrentLinkedQueue
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Proactive heartbeat scheduler that sends periodic heartbeats to the backend
 * without waiting for FCM pushes. Runs on a timer with school-hours awareness:
 * - 5-minute interval during school hours
 * - 30-minute interval outside school hours
 *
 * Includes rate limiting (2-min minimum between sends) and a retry queue
 * (max 3 attempts, 30s between retries) for failed heartbeats.
 */
@Singleton
class HeartbeatScheduler @Inject constructor(
    private val heartbeatResponder: HeartbeatResponder,
    private val timeRepository: TimeRepository
) {
    companion object {
        private const val TAG = "HeartbeatScheduler"
        private const val INTERVAL_SCHOOL_HOURS_MS = 5 * 60 * 1000L    // 5 minutes
        private const val INTERVAL_OUTSIDE_HOURS_MS = 30 * 60 * 1000L  // 30 minutes
        private const val RATE_LIMIT_MS = 2 * 60 * 1000L               // 2 minutes
        private const val RETRY_DELAY_MS = 30 * 1000L                  // 30 seconds
        private const val MAX_RETRY_ATTEMPTS = 3
    }

    private data class HeartbeatRetry(
        val reason: String,
        var attemptCount: Int = 0
    )

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var timerJob: Job? = null
    private var retryJob: Job? = null

    @Volatile
    private var lastHeartbeatTimeMs: Long = 0L

    @Volatile
    private var cachedSchoolHours: SchoolHours? = null

    private val retryQueue = ConcurrentLinkedQueue<HeartbeatRetry>()

    /**
     * Starts the heartbeat timer and retry processor.
     * Called when the foreground service starts.
     */
    fun start() {
        Log.d(TAG, "Starting heartbeat scheduler")
        startTimer()
        startRetryProcessor()
    }

    /**
     * Stops the heartbeat timer and retry processor.
     * Called when the foreground service is destroyed.
     */
    fun stop() {
        Log.d(TAG, "Stopping heartbeat scheduler")
        timerJob?.cancel()
        timerJob = null
        retryJob?.cancel()
        retryJob = null
    }

    /**
     * Sends a heartbeat immediately, bypassing rate limiting.
     * Used for push-triggered and violation heartbeats where timeliness is critical.
     *
     * @param reason Descriptive reason for the heartbeat (logged server-side).
     */
    fun sendHeartbeatNow(reason: String) {
        scope.launch {
            Log.d(TAG, "Sending heartbeat NOW (force): reason=$reason")
            doSendHeartbeat(reason)
        }
    }

    /**
     * Sends a heartbeat if the rate limit window has elapsed.
     * Used for timer-based and routine heartbeats.
     *
     * @param reason Descriptive reason for the heartbeat.
     */
    fun sendHeartbeatIfNeeded(reason: String) {
        val now = System.currentTimeMillis()
        if (now - lastHeartbeatTimeMs < RATE_LIMIT_MS) {
            Log.d(TAG, "Rate limited — skipping heartbeat (reason=$reason)")
            return
        }
        scope.launch {
            doSendHeartbeat(reason)
        }
    }

    /**
     * Updates the cached school hours used to determine timer interval.
     * Called by PolicySyncManager after fetching policy data.
     */
    fun updateSchoolHoursCache(schoolHours: SchoolHours?) {
        cachedSchoolHours = schoolHours
    }

    /**
     * Restarts the timer with the current school hours interval.
     * Called after a sync completes to pick up schedule changes.
     */
    fun restartTimer() {
        timerJob?.cancel()
        startTimer()
    }

    /** Starts (or restarts) the periodic timer coroutine. */
    private fun startTimer() {
        timerJob = scope.launch {
            // Initial delay to avoid sending immediately on start
            delay(getIntervalMs())
            while (isActive) {
                sendHeartbeatIfNeeded("scheduled_timer")
                delay(getIntervalMs())
            }
        }
    }

    /** Starts the retry queue processor coroutine. */
    private fun startRetryProcessor() {
        retryJob = scope.launch {
            while (isActive) {
                delay(RETRY_DELAY_MS)
                processRetryQueue()
            }
        }
    }

    /** Processes pending retries, dropping entries that exceed max attempts. */
    private suspend fun processRetryQueue() {
        while (retryQueue.isNotEmpty()) {
            val retry = retryQueue.poll() ?: break
            if (retry.attemptCount >= MAX_RETRY_ATTEMPTS) {
                Log.w(TAG, "Dropping heartbeat retry after ${retry.attemptCount} attempts (reason=${retry.reason})")
                continue
            }
            retry.attemptCount++
            Log.d(TAG, "Retrying heartbeat (attempt ${retry.attemptCount}/${MAX_RETRY_ATTEMPTS}, reason=${retry.reason})")
            try {
                heartbeatResponder.sendHeartbeat()
                lastHeartbeatTimeMs = System.currentTimeMillis()
                Log.d(TAG, "Retry heartbeat sent successfully")
            } catch (e: Exception) {
                Log.w(TAG, "Retry heartbeat failed — re-queuing", e)
                retryQueue.add(retry)
            }
            break // Process one retry per cycle
        }
    }

    /** Sends a heartbeat and handles failure by queuing a retry. */
    private suspend fun doSendHeartbeat(reason: String) {
        try {
            heartbeatResponder.sendHeartbeat()
            lastHeartbeatTimeMs = System.currentTimeMillis()
            Log.d(TAG, "Heartbeat sent (reason=$reason)")
        } catch (e: Exception) {
            Log.w(TAG, "Heartbeat failed (reason=$reason) — queuing retry", e)
            retryQueue.add(HeartbeatRetry(reason = reason))
        }
    }

    /** Returns the appropriate interval based on whether we're in school hours. */
    private fun getIntervalMs(): Long {
        val schoolHours = cachedSchoolHours ?: return INTERVAL_OUTSIDE_HOURS_MS
        return if (isWithinSchoolHours(schoolHours)) INTERVAL_SCHOOL_HOURS_MS else INTERVAL_OUTSIDE_HOURS_MS
    }

    /** Checks whether the current trusted time falls within school operating hours. */
    private fun isWithinSchoolHours(schoolHours: SchoolHours): Boolean {
        return try {
            val zone = ZoneId.of(schoolHours.timezone)
            val now = if (timeRepository.isSynced) timeRepository.nowLocalTime(zone) else ZonedDateTime.now(zone).toLocalTime()
            val formatter = DateTimeFormatter.ofPattern("HH:mm")
            val start = LocalTime.parse(schoolHours.start, formatter)
            val end = LocalTime.parse(schoolHours.end, formatter)
            !now.isBefore(start) && now.isBefore(end)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to determine school hours — defaulting to outside", e)
            false
        }
    }
}
