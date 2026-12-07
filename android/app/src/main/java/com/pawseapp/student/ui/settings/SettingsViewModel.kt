/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SettingsViewModel.kt
 * @description ViewModel for the settings screen, managing user profile and geofence map state
 * @module student/ui/settings
 */
package com.pawseapp.student.ui.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.pawseapp.student.data.model.GeoJSONGeometry
import com.pawseapp.student.data.model.UserProfile
import com.pawseapp.student.data.repository.PolicyRepository
import com.pawseapp.student.data.repository.UserRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import javax.inject.Inject

/**
 * ViewModel for the settings screen. Loads the student's user profile using a
 * cache-first strategy and provides geofence boundary + school hours state
 * for the campus map section.
 */
@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val userRepository: UserRepository,
    private val policyRepository: PolicyRepository
) : ViewModel() {

    private val _profile = MutableStateFlow<UserProfile?>(null)
    /** Observable user profile state, null while loading. */
    val profile: StateFlow<UserProfile?> = _profile.asStateFlow()

    private val _geoBoundary = MutableStateFlow<GeoJSONGeometry?>(null)
    /** The school's geofence boundary, or null if not available. */
    val geoBoundary: StateFlow<GeoJSONGeometry?> = _geoBoundary.asStateFlow()

    private val _isWithinSchoolHours = MutableStateFlow(false)
    /** Whether the current time is within school operating hours. */
    val isWithinSchoolHours: StateFlow<Boolean> = _isWithinSchoolHours.asStateFlow()

    init {
        // Show cached profile immediately
        _profile.value = userRepository.getCachedProfile()

        // Fetch fresh profile
        viewModelScope.launch {
            userRepository.fetchProfile()
                .onSuccess { _profile.value = it }
        }

        // Load geofence + school hours from cached policies
        viewModelScope.launch {
            val cached = policyRepository.getCachedPolicies() ?: return@launch

            _geoBoundary.value = cached.geoBoundary

            val schoolHours = cached.schoolHours ?: return@launch
            val tz = runCatching { ZoneId.of(schoolHours.timezone) }.getOrNull()
                ?: ZoneId.systemDefault()
            val now = ZonedDateTime.now(tz).toLocalTime()
            val formatter = DateTimeFormatter.ofPattern("HH:mm")
            val start = LocalTime.parse(schoolHours.start, formatter)
            val end = LocalTime.parse(schoolHours.end, formatter)
            _isWithinSchoolHours.value = !now.isBefore(start) && now.isBefore(end)
        }
    }
}
