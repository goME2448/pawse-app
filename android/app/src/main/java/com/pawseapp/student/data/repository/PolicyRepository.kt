/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PolicyRepository.kt
 * @description Business logic for policy fetching, local caching, and period-based app state resolution
 * @module student/data/repository
 */
package com.pawseapp.student.data.repository

import com.google.gson.Gson
import com.pawseapp.student.data.api.PolicyApiService
import com.pawseapp.student.data.db.dao.CachedPolicyDao
import com.pawseapp.student.data.db.entity.CachedPolicyEntity
import com.pawseapp.student.data.model.*
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository responsible for fetching scheduled policies from the backend,
 * caching them in the local Room database, and resolving the current [AppState]
 * based on the student's scheduled policies and the current time of day.
 */
@Singleton
class PolicyRepository @Inject constructor(
    private val policyApi: PolicyApiService,
    private val cachedPolicyDao: CachedPolicyDao,
    private val gson: Gson,
    private val timeRepository: TimeRepository,
    private val geofenceManager: GeofenceManager
) {
    /**
     * Fetches scheduled policies from the backend API and caches the result locally.
     * Old cache entries (from previous days) are pruned after a successful fetch.
     *
     * @return [Result] containing [ScheduledPolicyResponse] on success.
     */
    suspend fun fetchScheduledPolicies(): Result<ScheduledPolicyResponse> {
        return try {
            val response = policyApi.getScheduledPolicies()
            if (response.isSuccessful && response.body() != null) {
                val data = response.body()!!
                // Cache the response
                val today = LocalDate.now().toString()
                val json = gson.toJson(data)
                cachedPolicyDao.insert(CachedPolicyEntity(today, json))
                cachedPolicyDao.deleteOldEntries(today)
                Result.success(data)
            } else {
                Result.failure(Exception("Failed to fetch policies: ${response.code()}"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Retrieves today's cached policy data from the local Room database.
     *
     * @return The cached [ScheduledPolicyResponse], or null if no valid cache exists for today.
     */
    suspend fun getCachedPolicies(): ScheduledPolicyResponse? {
        val today = LocalDate.now().toString()
        val cached = cachedPolicyDao.getByDate(today) ?: return null
        return try {
            gson.fromJson(cached.json, ScheduledPolicyResponse::class.java)
        } catch (e: Exception) {
            null
        }
    }

    /**
     * Returns the [ScheduledPolicy] that covers the current time, or null if
     * the student is between periods, outside school hours, or on a no-school day.
     *
     * @param policyData The scheduled policy data for the current day.
     * @return The active [ScheduledPolicy], or null if no period is active right now.
     */
    fun getCurrentPeriodPolicy(policyData: ScheduledPolicyResponse): ScheduledPolicy? {
        if (policyData.emergencyOverride == true || policyData.noSchool == true) return null

        val schoolTz = policyData.schoolHours?.timezone
            ?.let { runCatching { ZoneId.of(it) }.getOrNull() }
            ?: ZoneId.systemDefault()
        val now = if (timeRepository.isSynced) timeRepository.nowLocalTime(schoolTz) else ZonedDateTime.now(schoolTz).toLocalTime()
        val timeFormatter = DateTimeFormatter.ofPattern("HH:mm")

        for (policy in policyData.scheduledPolicies) {
            val start = LocalTime.parse(policy.startTime, timeFormatter)
            val end = LocalTime.parse(policy.endTime, timeFormatter)
            if (!now.isBefore(start) && now.isBefore(end)) {
                return policy
            }
        }
        return null
    }

    /**
     * Resolves the current [AppState] by evaluating the given policy data against
     * the current time. Handles emergency overrides, no-school days, active periods,
     * implicit passing time between periods, and outside-school-hours fallback.
     *
     * @param policyData The scheduled policy data for the current day.
     * @return The resolved [AppState] representing the student's current restriction status.
     */
    fun getCurrentAppState(policyData: ScheduledPolicyResponse): AppState {
        // Emergency override
        if (policyData.emergencyOverride == true) {
            return AppState(
                restrictionStatus = RestrictionStatus.ALLOWED,
                periodContext = PeriodContext.EMERGENCY_OVERRIDE,
                currentPeriodName = null,
                className = null,
                endTime = null,
                remainingSeconds = 0,
                isNoSchool = false,
                emergencyOverride = true
            )
        }

        // No school
        if (policyData.noSchool == true) {
            return AppState(
                restrictionStatus = RestrictionStatus.ALLOWED,
                periodContext = PeriodContext.OUTSIDE_SCHOOL_HOURS,
                currentPeriodName = null,
                className = null,
                endTime = null,
                remainingSeconds = 0,
                isNoSchool = true,
                emergencyOverride = false
            )
        }

        // Off-campus: shields down
        if (geofenceManager.isGeofenceConfigured && geofenceManager.isOnCampus == false) {
            return AppState(
                restrictionStatus = RestrictionStatus.ALLOWED,
                periodContext = PeriodContext.OFF_CAMPUS,
                currentPeriodName = "Off Campus",
                className = null,
                endTime = null,
                remainingSeconds = 0,
                isNoSchool = false,
                emergencyOverride = false
            )
        }

        // Use school timezone + trusted time so students can't bypass restrictions by changing device clock
        val schoolTz = policyData.schoolHours?.timezone
            ?.let { runCatching { ZoneId.of(it) }.getOrNull() }
            ?: ZoneId.systemDefault()
        val now = if (timeRepository.isSynced) timeRepository.nowLocalTime(schoolTz) else ZonedDateTime.now(schoolTz).toLocalTime()
        val timeFormatter = DateTimeFormatter.ofPattern("HH:mm")
        val displayFormatter = DateTimeFormatter.ofPattern("h:mm a")

        // Find the current period
        for (policy in policyData.scheduledPolicies) {
            val start = LocalTime.parse(policy.startTime, timeFormatter)
            val end = LocalTime.parse(policy.endTime, timeFormatter)

            if (!now.isBefore(start) && now.isBefore(end)) {
                val remainingSeconds = now.until(end, ChronoUnit.SECONDS)
                val totalSeconds = start.until(end, ChronoUnit.SECONDS)
                val status = when {
                    policy.exceptionApplied == true -> RestrictionStatus.EXCEPTION
                    policy.isRestricted -> RestrictionStatus.RESTRICTED
                    else -> RestrictionStatus.ALLOWED
                }
                val context = when (policy.periodType) {
                    "lunch" -> PeriodContext.LUNCH
                    "passing" -> PeriodContext.PASSING_TIME
                    else -> PeriodContext.CLASS_PERIOD
                }

                return AppState(
                    restrictionStatus = status,
                    periodContext = context,
                    currentPeriodName = policy.periodName,
                    className = policy.className,
                    endTime = end.format(displayFormatter),
                    remainingSeconds = remainingSeconds,
                    totalSeconds = totalSeconds,
                    isNoSchool = false,
                    emergencyOverride = false
                )
            }
        }

        // Check if we're in a passing period (between two scheduled periods)
        val sortedPolicies = policyData.scheduledPolicies.sortedBy { it.startTime }
        for (i in 0 until sortedPolicies.size - 1) {
            val currentEnd = LocalTime.parse(sortedPolicies[i].endTime, timeFormatter)
            val nextStart = LocalTime.parse(sortedPolicies[i + 1].startTime, timeFormatter)
            if (!now.isBefore(currentEnd) && now.isBefore(nextStart)) {
                val remainingSeconds = now.until(nextStart, ChronoUnit.SECONDS)
                val totalSeconds = currentEnd.until(nextStart, ChronoUnit.SECONDS)
                return AppState(
                    restrictionStatus = RestrictionStatus.ALLOWED,
                    periodContext = PeriodContext.PASSING_TIME,
                    currentPeriodName = "Passing Time",
                    className = null,
                    endTime = nextStart.format(displayFormatter),
                    remainingSeconds = remainingSeconds,
                    totalSeconds = totalSeconds,
                    isNoSchool = false,
                    emergencyOverride = false
                )
            }
        }

        // Outside school hours
        return AppState(
            restrictionStatus = RestrictionStatus.ALLOWED,
            periodContext = PeriodContext.OUTSIDE_SCHOOL_HOURS,
            currentPeriodName = null,
            className = null,
            endTime = null,
            remainingSeconds = 0,
            isNoSchool = false,
            emergencyOverride = false
        )
    }
}
