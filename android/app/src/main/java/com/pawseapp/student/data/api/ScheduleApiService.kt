/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ScheduleApiService.kt
 * @description Retrofit interface for schedule-related API endpoints
 * @module student/data/api
 */
package com.pawseapp.student.data.api

import com.pawseapp.student.data.model.DailyScheduleResponse
import retrofit2.Response
import retrofit2.http.GET

/**
 * Retrofit service interface for schedule endpoints.
 * Provides access to the student's daily bell schedule.
 */
interface ScheduleApiService {

    /**
     * Fetches the daily schedule (bell periods) for the authenticated student.
     *
     * @return Response containing a list of period info for the current day.
     */
    @GET("api/schedule/daily")
    suspend fun getDailySchedule(): Response<DailyScheduleResponse>
}
