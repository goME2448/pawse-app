/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DashboardViewModel.kt
 * @description ViewModel for the main dashboard, managing policy state and countdown timer
 * @module student/ui/dashboard
 */
package com.pawseapp.student.ui.dashboard

import android.util.Log
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import android.content.Context
import com.pawseapp.student.data.model.AppState
import com.pawseapp.student.data.model.PeriodContext
import com.pawseapp.student.data.model.RestrictionStatus
import com.pawseapp.student.data.api.AnnouncementApiService
import com.pawseapp.student.data.api.AnnouncementItem
import com.pawseapp.student.data.repository.AuthRepository
import com.pawseapp.student.data.repository.PolicyRepository
import com.pawseapp.student.data.repository.HeartbeatScheduler
import com.pawseapp.student.data.repository.PolicySyncManager
import com.pawseapp.student.data.repository.TimeRepository
import com.pawseapp.student.util.ComplianceChecker
import com.pawseapp.student.util.ComplianceIssue
import dagger.hilt.android.lifecycle.HiltViewModel
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import android.text.format.DateUtils
import javax.inject.Inject

/**
 * Represents the UI state of the dashboard screen.
 */
sealed class DashboardUiState {
    /** Initial loading state while policies are being fetched. */
    data object Loading : DashboardUiState()

    /**
     * Successfully loaded state with the current app restriction status.
     *
     * @property appState The resolved app state including restriction status, period context, and countdown.
     * @property lastUpdated Formatted timestamp of the last successful policy refresh.
     */
    data class Loaded(
        val appState: AppState,
        val lastUpdated: String = ""
    ) : DashboardUiState()

    /**
     * Error state when policy fetch fails and no cached data is available.
     *
     * @property message Human-readable error description.
     */
    data class Error(val message: String) : DashboardUiState()

    /**
     * Compliance fix required — one or more device permissions are broken.
     *
     * @property issues The set of compliance issues that need to be resolved.
     */
    data class ComplianceFix(val issues: Set<ComplianceIssue>) : DashboardUiState()
}

/**
 * ViewModel for the main dashboard screen. Fetches scheduled policies from the backend,
 * resolves the current app restriction state, and maintains a 1-second countdown timer
 * for period transitions.
 *
 * Uses a cache-first strategy: cached policies are displayed immediately while a fresh
 * fetch runs in the background.
 */
@HiltViewModel
class DashboardViewModel @Inject constructor(
    @ApplicationContext private val context: Context,
    private val policyRepository: PolicyRepository,
    private val policySyncManager: PolicySyncManager,
    private val timeRepository: TimeRepository,
    private val heartbeatScheduler: HeartbeatScheduler,
    private val announcementApiService: AnnouncementApiService,
    private val authRepository: AuthRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow<DashboardUiState>(DashboardUiState.Loading)
    /** Observable UI state for the dashboard screen. */
    val uiState: StateFlow<DashboardUiState> = _uiState.asStateFlow()

    /** Whether a pull-to-refresh is in progress (keeps Loaded state visible). */
    private val _isRefreshing = MutableStateFlow(false)
    val isRefreshing: StateFlow<Boolean> = _isRefreshing.asStateFlow()

    private val timeFormatter = DateTimeFormatter.ofPattern("h:mm a")

    init {
        refresh()
        startCountdownTimer()
        observeSyncCompletions()
        refreshAnnouncements()
    }

    /**
     * Refreshes policy data by loading cached policies first for instant display,
     * then fetching fresh data from the backend API.
     */
    fun refresh() {
        viewModelScope.launch {
            _uiState.value = DashboardUiState.Loading

            // Check compliance before loading policies
            val issues = ComplianceChecker.checkCompliance(context)
            if (issues.isNotEmpty()) {
                _uiState.value = DashboardUiState.ComplianceFix(issues)
                return@launch
            }

            // Try cached first for instant display
            val cached = policyRepository.getCachedPolicies()
            if (cached != null) {
                val appState = policyRepository.getCurrentAppState(cached)
                _uiState.value = DashboardUiState.Loaded(
                    appState = appState,
                    lastUpdated = timeRepository.nowLocalTime(java.time.ZoneId.systemDefault()).format(timeFormatter)
                )
            }

            // Then fetch fresh
            policyRepository.fetchScheduledPolicies()
                .onSuccess { data ->
                    val appState = policyRepository.getCurrentAppState(data)
                    _uiState.value = DashboardUiState.Loaded(
                        appState = appState,
                        lastUpdated = timeRepository.nowLocalTime(java.time.ZoneId.systemDefault()).format(timeFormatter)
                    )

                    // Trigger enforcement update with fresh data — force bypasses dedup
                    // since the foreground service may have already synced on startup
                    policySyncManager.syncAndEnforce(force = true)

                    // Refresh announcements alongside policy data
                    refreshAnnouncements()
                }
                .onFailure { e ->
                    // Check if this failure is due to enrollment reset (admin revoked access).
                    // validateSession() calls /users/me — if 401/403, it invalidates the
                    // session and emits sessionInvalidated, routing back to onboarding.
                    if (!authRepository.validateSession()) {
                        Log.w("DashboardVM", "Session invalid (enrollment likely reset)")
                        return@launch
                    }
                    if (_uiState.value is DashboardUiState.Loading) {
                        _uiState.value = DashboardUiState.Error(
                            e.message ?: "Failed to load policies"
                        )
                    }
                }
        }
    }

    /**
     * Refreshes policy data without showing the Loading state.
     * Used by pull-to-refresh so the dashboard stays visible during refresh.
     */
    fun pullToRefresh() {
        viewModelScope.launch {
            _isRefreshing.value = true
            policyRepository.fetchScheduledPolicies()
                .onSuccess { data ->
                    val appState = policyRepository.getCurrentAppState(data)
                    _uiState.value = DashboardUiState.Loaded(
                        appState = appState,
                        lastUpdated = timeRepository.nowLocalTime(java.time.ZoneId.systemDefault()).format(timeFormatter)
                    )
                    policySyncManager.syncAndEnforce(force = true)
                    refreshAnnouncements()
                }
            _isRefreshing.value = false
        }
    }

    /**
     * Re-checks compliance issues. If all fixed, sends a heartbeat and proceeds to refresh.
     * Otherwise stays on the ComplianceFix screen with updated issues.
     */
    fun retryComplianceChecks() {
        val issues = ComplianceChecker.checkCompliance(context)
        if (issues.isEmpty()) {
            heartbeatScheduler.sendHeartbeatNow("compliance_restored")
            refresh()
        } else {
            _uiState.value = DashboardUiState.ComplianceFix(issues)
        }
    }

    /**
     * Checks compliance on every app foreground, not just when already in ComplianceFix state.
     * Catches permission revocations that happen while the app is backgrounded.
     */
    fun checkComplianceOnResume() {
        val issues = ComplianceChecker.checkCompliance(context)
        if (issues.isNotEmpty()) {
            _uiState.value = DashboardUiState.ComplianceFix(issues)
        } else if (_uiState.value is DashboardUiState.ComplianceFix) {
            heartbeatScheduler.sendHeartbeatNow("compliance_restored")
            refresh()
        }
    }

    /**
     * Observes sync completion signals from PolicySyncManager (triggered by
     * period alarms, FCM pushes, geofence transitions, etc.) and immediately
     * re-resolves the UI state from fresh cached data.
     */
    private fun observeSyncCompletions() {
        viewModelScope.launch {
            policySyncManager.syncCompleted.collect {
                Log.d("DashboardVM", "Sync completed — re-resolving UI state")
                reResolveFromCache()
            }
        }
    }

    /** Re-resolves the current app state from cached policies and updates the UI. */
    private suspend fun reResolveFromCache() {
        try {
            val current = _uiState.value
            if (current !is DashboardUiState.Loaded) return
            val cached = policyRepository.getCachedPolicies() ?: return
            val appState = policyRepository.getCurrentAppState(cached)
            _uiState.value = current.copy(appState = appState)
        } catch (e: Exception) {
            Log.e("DashboardVM", "Failed to re-resolve from cache", e)
        }
    }

    /**
     * Starts a coroutine that ticks every second to re-resolve the app state
     * from cached policies. This keeps the countdown accurate AND picks up
     * period transitions triggered by background syncs (alarms, FCM, etc.).
     */
    private fun startCountdownTimer() {
        viewModelScope.launch {
            while (true) {
                delay(1000)
                try {
                    val current = _uiState.value
                    if (current is DashboardUiState.Loaded) {
                        val cached = policyRepository.getCachedPolicies()
                        if (cached != null) {
                            val appState = policyRepository.getCurrentAppState(cached)
                            _uiState.value = current.copy(appState = appState)

                        }
                    }
                } catch (e: Exception) {
                    Log.e("DashboardVM", "Timer tick failed", e)
                }
            }
        }
    }

    /** Fetches announcements from the backend (non-blocking). */
    private fun refreshAnnouncements() {
        viewModelScope.launch {
            try {
                val response = announcementApiService.getAnnouncements()
                if (response.isSuccessful) {
                    _fetchedAnnouncements.value = response.body()?.announcements ?: emptyList()
                }
            } catch (e: Exception) {
                Log.e("DashboardVM", "Failed to fetch announcements", e)
            }
        }
    }

    // ── Notification Inbox ───────────────────────────────────────────

    private val prefs = context.getSharedPreferences("pawse_notifications", Context.MODE_PRIVATE)

    /** Whether the notification inbox bottom sheet is visible. */
    private val _showNotificationInbox = MutableStateFlow(false)
    val showNotificationInbox: StateFlow<Boolean> = _showNotificationInbox.asStateFlow()

    /** Reactive set of read notification IDs — drives recomposition for unread dots and badge. */
    private val _readIds = MutableStateFlow(
        prefs.getStringSet(READ_IDS_KEY, emptySet())?.toSet() ?: emptySet()
    )
    val readIds: StateFlow<Set<String>> = _readIds.asStateFlow()

    /** Pinned system notifications — always shown at top of inbox. */
    private val pinnedNotifications: List<InboxNotification> = listOf(
        InboxNotification(
            id = "background_tip",
            icon = "info",
            title = "Keep Pawse Running",
            body = "Keep Pawse running in the background for the best experience. This ensures your schedule stays accurate and shields activate on time.",
            isPinned = true
        )
    )

    /** Announcements fetched from the backend. */
    private val _fetchedAnnouncements = MutableStateFlow<List<AnnouncementItem>>(emptyList())

    /** All inbox notifications (pinned first, then announcements). */
    val inboxNotifications: List<InboxNotification>
        get() {
            val announcements = _fetchedAnnouncements.value.map { a ->
                val icon = if (a.senderType == "admin") "megaphone" else "chat_bubble"

                // Build subtitle with target and expiry
                val parts = mutableListOf<String>()
                a.targetLabel?.let { parts.add(it) }
                a.expiresAt?.let { iso ->
                    try {
                        val millis = Instant.parse(iso).toEpochMilli()
                        val relative = DateUtils.getRelativeTimeSpanString(
                            millis, System.currentTimeMillis(), DateUtils.DAY_IN_MILLIS
                        )
                        parts.add("Expires $relative")
                    } catch (_: Exception) { }
                }
                val subtitle = parts.joinToString(" · ")
                val fullBody = if (subtitle.isNotEmpty()) "$subtitle\n${a.body}" else a.body

                InboxNotification(
                    id = "announcement_${a.id}",
                    icon = icon,
                    title = a.senderName,
                    body = fullBody
                )
            }
            return pinnedNotifications + announcements
        }

    /** Opens the notification inbox sheet. */
    fun openNotificationInbox() { _showNotificationInbox.value = true }

    /** Closes the notification inbox sheet. */
    fun closeNotificationInbox() { _showNotificationInbox.value = false }

    /** Whether a specific notification has been read. */
    fun isNotificationRead(id: String): Boolean = _readIds.value.contains(id)

    /** Marks a single notification as read, updating both reactive state and persistence. */
    fun markNotificationAsRead(id: String) {
        val updated = _readIds.value + id
        _readIds.value = updated
        prefs.edit().putStringSet(READ_IDS_KEY, updated).apply()
    }

    /** Marks all notifications as read, updating both reactive state and persistence. */
    fun markAllNotificationsAsRead() {
        val allIDs = inboxNotifications.map { it.id }.toSet()
        _readIds.value = allIDs
        prefs.edit().putStringSet(READ_IDS_KEY, allIDs).apply()
    }

    companion object {
        private const val READ_IDS_KEY = "pawse_read_notification_ids"
    }
}

/** Model for an in-app notification displayed in the inbox. */
data class InboxNotification(
    val id: String,
    val icon: String,
    val title: String,
    val body: String,
    val isPinned: Boolean = false
)
