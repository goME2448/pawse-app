/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TokenManager.kt
 * @description Secure token and session storage backed by EncryptedSharedPreferences
 * @module student/data/local
 */
package com.pawseapp.student.data.local

import android.content.SharedPreferences
import com.pawseapp.student.util.Constants
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Manages JWT tokens, user ID, and setup state using [EncryptedSharedPreferences].
 *
 * All sensitive values (access token, refresh token) are stored encrypted at rest
 * via the [SharedPreferences] instance provided by Hilt (see AppModule).
 *
 * Emits [sessionInvalidated] events when a session is cleared due to token refresh
 * failure or enrollment revocation, allowing the UI to navigate back to onboarding.
 */
@Singleton
class TokenManager @Inject constructor(
    private val prefs: SharedPreferences
) {
    private val _sessionInvalidated = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /** Emitted when the session is invalidated (e.g., enrollment reset, token refresh failure). */
    val sessionInvalidated: SharedFlow<Unit> = _sessionInvalidated.asSharedFlow()

    /** Retrieves the stored JWT access token, or null if not present. */
    fun getAccessToken(): String? =
        prefs.getString(Constants.KEY_ACCESS_TOKEN, null)

    /** Retrieves the stored JWT refresh token, or null if not present. */
    fun getRefreshToken(): String? =
        prefs.getString(Constants.KEY_REFRESH_TOKEN, null)

    /**
     * Persists both JWT tokens to encrypted storage.
     *
     * @param accessToken the new access token
     * @param refreshToken the new refresh token
     */
    fun saveTokens(accessToken: String, refreshToken: String) {
        prefs.edit()
            .putString(Constants.KEY_ACCESS_TOKEN, accessToken)
            .putString(Constants.KEY_REFRESH_TOKEN, refreshToken)
            .apply()
    }

    /** Retrieves the authenticated user's ID, or null if not stored. */
    fun getUserId(): String? =
        prefs.getString(Constants.KEY_USER_ID, null)

    /**
     * Persists the authenticated user's ID.
     *
     * @param userId the user's MongoDB ObjectId string
     */
    fun saveUserId(userId: String) {
        prefs.edit().putString(Constants.KEY_USER_ID, userId).apply()
    }

    /** Returns true if the device onboarding/setup flow has been completed. */
    fun isSetupComplete(): Boolean =
        prefs.getBoolean(Constants.KEY_SETUP_COMPLETE, false)

    /**
     * Updates the setup completion flag.
     *
     * @param complete true if setup is finished
     */
    fun setSetupComplete(complete: Boolean) {
        prefs.edit().putBoolean(Constants.KEY_SETUP_COMPLETE, complete).apply()
    }

    /** Returns true if both access and refresh tokens are present (user is logged in). */
    fun isLoggedIn(): Boolean =
        getAccessToken() != null && getRefreshToken() != null

    /** Clears all stored preferences (tokens, user ID, setup state). Used on logout. */
    fun clearAll() {
        prefs.edit().clear().apply()
    }

    /**
     * Invalidates the current session by clearing all stored data and emitting
     * a [sessionInvalidated] event. Used when token refresh fails or enrollment
     * is revoked, triggering navigation back to onboarding.
     */
    fun invalidateSession() {
        clearAll()
        _sessionInvalidated.tryEmit(Unit)
    }
}
