/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ScheduleViewModel.kt
 * @description ViewModel for the daily schedule screen, fetching and exposing period data
 * @module student/ui/schedule
 */
package com.pawseapp.student.ui.schedule

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.pawseapp.student.data.model.PeriodInfo
import com.pawseapp.student.data.repository.ScheduleRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Represents the UI state of the schedule screen.
 */
sealed class ScheduleUiState {
    /** Loading state while fetching the daily schedule. */
    data object Loading : ScheduleUiState()

    /**
     * Successfully loaded state with the list of today's periods.
     *
     * @property periods Ordered list of periods for the current school day.
     */
    data class Loaded(
        val periods: List<PeriodInfo>,
        val schoolTimezone: String? = null
    ) : ScheduleUiState()

    /**
     * Error state when the schedule fetch fails.
     *
     * @property message Human-readable error description.
     */
    data class Error(val message: String) : ScheduleUiState()
}

/**
 * ViewModel for the daily schedule screen. Fetches the student's period schedule
 * from the [ScheduleRepository] and exposes it as observable UI state.
 */
@HiltViewModel
class ScheduleViewModel @Inject constructor(
    private val scheduleRepository: ScheduleRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow<ScheduleUiState>(ScheduleUiState.Loading)
    /** Observable UI state for the schedule screen. */
    val uiState: StateFlow<ScheduleUiState> = _uiState.asStateFlow()

    init {
        refresh()
    }

    /**
     * Fetches the daily schedule from the repository and updates the UI state.
     */
    fun refresh() {
        viewModelScope.launch {
            _uiState.value = ScheduleUiState.Loading
            scheduleRepository.fetchDailySchedule()
                .onSuccess { result ->
                    _uiState.value = ScheduleUiState.Loaded(
                        periods = result.periods,
                        schoolTimezone = result.schoolTimezone
                    )
                }
                .onFailure { e ->
                    _uiState.value = ScheduleUiState.Error(e.message ?: "Failed to load schedule")
                }
        }
    }
}
