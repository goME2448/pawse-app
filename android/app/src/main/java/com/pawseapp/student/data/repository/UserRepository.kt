/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file UserRepository.kt
 * @description Business logic for fetching and caching the authenticated user's profile
 * @module student/data/repository
 */
package com.pawseapp.student.data.repository

import android.content.SharedPreferences
import com.google.gson.Gson
import com.pawseapp.student.data.api.UserApiService
import com.pawseapp.student.data.model.UserProfile
import com.pawseapp.student.util.Constants
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository responsible for user profile operations.
 *
 * Fetches the user profile from the backend API and maintains a local
 * SharedPreferences cache for offline access.
 *
 * @property userApi Retrofit service for user-related API calls
 * @property prefs SharedPreferences instance for local caching
 * @property gson Gson instance for JSON serialization/deserialization
 */
@Singleton
class UserRepository @Inject constructor(
    private val userApi: UserApiService,
    private val prefs: SharedPreferences,
    private val gson: Gson
) {
    /**
     * Fetches the user profile from the backend API and caches it locally.
     *
     * On success, the profile is serialized to JSON and stored in SharedPreferences
     * so it can be retrieved later without a network call.
     *
     * @return [Result] containing the [UserProfile] on success, or an exception on failure
     */
    suspend fun fetchProfile(): Result<UserProfile> {
        return try {
            val response = userApi.getProfile()
            if (response.isSuccessful && response.body() != null) {
                val profile = response.body()!!
                // Cache locally
                prefs.edit()
                    .putString(Constants.KEY_CACHED_PROFILE, gson.toJson(profile))
                    .apply()
                Result.success(profile)
            } else {
                Result.failure(Exception("Failed to fetch profile: ${response.code()}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Retrieves the locally cached user profile from SharedPreferences.
     *
     * @return The cached [UserProfile], or null if no profile is cached or deserialization fails
     */
    fun getCachedProfile(): UserProfile? {
        val json = prefs.getString(Constants.KEY_CACHED_PROFILE, null) ?: return null
        return try {
            gson.fromJson(json, UserProfile::class.java)
        } catch (e: Exception) {
            null
        }
    }
}
