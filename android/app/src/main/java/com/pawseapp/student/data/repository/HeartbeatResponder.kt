/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file HeartbeatResponder.kt
 * @description Gathers device state and sends heartbeat responses to the backend
 * @module student/data/repository
 */
package com.pawseapp.student.data.repository

import android.content.Context
import android.util.Log
import com.pawseapp.student.data.api.ComplianceApiService
import com.pawseapp.student.data.api.HeartbeatRequest
import com.pawseapp.student.data.api.LocationPayload
import com.pawseapp.student.util.PermissionUtils
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Gathers current device permission state and GPS location, then sends
 * a heartbeat response to the backend compliance endpoint.
 *
 * Called by [PawseFcmService] when a REQUEST_HEARTBEAT push arrives.
 * The backend uses this to determine compliance status (on-campus, permissions OK, etc.).
 */
@Singleton
class HeartbeatResponder @Inject constructor(
    @ApplicationContext private val context: Context,
    private val complianceApi: ComplianceApiService,
    private val geofenceManager: GeofenceManager,
    private val timeRepository: TimeRepository
) {
    companion object {
        private const val TAG = "HeartbeatResponder"
    }

    /**
     * Gather device state and send heartbeat to backend.
     *
     * Collects:
     * - Accessibility service status (maps to backend's screenTimeStatus)
     * - Notification permission status
     * - Location permission status + on-campus boolean (no raw GPS for privacy)
     * - Overlay permission status
     * - Battery optimization exemption status
     */
    suspend fun sendHeartbeat() {
        try {
            val screenTimeStatus = if (PermissionUtils.isAccessibilityServiceEnabled(context))
                "approved" else "denied"

            val notificationStatus = if (PermissionUtils.areNotificationsEnabled(context))
                "authorized" else "denied"

            val locationStatus = when {
                PermissionUtils.hasFullLocationPermission(context) -> "authorizedAlways"
                PermissionUtils.hasFineLocation(context) -> "authorizedWhenInUse"
                else -> "denied"
            }

            val overlayStatus = if (PermissionUtils.canDrawOverlays(context))
                "granted" else "denied"

            val batteryOptStatus = if (PermissionUtils.isIgnoringBatteryOptimizations(context))
                "exempt" else "optimized"

            // Send on-campus boolean instead of raw GPS coordinates (matches iOS privacy model)
            val locationData = LocationPayload(
                isOnCampus = geofenceManager.isOnCampus,
                isMock = geofenceManager.isMockLocation
            )

            // Grace period removed — always report actual status immediately
            val escalationLevel = 0
            val inGracePeriod = false

            val request = HeartbeatRequest(
                screenTimeStatus = screenTimeStatus,
                notificationStatus = notificationStatus,
                locationStatus = locationStatus,
                locationData = locationData,
                overlayStatus = overlayStatus,
                batteryOptStatus = batteryOptStatus,
                escalationLevel = escalationLevel,
                inGracePeriod = inGracePeriod,
                isClockManipulated = timeRepository.isClockManipulated
            )

            Log.d(TAG, "Sending heartbeat: screen=$screenTimeStatus, notif=$notificationStatus, " +
                    "loc=$locationStatus, overlay=$overlayStatus, battery=$batteryOptStatus, " +
                    "onCampus=${locationData.isOnCampus}")

            val response = complianceApi.sendHeartbeat(request)
            if (response.isSuccessful) {
                Log.d(TAG, "Heartbeat sent successfully")
            } else {
                Log.w(TAG, "Heartbeat failed: ${response.code()} ${response.message()}")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error sending heartbeat", e)
        }
    }
}
