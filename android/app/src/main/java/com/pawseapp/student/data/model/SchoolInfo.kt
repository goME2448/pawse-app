/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SchoolInfo.kt
 * @description Data classes for school and district API responses
 * @module student/data/model
 */
package com.pawseapp.student.data.model

import com.google.gson.annotations.SerializedName

/** Summary information for a school, including its parent district. */
data class SchoolInfo(
    @SerializedName("school_id") val id: String,
    @SerializedName("school_name") val name: String,
    @SerializedName("timezone") val timezone: String? = null,
    @SerializedName("district_id") val district: DistrictInfo?
)

/** Summary information for a district. */
data class DistrictInfo(
    @SerializedName("district_id") val id: String,
    @SerializedName("district_name") val name: String
)
