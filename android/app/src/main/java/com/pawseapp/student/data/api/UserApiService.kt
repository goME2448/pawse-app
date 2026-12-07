/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file UserApiService.kt
 * @description Retrofit interface for user profile API endpoints
 * @module student/data/api
 */
package com.pawseapp.student.data.api

import com.pawseapp.student.data.model.UserProfile
import retrofit2.Response
import retrofit2.http.GET

/**
 * Retrofit service interface for user endpoints.
 * Provides access to the authenticated student's profile information.
 */
interface UserApiService {

    /**
     * Fetches the profile of the currently authenticated user.
     * Backend returns the profile directly (no wrapper).
     *
     * @return Response containing the user's profile data.
     */
    @GET("api/users/me")
    suspend fun getProfile(): Response<UserProfile>
}
