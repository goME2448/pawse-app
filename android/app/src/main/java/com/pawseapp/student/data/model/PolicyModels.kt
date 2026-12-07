/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PolicyModels.kt
 * @description Data classes for the scheduled policy API response, including rules, exceptions, school hours, and geo-boundary
 * @module student/data/model
 */
package com.pawseapp.student.data.model

import com.google.gson.annotations.SerializedName

/**
 * Top-level response from GET /api/policy/scheduled.
 * Backend returns this directly (no wrapper).
 */
data class ScheduledPolicyResponse(
    @SerializedName("scheduled_policies") val scheduledPolicies: List<ScheduledPolicy>,
    @SerializedName("active_exception") val activeException: ActiveException?,
    @SerializedName("emergency_override") val emergencyOverride: Boolean?,
    @SerializedName("school_hours") val schoolHours: SchoolHours?,
    @SerializedName("date") val date: String?,
    @SerializedName("no_school") val noSchool: Boolean?,
    @SerializedName("geo_boundary") val geoBoundary: GeoJSONGeometry?
)

/** A single period's policy entry with restriction rules and timing. */
data class ScheduledPolicy(
    @SerializedName("period_id") val periodId: String,
    @SerializedName("period_name") val periodName: String,
    @SerializedName("period_type") val periodType: String,
    @SerializedName("start_time") val startTime: String,
    @SerializedName("end_time") val endTime: String,
    @SerializedName("is_restricted") val isRestricted: Boolean,
    @SerializedName("policy_name") val policyName: String?,
    @SerializedName("final_rules") val finalRules: FinalRules?,
    @SerializedName("class_name") val className: String?,
    @SerializedName("exception_applied") val exceptionApplied: Boolean?
)

/** Resolved block/allow rule sets for a period after merging policy, accommodations, and exceptions. */
data class FinalRules(
    @SerializedName("block") val block: RuleSet?,
    @SerializedName("allow") val allow: RuleSet?
)

/** A set of app and category identifiers for block or allow rules. */
data class RuleSet(
    @SerializedName("categoryKeys") val categoryKeys: List<String>?,
    @SerializedName("appKeys") val appKeys: List<String>?
)

/** An active teacher-granted exception that temporarily overrides policy restrictions. */
data class ActiveException(
    @SerializedName("type") val type: String?,
    @SerializedName("reason") val reason: String?,
    @SerializedName("expires_at") val expiresAt: String?,
    @SerializedName("rules") val rules: FinalRules?
)

/** School operating hours with timezone for determining in-school vs. out-of-school state. */
data class SchoolHours(
    @SerializedName("start") val start: String,
    @SerializedName("end") val end: String,
    @SerializedName("timezone") val timezone: String
)

/** GeoJSON geometry object representing the school's geographic boundary for geofencing. */
data class GeoJSONGeometry(
    @SerializedName("type") val type: String,
    @SerializedName("coordinates") val coordinates: List<Any>
)
