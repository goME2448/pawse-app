/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ReconnectModels.kt
 * @description Data classes for the device reconnection flow (reinstall detection via ANDROID_ID)
 * @module student/data/model
 */
package com.pawseapp.student.data.model

import com.google.gson.annotations.SerializedName

/** Request body for POST /api/auth/reconnect-device */
data class ReconnectDeviceRequest(
    @SerializedName("platform_device_id") val platformDeviceId: String,
    val platform: String,
    @SerializedName("device_model") val deviceModel: String,
    @SerializedName("os_version") val osVersion: String,
    @SerializedName("push_token") val pushToken: String?
)

/** Response from POST /api/auth/reconnect-device */
data class ReconnectDeviceResponse(
    val message: String,
    val accessToken: String,
    val refreshToken: String,
    val user: ReconnectUser,
    val device: ReconnectDevice
)

/** Student profile returned in a successful reconnection response. */
data class ReconnectUser(
    val userId: String,
    val firstName: String,
    val lastName: String,
    val gradeLevel: String?,
    val schoolId: String,
    val schoolName: String
)

/** Device record reference returned in a successful reconnection response. */
data class ReconnectDevice(
    val deviceRecordId: String
)
