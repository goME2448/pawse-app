/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ComplianceApiService.kt
 * @description Retrofit interface for compliance-related API endpoints
 * @module student/data/api
 */
package com.pawseapp.student.data.api

import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.POST

/**
 * Heartbeat payload sent to the backend in response to a REQUEST_HEARTBEAT push.
 *
 * Field names use camelCase; the backend accepts both camelCase and snake_case.
 *
 * @property screenTimeStatus "approved" if accessibility service is enabled, else "denied"
 * @property notificationStatus "authorized" if notifications are enabled, else "denied"
 * @property locationStatus "authorizedAlways", "authorizedWhenInUse", or "denied"
 * @property locationData GPS coordinates, or null if unavailable
 * @property overlayStatus "granted" if overlay permission is enabled, else "denied"
 * @property batteryOptStatus "exempt" if battery optimization is disabled, else "optimized"
 * @property escalationLevel On-device escalation level (0 = none)
 * @property inGracePeriod Whether the device is in a local grace period
 * @property platform Device platform identifier
 */
data class HeartbeatRequest(
    val screenTimeStatus: String,
    val notificationStatus: String,
    val locationStatus: String,
    val locationData: LocationPayload?,
    val overlayStatus: String,
    val batteryOptStatus: String,
    val escalationLevel: Int = 0,
    val inGracePeriod: Boolean = false,
    @com.google.gson.annotations.SerializedName("is_clock_manipulated")
    val isClockManipulated: Boolean = false,
    val platform: String = "android"
)

data class LocationPayload(
    @com.google.gson.annotations.SerializedName("is_on_campus")
    val isOnCampus: Boolean?,
    @com.google.gson.annotations.SerializedName("is_mock")
    val isMock: Boolean = false
)

/**
 * Retrofit service interface for compliance endpoints.
 * Handles device setup completion and heartbeat reporting to the backend.
 */
interface ComplianceApiService {

    /**
     * Notifies the backend that the student's device setup is complete,
     * enabling compliance monitoring for this device.
     *
     * @return Response indicating success or failure.
     */
    @POST("api/compliance/setup-complete")
    suspend fun markSetupComplete(): Response<Unit>

    /**
     * Sends a heartbeat response to the backend with current device state.
     * Called in response to a REQUEST_HEARTBEAT FCM push.
     *
     * @param request Current device permission and location state
     * @return Response indicating success or failure.
     */
    @POST("api/compliance/heartbeat")
    suspend fun sendHeartbeat(@Body request: HeartbeatRequest): Response<Unit>

    /**
     * Reports an accessibility service violation to the backend (Level 3 escalation).
     * Triggers teacher notification on the server side.
     */
    @POST("api/compliance/report-violation")
    suspend fun reportViolation(@Body body: Map<String, String>): Response<Unit>

    /**
     * Logs a compliance event (e.g., escalation resolved) to the backend audit trail.
     */
    @POST("api/compliance/log")
    suspend fun logComplianceEvent(@Body body: Map<String, String>): Response<Unit>

    /**
     * Registers or updates the FCM push token on the backend.
     * Called when Firebase rotates the token on an already-enrolled device.
     */
    @POST("api/devices/push-tokens")
    suspend fun registerPushToken(@Body body: Map<String, String>): Response<Unit>
}
