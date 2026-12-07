/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AnnouncementApiService.kt
 * @description Retrofit interface for announcement endpoints
 * @module student/data/api
 */
package com.pawseapp.student.data.api

import com.google.gson.annotations.SerializedName
import retrofit2.Response
import retrofit2.http.GET

/** Response wrapper for GET /api/announcements. */
data class AnnouncementsResponse(
    val announcements: List<AnnouncementItem>
)

/** A single announcement from a teacher or admin. */
data class AnnouncementItem(
    @SerializedName("_id") val id: String,
    @SerializedName("sender_name") val senderName: String,
    @SerializedName("sender_type") val senderType: String,
    val body: String,
    @SerializedName("target_type") val targetType: String,
    @SerializedName("target_label") val targetLabel: String? = null,
    @SerializedName("expires_at") val expiresAt: String? = null,
    val createdAt: String
)

/**
 * Retrofit service interface for announcement endpoints.
 * Returns active announcements for the authenticated student.
 */
interface AnnouncementApiService {

    /**
     * Fetches non-expired announcements matching the student's school, classes, or grade.
     *
     * @return Response containing the announcements list.
     */
    @GET("api/announcements")
    suspend fun getAnnouncements(): Response<AnnouncementsResponse>
}
