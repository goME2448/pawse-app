/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PeriodAlarmScheduler.kt
 * @description Schedules AlarmManager alarms at each period start/end for blocklist transitions
 * @module student/service
 */
package com.pawseapp.student.service

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import com.pawseapp.student.data.model.ActiveException
import com.pawseapp.student.data.model.ScheduledPolicyResponse
import com.pawseapp.student.util.Constants
import com.pawseapp.student.data.repository.TimeRepository
import dagger.hilt.android.qualifiers.ApplicationContext
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Schedules exact alarms at each period start and end time so the blocklist
 * is recalculated at every transition boundary — even if the app is in the
 * background or the device is in Doze mode.
 */
@Singleton
class PeriodAlarmScheduler @Inject constructor(
    @ApplicationContext private val context: Context,
    private val timeRepository: TimeRepository
) {
    companion object {
        private const val TAG = "PeriodAlarmScheduler"
        /** Maximum number of alarms we'll schedule (start + end for each period). */
        private const val MAX_ALARMS = 60
        /** Dedicated request code for the exception expiry alarm (outside period alarm range). */
        private const val EXCEPTION_ALARM_REQUEST_CODE = Constants.ALARM_REQUEST_CODE_BASE + MAX_ALARMS + 1
    }

    private val alarmManager = context.getSystemService(AlarmManager::class.java)

    /**
     * Cancels all existing period alarms and schedules new ones for every period
     * start and end time that is still in the future today.
     *
     * @param response The scheduled policy data containing period times.
     */
    fun scheduleAlarms(response: ScheduledPolicyResponse) {
        cancelAllAlarms()

        if (response.noSchool == true || response.emergencyOverride == true) {
            Log.d(TAG, "No school or emergency — skipping alarm scheduling")
            return
        }

        val schoolTz = response.schoolHours?.timezone
            ?.let { runCatching { ZoneId.of(it) }.getOrNull() }
            ?: ZoneId.systemDefault()
        val now = if (timeRepository.isSynced) timeRepository.nowZoned(schoolTz) else ZonedDateTime.now(schoolTz)
        val today = now.toLocalDate()
        val timeFormatter = DateTimeFormatter.ofPattern("HH:mm")

        var alarmIndex = 0
        val scheduledTimes = mutableSetOf<Long>()

        for (policy in response.scheduledPolicies) {
            // Schedule alarm at period start
            val start = LocalTime.parse(policy.startTime, timeFormatter)
            val startMillis = toEpochMillis(today, start, schoolTz)
            if (startMillis > now.toInstant().toEpochMilli() && startMillis !in scheduledTimes) {
                scheduleExactAlarm(alarmIndex, startMillis)
                scheduledTimes.add(startMillis)
                alarmIndex++
            }

            // Schedule alarm at period end
            val end = LocalTime.parse(policy.endTime, timeFormatter)
            val endMillis = toEpochMillis(today, end, schoolTz)
            if (endMillis > now.toInstant().toEpochMilli() && endMillis !in scheduledTimes) {
                scheduleExactAlarm(alarmIndex, endMillis)
                scheduledTimes.add(endMillis)
                alarmIndex++
            }

            if (alarmIndex >= MAX_ALARMS) break
        }

        Log.d(TAG, "Scheduled $alarmIndex period transition alarms")
    }

    /**
     * Schedules an alarm at the exception's expiry time so enforcement snaps back
     * immediately when the teacher-granted exception ends — even if no FCM push arrives.
     *
     * Cancels any previously scheduled exception alarm first.
     *
     * @param exception The active exception, or null to just cancel any existing alarm.
     */
    fun scheduleExceptionExpiry(exception: ActiveException?) {
        cancelExceptionAlarm()

        val expiresAt = exception?.expiresAt ?: return

        // expiresAt is ISO 8601 from the backend, e.g., "2026-02-18T14:30:00.000Z"
        val expiryMillis = try {
            java.time.Instant.parse(expiresAt).toEpochMilli()
        } catch (e: Exception) {
            Log.w(TAG, "Could not parse exception expiresAt: $expiresAt", e)
            return
        }

        val now = System.currentTimeMillis()
        if (expiryMillis <= now) {
            Log.d(TAG, "Exception already expired — skipping alarm")
            return
        }

        val intent = Intent(context, PeriodTransitionReceiver::class.java).apply {
            action = Constants.ACTION_PERIOD_TRANSITION
        }
        val pendingIntent = PendingIntent.getBroadcast(
            context,
            EXCEPTION_ALARM_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_IMMUTABLE
        )

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !alarmManager.canScheduleExactAlarms()) {
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, expiryMillis, pendingIntent)
        } else {
            alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, expiryMillis, pendingIntent)
        }

        Log.d(TAG, "Scheduled exception expiry alarm at $expiresAt (${(expiryMillis - now) / 1000}s from now)")
    }

    /** Cancels the exception expiry alarm if one exists. */
    private fun cancelExceptionAlarm() {
        val intent = Intent(context, PeriodTransitionReceiver::class.java).apply {
            action = Constants.ACTION_PERIOD_TRANSITION
        }
        val pendingIntent = PendingIntent.getBroadcast(
            context,
            EXCEPTION_ALARM_REQUEST_CODE,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_NO_CREATE
        )
        if (pendingIntent != null) {
            alarmManager.cancel(pendingIntent)
            pendingIntent.cancel()
        }
    }

    /** Cancels all previously scheduled period transition and exception alarms. */
    private fun cancelAllAlarms() {
        for (i in 0 until MAX_ALARMS) {
            val pendingIntent = makePendingIntent(i, PendingIntent.FLAG_NO_CREATE)
            if (pendingIntent != null) {
                alarmManager.cancel(pendingIntent)
                pendingIntent.cancel()
            }
        }
        cancelExceptionAlarm()
    }

    /**
     * Schedules a single exact alarm that fires even in Doze mode.
     * Falls back to [AlarmManager.setExact] if exact alarms aren't permitted on Android 12+.
     */
    private fun scheduleExactAlarm(index: Int, triggerAtMillis: Long) {
        val pendingIntent = makePendingIntent(index, 0) ?: return

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && !alarmManager.canScheduleExactAlarms()) {
            // Fall back to inexact alarm if exact alarm permission not granted
            alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pendingIntent)
        } else {
            alarmManager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMillis, pendingIntent)
        }
    }

    /** Creates a PendingIntent for the given alarm index. */
    private fun makePendingIntent(index: Int, extraFlags: Int): PendingIntent? {
        val intent = Intent(context, PeriodTransitionReceiver::class.java).apply {
            action = Constants.ACTION_PERIOD_TRANSITION
        }
        return PendingIntent.getBroadcast(
            context,
            Constants.ALARM_REQUEST_CODE_BASE + index,
            intent,
            PendingIntent.FLAG_IMMUTABLE or extraFlags
        )
    }

    /** Converts a local date + time in the given timezone to epoch milliseconds. */
    private fun toEpochMillis(date: LocalDate, time: LocalTime, zone: ZoneId): Long {
        return ZonedDateTime.of(date, time, zone).toInstant().toEpochMilli()
    }
}
