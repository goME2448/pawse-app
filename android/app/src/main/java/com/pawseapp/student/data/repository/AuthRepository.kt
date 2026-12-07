/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AuthRepository.kt
 * @description Business logic for authentication, onboarding verification, and device registration
 * @module student/data/repository
 */
package com.pawseapp.student.data.repository

import android.content.Context
import android.os.Build
import android.provider.Settings
import android.util.Log
import com.google.firebase.messaging.FirebaseMessaging
import com.pawseapp.student.data.api.AuthApiService
import com.pawseapp.student.data.api.ComplianceApiService
import com.pawseapp.student.data.api.UserApiService
import com.pawseapp.student.data.local.TokenManager
import com.pawseapp.student.data.model.*
import com.pawseapp.student.util.DeviceNameUtils
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.tasks.await
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository handling authentication workflows including school discovery,
 * onboarding verification, device registration, and session management.
 * Persists auth tokens via [TokenManager] upon successful registration.
 */
@Singleton
class AuthRepository @Inject constructor(
    @ApplicationContext private val appContext: Context,
    private val authApi: AuthApiService,
    private val complianceApi: ComplianceApiService,
    private val userApi: UserApiService,
    private val tokenManager: TokenManager
) {
    companion object {
        private const val TAG = "AuthRepository"
    }

    /**
     * Fetches the list of available schools from the backend.
     * Backend returns a raw JSON array of school objects.
     *
     * @return [Result] containing a list of [SchoolInfo] on success.
     */
    suspend fun fetchSchools(): Result<List<SchoolInfo>> {
        return try {
            val response = authApi.getSchools()
            if (response.isSuccessful) {
                Result.success(response.body() ?: emptyList())
            } else {
                Result.failure(Exception("Failed to fetch schools: ${response.code()}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Verifies a student's onboarding code with the backend.
     * Backend returns the verified data directly (no wrapper).
     *
     * @param schoolId The school to verify against.
     * @param onboardingCode The 6-character hex onboarding code.
     * @param studentIdSchool Optional school-specific student ID for disambiguation.
     * @return [Result] containing [VerifyOnboardingData] on success.
     */
    suspend fun verifyOnboarding(
        schoolId: String,
        onboardingCode: String,
        studentIdSchool: String? = null
    ): Result<VerifyOnboardingData> {
        return try {
            val response = authApi.verifyOnboarding(
                VerifyOnboardingRequest(schoolId, onboardingCode, studentIdSchool)
            )
            if (response.isSuccessful && response.body() != null) {
                Result.success(response.body()!!)
            } else {
                Result.failure(Exception("Verification failed: ${response.code()}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Registers the current Android device for a verified student user.
     * On success, persists the access and refresh tokens locally.
     * Automatically fetches the FCM token from cache or Firebase.
     *
     * @param userId The backend user ID of the verified student.
     * @return [Result] containing [RegisterDeviceResponse] with auth tokens on success.
     */
    suspend fun registerDevice(userId: String, onboardingSessionToken: String? = null, hasCellularPlan: Boolean = true): Result<RegisterDeviceResponse> {
        return try {
            // Fetch FCM token from Firebase
            val fcmToken = try {
                FirebaseMessaging.getInstance().token.await()
            } catch (e: Exception) {
                Log.w(TAG, "Could not get FCM token: ${e.message}")
                null
            }

            val androidId = Settings.Secure.getString(
                appContext.contentResolver,
                Settings.Secure.ANDROID_ID
            )

            val request = RegisterDeviceRequest(
                userId = userId,
                platformDeviceId = androidId,
                platform = "android",
                deviceModel = DeviceNameUtils.getDeviceName(),
                osVersion = "Android ${Build.VERSION.RELEASE}",
                pushToken = fcmToken,
                onboardingSessionToken = onboardingSessionToken,
                hasCellularPlan = hasCellularPlan
            )
            val response = authApi.registerDevice(request)
            if (response.isSuccessful && response.body() != null) {
                val data = response.body()!!
                tokenManager.saveTokens(data.accessToken, data.refreshToken)
                tokenManager.saveUserId(userId)
                Result.success(data)
            } else {
                Result.failure(Exception("Registration failed: ${response.code()}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Attempts to reconnect a previously enrolled device using ANDROID_ID.
     * Called on fresh install before showing onboarding to detect reinstalls.
     * Returns the reconnection response if the device was previously enrolled, null otherwise.
     *
     * @param context Android context needed to resolve Settings.Secure.ANDROID_ID.
     * @return [ReconnectDeviceResponse] if reconnection succeeds, null otherwise.
     */
    suspend fun attemptReconnect(context: Context): ReconnectDeviceResponse? {
        return try {
            val androidId = Settings.Secure.getString(
                context.contentResolver,
                Settings.Secure.ANDROID_ID
            )

            val fcmToken = try {
                FirebaseMessaging.getInstance().token.await()
            } catch (e: Exception) {
                Log.w(TAG, "Could not get FCM token for reconnect: ${e.message}")
                null
            }

            val request = ReconnectDeviceRequest(
                platformDeviceId = androidId,
                platform = "android",
                deviceModel = DeviceNameUtils.getDeviceName(),
                osVersion = "Android ${Build.VERSION.RELEASE}",
                pushToken = fcmToken
            )

            val response = authApi.reconnectDevice(request)
            if (response.isSuccessful) {
                val body = response.body() ?: return null
                tokenManager.saveTokens(body.accessToken, body.refreshToken)
                tokenManager.saveUserId(body.user.userId)
                Log.i(TAG, "Device reconnected for ${body.user.firstName}")
                body
            } else {
                Log.d(TAG, "No existing enrollment found: ${response.code()}")
                null
            }
        } catch (e: Exception) {
            Log.d(TAG, "Reconnect attempt failed: ${e.message}")
            null
        }
    }

    /**
     * Marks the device setup as complete both on the backend and locally.
     * If the API call fails, setup is still marked complete locally to avoid blocking the user.
     *
     * @return [Result] always succeeds with [Unit].
     */
    suspend fun markSetupComplete(): Result<Unit> {
        return try {
            complianceApi.markSetupComplete()
            tokenManager.setSetupComplete(true)
            Result.success(Unit)
        } catch (e: Exception) {
            // Still mark locally even if API fails
            tokenManager.setSetupComplete(true)
            Result.success(Unit)
        }
    }

    /** Checks whether the user has valid stored auth tokens. */
    fun isLoggedIn(): Boolean = tokenManager.isLoggedIn()

    /** Checks whether the device setup flow has been completed. */
    fun isSetupComplete(): Boolean = tokenManager.isSetupComplete()

    /** Flow emitted when the session is invalidated (enrollment reset, token expired). */
    val sessionInvalidated = tokenManager.sessionInvalidated

    /**
     * Validates the current session by calling /api/users/me.
     * If the backend returns 401 (no active enrollment), invalidates the session
     * and returns false. This handles the case where an admin resets enrollment.
     *
     * @return true if the session is valid, false if invalidated.
     */
    suspend fun validateSession(): Boolean {
        return try {
            val response = userApi.getProfile()
            if (response.isSuccessful) {
                Log.d(TAG, "Session validation successful")
                true
            } else if (response.code() == 401 || response.code() == 403) {
                Log.w(TAG, "Session validation failed: ${response.code()}. Enrollment likely reset.")
                tokenManager.invalidateSession()
                false
            } else {
                // Non-auth errors (500, network) — don't invalidate, just return true
                Log.w(TAG, "Session validation got ${response.code()}, treating as valid")
                true
            }
        } catch (e: Exception) {
            // Network error — don't invalidate, could just be offline
            Log.w(TAG, "Session validation error: ${e.message}, treating as valid")
            true
        }
    }

    /** Clears all stored auth tokens and session data, logging the user out. */
    fun logout() = tokenManager.clearAll()
}
