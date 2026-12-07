/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AppState.kt
 * @description App state enums and composite state data class for the student dashboard
 * @module student/data/model
 */
package com.pawseapp.student.data.model

/**
 * Represents the current restriction enforcement status on the device.
 */
enum class RestrictionStatus {
    /** Device is actively restricted by a policy. */
    RESTRICTED,
    /** Device is unrestricted (no active policy or outside school hours). */
    ALLOWED,
    /** A teacher-granted exception is temporarily overriding restrictions. */
    EXCEPTION
}

/**
 * Describes the student's current scheduling context within the school day.
 */
enum class PeriodContext {
    /** Student is in a scheduled class period. */
    CLASS_PERIOD,
    /** Student is in a lunch period. */
    LUNCH,
    /** Student is in a passing/transition period between classes. */
    PASSING_TIME,
    /** Student is detected as off-campus via geofencing. */
    OFF_CAMPUS,
    /** An admin emergency override is active school-wide. */
    EMERGENCY_OVERRIDE,
    /** Current time is outside the school's operating hours. */
    OUTSIDE_SCHOOL_HOURS
}

/**
 * Composite snapshot of the student's current app state, used to drive
 * the dashboard UI and restriction enforcement decisions.
 */
data class AppState(
    /** Current restriction enforcement status. */
    val restrictionStatus: RestrictionStatus,
    /** Current period/scheduling context. */
    val periodContext: PeriodContext,
    /** Display name of the current period (e.g., "Period 3"). */
    val currentPeriodName: String?,
    /** Name of the class in the current period, if applicable. */
    val className: String?,
    /** ISO end time of the current period. */
    val endTime: String?,
    /** Seconds remaining in the current period. */
    val remainingSeconds: Long,
    /** Total duration of the current period in seconds (for progress bar). */
    val totalSeconds: Long = 0,
    /** True if today is a no-school day (holiday, weekend, etc.). */
    val isNoSchool: Boolean,
    /** True if an admin emergency override is currently active. */
    val emergencyOverride: Boolean
)
