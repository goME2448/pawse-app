/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ScheduleRepository.kt
 * @description Business logic for fetching the student's daily bell schedule
 * @module student/data/repository
 */
package com.pawseapp.student.data.repository

import com.pawseapp.student.data.api.ScheduleApiService
import com.pawseapp.student.data.model.PeriodInfo
import javax.inject.Inject
import javax.inject.Singleton

data class ScheduleResult(
    val periods: List<PeriodInfo>,
    val schoolTimezone: String?
)

/**
 * Repository responsible for fetching the student's daily bell schedule
 * from the backend API.
 */
@Singleton
class ScheduleRepository @Inject constructor(
    private val scheduleApi: ScheduleApiService
) {
    /**
     * Fetches the daily bell schedule (list of periods) for the authenticated student.
     *
     * @return [Result] containing a list of [PeriodInfo] on success, or an empty list
     *         if the response body is null.
     * @throws Exception on network or server errors.
     */
    suspend fun fetchDailySchedule(): Result<ScheduleResult> {
        return try {
            val response = scheduleApi.getDailySchedule()
            if (response.isSuccessful) {
                val body = response.body()
                Result.success(ScheduleResult(
                    periods = body?.periods ?: emptyList(),
                    schoolTimezone = body?.schoolTimezone
                ))
            } else {
                Result.failure(Exception("Failed to fetch schedule: ${response.code()}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
}
