/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file UserProfile.kt
 * @description Data classes for the user profile API response
 * @module student/data/model
 */
package com.pawseapp.student.data.model

import com.google.gson.annotations.SerializedName

/**
 * Full user profile returned directly from GET /api/users/me.
 * Backend returns this flat (no wrapper).
 */
data class UserProfile(
    @SerializedName("userId") val id: String,
    @SerializedName("firstName") val firstName: String,
    @SerializedName("lastName") val lastName: String,
    @SerializedName("email") val email: String?,
    @SerializedName("studentIdSchool") val studentIdSchool: String?,
    @SerializedName("gradeLevel") val gradeLevel: String?,
    @SerializedName("schoolId") val schoolId: String?,
    @SerializedName("schoolName") val schoolName: String?
)
