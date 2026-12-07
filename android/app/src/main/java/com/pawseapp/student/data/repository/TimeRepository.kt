/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TimeRepository.kt
 * @description Trusted time service that syncs with server time to prevent clock manipulation bypass
 * @module student/data/repository
 */
package com.pawseapp.student.data.repository

import android.util.Log
import com.pawseapp.student.BuildConfig
import com.pawseapp.student.di.NoAuthClient
import okhttp3.OkHttpClient
import okhttp3.Request
import org.json.JSONObject
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.util.concurrent.TimeUnit
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Provides tamper-resistant time by calculating the offset between the device clock
 * and a trusted server clock. All policy evaluation should use this instead of
 * raw [java.time] calls to prevent students from changing their clock to escape enforcement.
 *
 * Primary endpoint: `GET /api/time` → `{ "unixtime": Long }`
 * Fallback endpoint: `https://worldtimeapi.org/api/ip` → `{ "unixtime": Long }`
 *
 * The offset is stored in memory only (not persisted) and recalculated on each sync.
 */
@Singleton
class TimeRepository @Inject constructor(
    @NoAuthClient private val httpClient: OkHttpClient
) {
    companion object {
        private const val TAG = "TimeRepository"
        private const val SYNC_TIMEOUT_SECONDS = 3L
        private const val CLOCK_MANIPULATION_THRESHOLD_MS = 5 * 60 * 1000L // 5 minutes
        private const val STALENESS_THRESHOLD_MS = 30 * 60 * 1000L // 30 minutes
    }

    /** Offset in milliseconds: positive means device clock is ahead of server. */
    @Volatile
    private var timeOffsetMs: Long = 0L

    /** Whether at least one successful time sync has occurred. */
    @Volatile
    var isSynced: Boolean = false
        private set

    /** Epoch millis of the last successful sync. */
    @Volatile
    private var lastSyncTimeMs: Long = 0L

    /** Whether the device clock differs from server time by more than 5 minutes. */
    val isClockManipulated: Boolean
        get() = isSynced && kotlin.math.abs(timeOffsetMs) > CLOCK_MANIPULATION_THRESHOLD_MS

    /** Whether the last time sync was within the last 30 minutes. */
    val isTimeRecent: Boolean
        get() = isSynced && (System.currentTimeMillis() - lastSyncTimeMs) < STALENESS_THRESHOLD_MS

    /** A short-timeout OkHttpClient for time sync requests only. */
    private val timeClient: OkHttpClient by lazy {
        httpClient.newBuilder()
            .connectTimeout(SYNC_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .readTimeout(SYNC_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .writeTimeout(SYNC_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .build()
    }

    /**
     * Syncs the local clock offset with a trusted server.
     * Tries the Pawse API first, falls back to worldtimeapi.org.
     * Non-fatal — callers should wrap in try/catch and continue on failure.
     */
    suspend fun syncTime() {
        val serverUnixMs = fetchServerTime()
        if (serverUnixMs != null) {
            val deviceMs = System.currentTimeMillis()
            timeOffsetMs = serverUnixMs - deviceMs
            isSynced = true
            lastSyncTimeMs = deviceMs
            Log.d(TAG, "Time synced: offset=${timeOffsetMs}ms (${timeOffsetMs / 1000}s), manipulated=$isClockManipulated")
        } else {
            Log.w(TAG, "Time sync failed — using device clock")
        }
    }

    /** Returns the current trusted time as an [Instant]. Falls back to device time if not synced. */
    fun now(): Instant {
        return Instant.ofEpochMilli(System.currentTimeMillis() + if (isSynced) timeOffsetMs else 0L)
    }

    /** Returns the current trusted time as a [LocalTime] in the given timezone. */
    fun nowLocalTime(zone: ZoneId): LocalTime {
        return now().atZone(zone).toLocalTime()
    }

    /** Returns the current trusted time as a [ZonedDateTime] in the given timezone. */
    fun nowZoned(zone: ZoneId): ZonedDateTime {
        return now().atZone(zone)
    }

    /** Tries primary endpoint, then fallback. Returns server unix time in millis, or null. */
    private fun fetchServerTime(): Long? {
        // Primary: Pawse API
        try {
            val primaryUrl = BuildConfig.API_BASE_URL + "/api/time"
            val request = Request.Builder().url(primaryUrl).get().build()
            timeClient.newCall(request).execute().use { response ->
                if (response.isSuccessful) {
                    val body = response.body?.string() ?: return@use
                    val json = JSONObject(body)
                    val unixtime = json.getLong("unixtime")
                    return unixtime * 1000L // convert seconds to millis
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Primary time sync failed: ${e.message}")
        }

        // Fallback: worldtimeapi.org
        try {
            val fallbackUrl = "https://worldtimeapi.org/api/ip"
            val request = Request.Builder().url(fallbackUrl).get().build()
            timeClient.newCall(request).execute().use { response ->
                if (response.isSuccessful) {
                    val body = response.body?.string() ?: return@use
                    val json = JSONObject(body)
                    val unixtime = json.getLong("unixtime")
                    return unixtime * 1000L
                }
            }
        } catch (e: Exception) {
            Log.w(TAG, "Fallback time sync failed: ${e.message}")
        }

        return null
    }
}
