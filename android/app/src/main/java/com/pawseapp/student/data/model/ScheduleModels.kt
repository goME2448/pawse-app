/**
 * Pawse - K-12 Smartphone Management System
 *
 * @file ScheduleModels.kt
 * @description Data classes for the daily bell schedule API response
 * @module student/data/model
 */
package com.pawseapp.student.data.model

import com.google.gson.annotations.SerializedName

/**
 * Response from GET /api/schedule/daily.
 * Backend returns this directly (no wrapper).
 */
data class DailyScheduleResponse(
    @SerializedName("date") val date: String,
    @SerializedName("periods") val periods: List<PeriodInfo>,
    @SerializedName("schoolTimezone") val schoolTimezone: String?
)

/** A single period in the student's daily schedule, including class and teacher details. */
data class PeriodInfo(
    @SerializedName("id") val periodId: String,
    @SerializedName("periodName") val periodName: String,
    @SerializedName("periodType") val periodType: String,
    @SerializedName("startTime") val startTime: String,
    @SerializedName("endTime") val endTime: String,
    @SerializedName("className") val className: String?,
    @SerializedName("teacherName") val teacherName: String?
)
