/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AuthApiService.kt
 * @description Retrofit interface for authentication-related API endpoints
 * @module student/data/api
 */
package com.pawseapp.student.data.api

import com.pawseapp.student.data.model.*
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.POST

/**
 * Retrofit service interface for authentication endpoints.
 * Handles school listing, onboarding verification, device registration, and token refresh.
 */
interface AuthApiService {

    /**
     * Fetches the list of available schools for onboarding selection.
     * Backend returns a raw array of school objects.
     *
     * @return Response containing a list of schools.
     */
    @GET("api/schools")
    suspend fun getSchools(): Response<List<SchoolInfo>>

    /**
     * Verifies a student's onboarding code against a school.
     * Backend returns the verified data directly (no wrapper).
     *
     * @param request The onboarding verification payload containing school ID and code.
     * @return Response containing the verified student data.
     */
    @POST("api/auth/verify-onboarding")
    suspend fun verifyOnboarding(
        @Body request: VerifyOnboardingRequest
    ): Response<VerifyOnboardingData>

    /**
     * Registers the current device for a student, obtaining auth tokens.
     * Backend returns tokens and user/device info directly (no wrapper).
     *
     * @param request The device registration payload with user and device info.
     * @return Response containing access and refresh tokens.
     */
    @POST("api/auth/register")
    suspend fun registerDevice(
        @Body request: RegisterDeviceRequest
    ): Response<RegisterDeviceResponse>

    /**
     * Refreshes an expired access token using a valid refresh token.
     * Backend returns the new access token directly (no wrapper).
     *
     * @param request The refresh token payload.
     * @return Response containing a new access token.
     */
    @POST("api/auth/refresh-student-token")
    suspend fun refreshToken(
        @Body request: RefreshTokenRequest
    ): Response<RefreshTokenResponse>

    /**
     * Attempts to reconnect a previously enrolled device using its platform device ID.
     * Called on fresh install before showing onboarding to detect reinstalls.
     * Backend returns tokens and user/device info directly (no wrapper).
     *
     * @param request The reconnect payload with platform device ID and device info.
     * @return Response containing access/refresh tokens and user profile if the device was previously enrolled.
     */
    @POST("api/auth/reconnect-device")
    suspend fun reconnectDevice(
        @Body request: ReconnectDeviceRequest
    ): Response<ReconnectDeviceResponse>
}
