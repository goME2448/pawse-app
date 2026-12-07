/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PolicyApiService.kt
 * @description Retrofit interface for policy-related API endpoints
 * @module student/data/api
 */
package com.pawseapp.student.data.api

import com.pawseapp.student.data.model.ScheduledPolicyResponse
import retrofit2.Response
import retrofit2.http.GET

/**
 * Retrofit service interface for policy endpoints.
 * Provides access to the student's scheduled policy data for the current day.
 */
interface PolicyApiService {

    /**
     * Fetches the scheduled policies for the authenticated student's current day.
     *
     * @return Response containing scheduled policy data including period restrictions.
     */
    @GET("api/policy/scheduled")
    suspend fun getScheduledPolicies(): Response<ScheduledPolicyResponse>
}
