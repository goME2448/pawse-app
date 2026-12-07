/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AuthModels.kt
 * @description Data classes for authentication requests and responses (onboarding, device registration, token refresh)
 * @module student/data/model
 */
package com.pawseapp.student.data.model

import com.google.gson.annotations.SerializedName

/** Request body for verifying a student's onboarding code against a school. */
data class VerifyOnboardingRequest(
    @SerializedName("school_id") val schoolId: String,
    @SerializedName("onboarding_code") val onboardingCode: String,
    @SerializedName("student_id_school") val studentIdSchool: String? = null
)

/**
 * Verified student identity returned from the verify-onboarding endpoint.
 * Backend returns this directly (no wrapper).
 */
data class VerifyOnboardingData(
    @SerializedName("userId") val userId: String,
    @SerializedName("firstName") val firstName: String,
    @SerializedName("lastName") val lastName: String,
    @SerializedName("gradeLevel") val gradeLevel: String?,
    @SerializedName("onboarding_session_token") val onboardingSessionToken: String?
)

/** Request body for registering a new device with the backend. */
data class RegisterDeviceRequest(
    @SerializedName("userId") val userId: String,
    @SerializedName("platform_device_id") val platformDeviceId: String,
    @SerializedName("platform") val platform: String = "android",
    @SerializedName("device_model") val deviceModel: String,
    @SerializedName("os_version") val osVersion: String,
    @SerializedName("push_token") val pushToken: String? = null,
    @SerializedName("onboarding_session_token") val onboardingSessionToken: String? = null,
    @SerializedName("has_cellular_plan") val hasCellularPlan: Boolean = true
)

/**
 * Response from the device registration endpoint.
 * Backend returns this directly (no wrapper).
 */
data class RegisterDeviceResponse(
    @SerializedName("message") val message: String?,
    @SerializedName("accessToken") val accessToken: String,
    @SerializedName("refreshToken") val refreshToken: String,
    @SerializedName("user") val user: UserSummary?,
    @SerializedName("device") val device: DeviceSummary?
)

/** Minimal user identity returned in auth responses. */
data class UserSummary(
    @SerializedName("userId") val id: String,
    @SerializedName("firstName") val firstName: String,
    @SerializedName("lastName") val lastName: String,
    @SerializedName("schoolId") val schoolId: String?
)

/** Minimal device identity returned in auth responses. */
data class DeviceSummary(
    @SerializedName("deviceRecordId") val id: String
)

/** Request body for refreshing an expired access token. */
data class RefreshTokenRequest(
    @SerializedName("refreshToken") val refreshToken: String
)

/**
 * Response from the token refresh endpoint.
 * Backend returns this directly (no wrapper).
 *
 * @property accessToken the new access token
 * @property refreshToken the refresh token to present from now on. The backend
 *   rotates on every use, so this is a NEW value and the presented one is already dead, so
 *   failing to store it costs the student a QR re-enrollment. Nullable so a build
 *   talking to a server that predates the rotation work still decodes — see
 *   [com.pawseapp.student.data.api.TokenAuthenticator], which keeps the stored
 *   token when the field is absent.
 */
data class RefreshTokenResponse(
    @SerializedName("accessToken") val accessToken: String,
    @SerializedName("refreshToken") val refreshToken: String? = null
)
