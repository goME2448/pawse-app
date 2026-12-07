/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DashboardViewModel.swift
 * @description ViewModel managing dashboard state, compliance checks,
 *              policy sync, and Live Activities integration.
 * @module Features/Dashboard/ViewModel
 */

import Foundation
import Combine
import SwiftUI
import FamilyControls
import DeviceActivity
import ManagedSettings
import ActivityKit
import WidgetKit

// MARK: - Models

/// A notification displayed in the in-app notification inbox.
struct InboxNotification: Identifiable {
    /// Stable identifier used for read-state persistence.
    let id: String
    /// SF Symbol name for the notification icon.
    let icon: String
    /// Tint color for the icon.
    let iconColor: Color
    /// Short headline.
    let title: String
    /// Longer descriptive text.
    let body: String
    /// Whether this is a pinned system notification (always shown at top).
    let isPinned: Bool

    init(id: String, icon: String, iconColor: Color, title: String, body: String, isPinned: Bool = false) {
        self.id = id
        self.icon = icon
        self.iconColor = iconColor
        self.title = title
        self.body = body
        self.isPinned = isPinned
    }
}

// MARK: - Enums

/// Issues that prevent proper policy enforcement and require user action.
///
/// The compliance system monitors various device states that are required for
/// the app to function correctly. When any of these conditions are violated,
/// the user is shown the ComplianceCheckView with instructions to resolve.
enum ComplianceIssue: Hashable {
    /// FamilyControls authorization was revoked in Settings
    case screenTimeDisabled
    /// Screen Time Restrictions toggle is OFF in Settings → Pawse
    case screenTimeRestrictionsOff
    /// Unable to verify trusted device time from server
    case timeSyncFailed
    /// User manually removed app restrictions during a restricted period
    case shieldsRemoved
    /// Location permission was downgraded from "Always" to "When In Use" or less
    case locationDowngraded
}

/// Possible states for the dashboard view.
///
/// The dashboard transitions between these states based on loading progress,
/// compliance checks, and sync results.
enum ViewState: Equatable {
    /// Initial loading state while fetching policy data
    case loading
    /// Successfully loaded with current period and restriction data
    case loaded(data: AppState)
    /// Compliance issues detected that must be resolved
    case awaitingComplianceFix(issues: Set<ComplianceIssue>)
    /// Failed to load data, showing error message
    case error(message: String)

    static func == (lhs: ViewState, rhs: ViewState) -> Bool {
        switch (lhs, rhs) {
        case (.loading, .loading): return true
        case (.loaded(let d1), .loaded(let d2)): return d1 == d2
        case (.awaitingComplianceFix(let i1), .awaitingComplianceFix(let i2)): return i1 == i2
        case (.error(let m1), .error(let m2)): return m1 == m2
        default: return false
        }
    }
}

// MARK: - DashboardViewModel

/// ViewModel managing dashboard state, compliance monitoring, and policy sync.
///
/// DashboardViewModel is the central coordinator for the main app experience:
/// - Fetches and processes scheduled policies from the backend
/// - Monitors compliance state (Screen Time, restrictions, time sync)
/// - Updates UI with current period information and countdown
/// - Manages Live Activity and widget data updates
/// - Handles geofence status changes for location-based policies
///
/// The ViewModel observes multiple notification types to react to:
/// - Policy updates from background sync
/// - Screen Time permission changes
/// - Geofence entry/exit events
/// - App activation for compliance re-verification
@MainActor
class DashboardViewModel: ObservableObject {
    /// API service for backend communication
    private let apiService: APIServiceProtocol
    /// Service for managing Screen Time restrictions
    let restrictionService: RestrictionServiceProtocol
    /// Storage for Combine subscriptions
    private var cancellables = Set<AnyCancellable>()

    /// Current view state (loading, loaded, error, compliance fix)
    @Published var viewState: ViewState = .loading
    /// Formatted time remaining in current period (e.g., "5m 30s")
    @Published var remainingTimeString: String = ""

    /// Whether the notification inbox sheet is presented
    @Published var showNotificationInbox: Bool = false

    /// Announcements fetched from the backend
    @Published private var fetchedAnnouncements: [AnnouncementItem] = []

    // MARK: - Goldie Expression Customization

    /// All available Goldie expressions for cycling
    private static let allExpressions = [
        "GoldieHappy", "GoldieWink", "GoldieSkeptic", "GoldieSleuth",
        "GoldieNervous", "GoldieScared", "GoldieGrumpy", "GoldieSleepy",
        "GoldieSerious", "GoldieSurprise", "GoldieStick"
    ]

    /// Triggers bounce animation on Goldie when tapped
    @Published var goldieBounce: Bool = false

    /// Returns the Goldie expression for the current status, checking for a
    /// user override first, then falling back to the AppState default.
    func goldieExpression(for state: AppState) -> String {
        let key = "goldie_\(state.status.storageKey)"
        if let override = UserDefaults.standard.string(forKey: key) {
            return override
        }
        return state.statusIconName
    }

    /// Cycles to the next Goldie expression for the current status and persists it.
    func cycleGoldieExpression(for state: AppState) {
        let current = goldieExpression(for: state)
        let expressions = Self.allExpressions
        let currentIndex = expressions.firstIndex(of: current) ?? 0
        let nextIndex = (currentIndex + 1) % expressions.count
        let next = expressions[nextIndex]

        let key = "goldie_\(state.status.storageKey)"
        UserDefaults.standard.set(next, forKey: key)

        // Trigger bounce animation
        goldieBounce = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
            self?.goldieBounce = false
        }

        // Re-publish so the view updates
        objectWillChange.send()
    }

    /// Timer for updating remaining time display
    private var updateTimer: Timer?

    /// Tracks whether the initial sync has completed.
    private var hasCompletedInitialSync = false

    /// Convenience accessor for the current AppState when loaded
    private var currentAppState: AppState? {
        if case .loaded(let data) = viewState {
            return data
        }
        return nil
    }
    
    // MARK: - Initializer

    /// Creates a new DashboardViewModel.
    ///
    /// Sets up notification observers for policy updates, Screen Time changes,
    /// geofence events, and app activation. Triggers initial policy sync.
    ///
    /// - Parameters:
    ///   - apiService: Service for API communication
    ///   - restrictionService: Service for Screen Time restriction management
    init(apiService: APIServiceProtocol, restrictionService: RestrictionServiceProtocol) {
        self.apiService = apiService
        self.restrictionService = restrictionService
        print("DashboardViewModel initialized with \(apiService.self) and \(restrictionService.self)")
        Task {
            await forceFullSync()
        }
        
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handlePolicyDidUpdate(notification:)),
            name: .policyDidUpdate,
            object: nil
        )
        
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleForcePolicySync),
            name: .forcePolicySync,
            object: nil
        )
        
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(verifyCurrentCompliance),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleScreenTimeRevoked),
            name: .screenTimePermissionRevoked,
            object: nil
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleScreenTimeRestored),
            name: .screenTimePermissionRestored,
            object: nil
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleGeofenceStatusChanged),
            name: .geofenceStatusChanged,
            object: nil
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleLocationPermissionDowngraded),
            name: .locationPermissionDowngraded,
            object: nil
        )

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleLocationPermissionRestored),
            name: .locationPermissionRestored,
            object: nil
        )

        // Stop the 1-second countdown timer when backgrounded to save battery.
        // The timer is only needed for the visible countdown UI — no point running
        // it when the screen isn't showing. Restart on foreground.
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleDidEnterBackground),
            name: UIApplication.didEnterBackgroundNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleWillEnterForeground),
            name: UIApplication.willEnterForegroundNotification,
            object: nil
        )

        // NOTE: Authorization status changes are observed by AppDelegate's Combine observer.
        // We don't duplicate that observer here to avoid race conditions and double escalation.
        // DashboardViewModel listens for .screenTimePermissionRevoked/.screenTimePermissionRestored notifications instead.
    }

    // MARK: - Geofence Status Handler

    /// Handles geofence entry/exit notifications.
    /// Triggers a full sync to re-evaluate policies based on new location status.
    @objc private func handleGeofenceStatusChanged(_ notification: Notification) {
        guard let isOnCampus = notification.userInfo?["isOnCampus"] as? Bool else { return }
        print("DashboardViewModel: Geofence status changed - isOnCampus: \(isOnCampus)")

        if !isOnCampus {
            // Fast path: immediately update Live Activity for off-campus
            // This ensures the LA updates even if forceFullSync() hits a compliance check
            let now = TimeService.shared.now
            let placeholderEnd = now.addingTimeInterval(60 * 60)

            if LiveActivityManager.shared.isActivityActive {
                Task {
                    await LiveActivityManager.shared.updateActivity(
                        periodName: "Off Campus",
                        periodNumber: nil,
                        teacherName: nil,
                        startTime: now,
                        endTime: placeholderEnd,
                        isRestricted: false,
                        policyName: nil,
                        activeException: nil,
                        isOffCampus: true
                    )
                }
            }
        }

        // Skip re-sync if initial sync hasn't completed yet — we're already syncing
        guard hasCompletedInitialSync else {
            print("DashboardViewModel: Skipping geofence-triggered sync — initial sync still in progress.")
            return
        }

        // Full sync to re-evaluate policies based on new location
        Task {
            await forceFullSync()
        }
    }

    deinit {
        updateTimer?.invalidate()
        NotificationCenter.default.removeObserver(self)
        print("DashboardViewModel deinit")
    }
    
    /// Handles policy update notifications from background sync.
    /// Processes the new scheduled policies and updates the UI.
    @objc private func handlePolicyDidUpdate(notification: Notification) {
        print("DashboardViewModel: Received .policyDidUpdate notification.")

        // Handle new scheduled policies format
        if let scheduledPolicies = notification.userInfo?["scheduledPolicies"] as? ScheduledPolicyResponse {
            print("DashboardViewModel: Processing scheduled policies from notification.")
            let processedAppState = processScheduledPolicies(scheduledPolicies)
            viewState = .loaded(data: processedAppState)

            updateRemainingTimeUI(appState: processedAppState)
            startTimerIfNeeded(appState: processedAppState)
            updateLiveActivity(appState: processedAppState, response: scheduledPolicies)
            return
        }

        print("DashboardViewModel: Notification did not contain valid policy data. Ignoring.")
    }
    
    /// Verifies all compliance requirements on app activation.
    ///
    /// Checks:
    /// - Screen Time authorization status
    /// - Screen Time Restrictions toggle
    /// - Active shields during restricted periods
    /// - Time sync status
    ///
    /// Starts escalation for any violations and shows compliance fix screen.
    @objc func verifyCurrentCompliance() {
        print("DashboardViewModel: Verifying compliance on app activation.")

        // Don't run during initial sync — forceFullSync() handles its own compliance checks.
        // Running concurrently causes the dashboard to flash between .loaded and .awaitingComplianceFix
        // because TimeService.isSynced is false on cold start and the check detects a false positive.
        guard hasCompletedInitialSync else {
            print("DashboardViewModel: Skipping compliance check — initial sync still in progress.")
            return
        }

        // We only run this check if the view is already loaded.
        // This prevents it from interfering with the initial .loading state.
        guard case .loaded = viewState else { return }

        Task {
            // Brief yield to let AuthorizationCenter settle after activation.
            // 100ms is sufficient — the previous 500ms was overly conservative.
            try? await Task.sleep(nanoseconds: 100_000_000) // 100ms

            // Re-verify we're still in loaded state (user may have triggered something else)
            guard case .loaded = self.viewState else { return }

            await self.performComplianceCheck()
        }
    }

    /// Performs the actual compliance checks after stabilization delay.
    private func performComplianceCheck() async {
        var issues: Set<ComplianceIssue> = []

        // Check Screen Time permission (authorization)
        // Re-read after stabilization delay to avoid stale values
        var authStatus = restrictionService.currentAuthorizationStatus
        print("DashboardViewModel: Current authorization status: \(authStatus)")

        // If setup was completed but auth says not approved, re-read once.
        // AuthorizationCenter occasionally returns stale values immediately
        // after activation, but a synchronous re-read is sufficient.
        let setupCompleted = UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey)
        if authStatus != .approved && setupCompleted {
            print("DashboardViewModel: Auth not approved but setup complete - re-reading...")
            authStatus = restrictionService.currentAuthorizationStatus
            print("DashboardViewModel: Re-read auth status: \(authStatus)")
        }

        if authStatus != .approved {
            print("DashboardViewModel: Compliance check FAILED. Screen Time is not approved.")
            issues.insert(.screenTimeDisabled)
            // NOTE: Escalation and heartbeat are handled by AppDelegate's Combine observer
            // (the authoritative detection path). We only update the UI here.
        }

        // Check if Screen Time Restrictions toggle is enabled (Settings → Pawse → Screen Time Restrictions)
        // This catches the case where authorization is granted but the user turned off the toggle
        let restrictionsEnabled = restrictionService.verifyScreenTimeRestrictionsEnabled()
        print("DashboardViewModel: Screen Time Restrictions toggle enabled: \(restrictionsEnabled)")
        if authStatus == .approved && !restrictionsEnabled {
            print("DashboardViewModel: Compliance check FAILED. Screen Time Restrictions toggle is OFF!")
            issues.insert(.screenTimeRestrictionsOff)
        }

        // Check if shields were manually removed during a restricted period.
        // Skip this entirely if Screen Time is already revoked — attempting shield recovery
        // when auth is revoked hammers ManagedSettingsStore and causes iOS to rate-limit
        // the Screen Time daemon, making the Settings toggle unresponsive.
        guard !issues.contains(.screenTimeDisabled) else {
            // Screen Time is off — skip all shield/VPN checks and show the compliance screen
            self.viewState = .awaitingComplianceFix(issues: issues)
            return
        }

        let shouldHaveShields = shouldHaveActiveShields()
        var hasShields = restrictionService.hasActiveShields
        print("DashboardViewModel: Shield check - shouldHaveShields: \(shouldHaveShields), hasShields: \(hasShields), state: \(restrictionService.shieldStateDescription)")

        if shouldHaveShields && !hasShields {
            // Attempt automatic recovery before flagging compliance issue.
            // This handles cases where PawseMonitor failed to apply shields
            // (e.g., DeviceActivity schedule race condition at period boundary).
            print("DashboardViewModel: Shields missing — attempting automatic recovery...")
            let recovered = PolicyEngine.attemptShieldRecovery()

            if recovered {
                // Re-read shield state after recovery attempt
                hasShields = restrictionService.hasActiveShields
                print("DashboardViewModel: Shield recovery attempted. hasShields after: \(hasShields)")
            }

            if !hasShields {
                print("DashboardViewModel: Compliance check FAILED. Shields could not be recovered!")
                issues.insert(.shieldsRemoved)
            } else {
                print("DashboardViewModel: Shield recovery SUCCEEDED. Continuing normally.")
            }
        }

        // Check time sync status - if time hasn't been synced recently, it's suspicious
        if !TimeService.shared.isSynced || !TimeService.shared.isTimeRecent {
            print("DashboardViewModel: Compliance check WARNING. Time sync is stale or failed.")
            // Retry sync inline so the result is included in the compliance decision below
            await TimeService.shared.syncTime()
            if !TimeService.shared.isSynced {
                print("DashboardViewModel: Compliance check FAILED. Cannot verify trusted time.")
                issues.insert(.timeSyncFailed)
            }
        }

        // Only show the compliance fix screen for ACTIONABLE issues that the student can fix.
        // timeSyncFailed is transient (network/server issue) — it retries automatically on next sync.
        // Showing the blocking "Action Required" screen for it causes the dashboard to flash
        // between normal and compliance views when the time sync is briefly unavailable.
        let actionableIssues = issues.filter { $0 != .timeSyncFailed }

        if !actionableIssues.isEmpty {
            self.viewState = .awaitingComplianceFix(issues: actionableIssues)
        } else {
            print("DashboardViewModel: Compliance check PASSED.")

            // If the user was on the compliance fix screen and has now resolved all issues,
            // send a single heartbeat to update the backend and return to the dashboard.
            // AppDelegate's Combine observer handles escalation cancellation for the live case,
            // but this covers the force-quit→relaunch scenario where the observer never saw the change.
            if case .awaitingComplianceFix = viewState {
                ComplianceEscalationManager.shared.cancelEscalation(apiService: apiService)
                await HeartbeatScheduler.shared.sendHeartbeatNow(reason: "compliance_restored")
                await forceFullSync()
            }
        }
    }

    /// Checks if the device is currently off-campus based on geofence status.
    ///
    /// - Returns: `true` if the device is confirmed off-campus, `false` otherwise.
    ///   Returns `false` if no geofence is configured or location is unknown (conservative approach).
    private func isDeviceOffCampus() -> Bool {
        let geofenceManager = GeofenceManager.shared

        // If no geofence is configured, assume on-campus
        guard geofenceManager.isGeofenceConfigured else {
            return false
        }

        // If we have a definitive status, use it
        if let isOnCampus = geofenceManager.isOnCampus {
            return !isOnCampus
        }

        // No location yet - assume on-campus (conservative approach)
        return false
    }

    /// Determines if the device should currently have active shields.
    ///
    /// Used to detect if the user manually removed restrictions during a restricted period.
    /// Returns `false` if there's an active bypass, the device is off-campus, or
    /// we're not in a restricted period.
    ///
    /// - Returns: `true` if shields should be active, `false` otherwise
    private func shouldHaveActiveShields() -> Bool {
        guard let response = PolicyEngine.loadScheduledPolicies(),
              let timezone = response.schoolHours.timezoneObject else {
            return false
        }

        // If there's a bypass active, we shouldn't have shields
        if response.shouldBypassAllRestrictions {
            return false
        }

        // If off-campus, we shouldn't have shields
        if isDeviceOffCampus() {
            return false
        }

        let now = TimeService.shared.now

        // Check if any restricted period is currently active
        return response.scheduledPolicies.contains { policy in
            guard policy.shouldApplyRestrictions,
                  let start = policy.startDate(on: response.date, timezone: timezone),
                  let end = policy.endDate(on: response.date, timezone: timezone) else {
                return false
            }
            return start <= now && end > now
        }
    }

    
    // MARK: - Syncing Logic

    /// Performs a complete policy sync and UI refresh.
    ///
    /// This is the main entry point for:
    /// - Initial app load
    /// - Pull-to-refresh
    /// - Post-compliance fix
    /// - Geofence status changes
    ///
    /// The sync process:
    /// 1. Syncs trusted time from server
    /// 2. Checks compliance requirements
    /// 3. Fetches scheduled policies via PolicySynchronizer
    /// 4. Processes policies into AppState
    /// 5. Updates Live Activity and widgets
    func forceFullSync() async {
        defer { hasCompletedInitialSync = true }

        // ── Fast-path: check Screen Time auth BEFORE showing any cached data ──
        // If Screen Time was revoked while the app was backgrounded/killed,
        // show the compliance fix screen immediately — don't flash the normal dashboard.
        let quickAuthStatus = restrictionService.currentAuthorizationStatus
        let setupCompleted = UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey)
        if quickAuthStatus != .approved && setupCompleted {
            // Brief stabilization — AuthorizationCenter can lag on activation
            try? await Task.sleep(nanoseconds: 300_000_000) // 300ms
            let confirmedAuth = restrictionService.currentAuthorizationStatus
            if confirmedAuth != .approved {
                print("DashboardViewModel: Fast-path — Screen Time revoked, showing compliance fix immediately")
                viewState = .awaitingComplianceFix(issues: [.screenTimeDisabled])
                // Do NOT call performSync() here — it triggers PolicyEngine.processScheduledPolicies()
                // which calls DeviceActivityCenter.startMonitoring(), and calling that when auth is
                // revoked causes iOS to show the "Pawse would like to access Screen Time" system prompt.
                // The sync will run naturally when the student re-enables Screen Time and forceFullSync re-runs.
                return
            }
        }

        // ── Step 1: Show cached data or loading state ──
        if case .loaded = viewState {
            // Already showing data — refresh silently
        } else if let cached = PolicyEngine.loadScheduledPolicies() {
            let cachedState = processScheduledPolicies(cached)
            viewState = .loaded(data: cachedState)
            updateRemainingTimeUI(appState: cachedState)
            startTimerIfNeeded(appState: cachedState)
            print("DashboardViewModel: Displayed cached schedule instantly. Syncing in background...")
        } else {
            viewState = .loading
        }

        // ── Step 2: Fetch data FIRST — this is what the user needs to see ──
        // Time sync + policy fetch run in parallel. No compliance checks block
        // this step — compliance is evaluated AFTER data is displayed.
        async let timeSyncTask: Void = TimeService.shared.syncTime()
        async let policyTask = PolicySynchronizer.shared.performSync()

        await timeSyncTask

        do {
            let scheduledPolicies = try await policyTask

            print("DashboardViewModel: Sync complete. Processing \(scheduledPolicies.scheduledPolicies.count) periods for UI.")

            let processedAppState = processScheduledPolicies(scheduledPolicies)
            viewState = .loaded(data: processedAppState)

            updateRemainingTimeUI(appState: processedAppState)
            startTimerIfNeeded(appState: processedAppState)
            updateLiveActivity(appState: processedAppState, response: scheduledPolicies)

            Task { [weak self] in
                await self?.refreshAnnouncements()
            }

        } catch {
            if case .loaded = viewState {
                print("DashboardViewModel: Network sync failed but cached data is displayed. Error: \(error.localizedDescription)")
            } else {
                handleFetchError(error)
            }
            // Even if sync fails, still run compliance checks below
        }

        // ── Step 3: Compliance checks AFTER data is loaded ──
        await performComplianceCheck()
    }

    /// Lightweight refresh for pull-to-refresh. Fetches fresh data from network
    /// but only re-schedules DeviceActivity if policies actually changed.
    /// Avoids 7-12 redundant daemon calls that strain Screen Time.
    func pullToRefresh() async {
        print("DashboardViewModel: Pull-to-refresh (lightweight sync)")

        async let timeSyncTask: Void = TimeService.shared.syncTime()

        // force: false → PolicyEngine skips daemon work if policies are unchanged
        async let policyTask = PolicySynchronizer.shared.performSync(force: false)

        await timeSyncTask

        do {
            let scheduledPolicies = try await policyTask
            let processedAppState = processScheduledPolicies(scheduledPolicies)
            viewState = .loaded(data: processedAppState)
            updateRemainingTimeUI(appState: processedAppState)
            startTimerIfNeeded(appState: processedAppState)
            updateLiveActivity(appState: processedAppState, response: scheduledPolicies)
            print("DashboardViewModel: Pull-to-refresh complete")
        } catch {
            print("DashboardViewModel: Pull-to-refresh failed: \(error.localizedDescription)")
        }
    }

    /// Fetches announcements from the backend and updates the local list.
    private func refreshAnnouncements() async {
        do {
            let response = try await apiService.fetchAnnouncements()
            self.fetchedAnnouncements = response.announcements
        } catch {
            print("DashboardViewModel: Failed to fetch announcements: \(error.localizedDescription)")
        }
    }
    
    // MARK: - State Processing

    /// Translates ScheduledPolicyResponse into AppState for the UI.
    ///
    /// Processing priority:
    /// 1. Off-campus status (highest priority bypass)
    /// 2. Bypass conditions (emergency, no school, allow_all exception)
    /// 3. Active period lookup
    /// 4. School hours check
    ///
    /// - Parameter response: The scheduled policy response from backend
    /// - Returns: AppState with status, context, timing, and allowed apps
    private func processScheduledPolicies(_ response: ScheduledPolicyResponse) -> AppState {
        let now = TimeService.shared.now
        let timezone = response.schoolHours.timezoneObject ?? .current

        // Check for off-campus status first (highest priority bypass)
        let isOffCampus = isDeviceOffCampus()
        if isOffCampus {
            return AppState(
                status: .allowed,
                context: .offCampus,
                periodStartTime: nil,
                periodEndTime: nil,
                allowedApps: [],
                lastSyncTime: now,
                schoolTimezone: response.schoolHours.timezone
            )
        }

        // Check for emergency override first (highest priority visual state)
        if response.emergencyOverride {
            return AppState(
                status: .allowed,
                context: .emergencyOverride,
                periodStartTime: nil,
                periodEndTime: nil,
                allowedApps: [],
                lastSyncTime: now,
                schoolTimezone: response.schoolHours.timezone,
                exceptionReason: nil
            )
        }

        // Check for other bypass conditions (no school, allow_all exception)
        if response.shouldBypassAllRestrictions {
            return AppState(
                status: response.activeException != nil ? .exception : .allowed,
                context: .outsideSchoolHours,
                periodStartTime: nil,
                periodEndTime: response.activeException?.expiresAt,
                allowedApps: [],
                lastSyncTime: now,
                schoolTimezone: response.schoolHours.timezone,
                exceptionReason: response.activeException?.reason
            )
        }

        // Find the current active period
        let currentPeriod = response.scheduledPolicies.first { policy in
            guard let start = policy.startDate(on: response.date, timezone: timezone),
                  let end = policy.endDate(on: response.date, timezone: timezone) else {
                return false
            }
            return start <= now && end > now
        }

        // Determine status and context based on current period
        let status: RestrictionStatus
        var context: PeriodContext = .outsideSchoolHours
        var periodStartTime: Date?
        var periodEndTime: Date?
        var allowedItems: [AllowedItem] = []
        var exceptionReason: String? = nil

        if let period = currentPeriod {
            periodStartTime = period.startDate(on: response.date, timezone: timezone)
            periodEndTime = period.endDate(on: response.date, timezone: timezone)

            // Check for exception applied to this period
            if period.exceptionApplied {
                status = .exception
                // Get exception reason from active exception
                exceptionReason = response.activeException?.reason
            } else {
                status = period.isRestricted ? .restricted : .allowed
            }

            // Map period type to context
            context = mapScheduledPeriodToContext(period)

            // Extract allowed apps from finalRules if restricted
            if let rules = period.finalRules {
                allowedItems = extractAllowedItems(from: rules)
            }
        } else if response.schoolHours.isWithinSchoolHours(now) {
            // Within school hours but not in a specific period (e.g., passing time not tracked)
            status = .allowed
            context = .passingTime
        } else {
            // Outside school hours
            status = .allowed
            context = .outsideSchoolHours
        }

        return AppState(
            status: status,
            context: context,
            periodStartTime: periodStartTime,
            periodEndTime: periodEndTime,
            allowedApps: allowedItems,
            lastSyncTime: now,
            schoolTimezone: response.schoolHours.timezone,
            exceptionReason: exceptionReason
        )
    }

    /// Maps a ScheduledPolicy's period type to a PeriodContext for UI display.
    /// - Parameter policy: The scheduled policy to map
    /// - Returns: Appropriate PeriodContext for the UI
    private func mapScheduledPeriodToContext(_ policy: ScheduledPolicy) -> PeriodContext {
        switch policy.periodType {
        case "lunch":
            return .lunch
        case "passing", "passing_time":
            return .passingTime
        case "break", "break_time":
            return .breakTime
        case "before_school", "after_school":
            return .outsideSchoolHours
        default:
            // Class period or other instructional time
            let displayName = policy.className ?? policy.periodName
            return .classPeriod(name: displayName)
        }
    }

    /// Extracts allowed app and category tokens from FinalRules.
    ///
    /// Loads app and category mappings from UserDefaults and converts
    /// the rule keys to their corresponding tokens for UI display.
    ///
    /// - Parameter rules: The final computed rules for the period
    /// - Returns: Array of AllowedItem enums (application or category tokens)
    private func extractAllowedItems(from rules: FinalRules) -> [AllowedItem] {
        var items: [AllowedItem] = []

        guard let userDefaults = UserDefaults.appGroup else { return items }

        // Load app mappings
        if let appMapData = userDefaults.data(forKey: AppGroupConstants.finalizedAppMappingsKey),
           let appMappings = try? JSONDecoder().decode([String: Data].self, from: appMapData) {
            for appKey in rules.allow.appKeys {
                if let tokenData = appMappings[appKey],
                   let token = try? JSONDecoder().decode(ApplicationToken.self, from: tokenData) {
                    items.append(.application(token))
                }
            }
        }

        // Load category mappings
        if let categoryMapData = userDefaults.data(forKey: AppGroupConstants.finalizedCategoryMappingsKey),
           let categoryMappings = try? JSONDecoder().decode([String: Data].self, from: categoryMapData) {
            for categoryKey in rules.allow.categoryKeys {
                if let tokenData = categoryMappings[categoryKey],
                   let token = try? JSONDecoder().decode(ActivityCategoryToken.self, from: tokenData) {
                    items.append(.category(token))
                }
            }
        }

        return items
    }

    /// Handles sync errors by updating view state and clearing timer.
    private func handleFetchError(_ error: Error) {
        // Check for enrollment reset - this means teacher/admin reset onboarding
        if let apiError = error as? APIError, case .enrollmentReset = apiError {
            print("DashboardViewModel: Enrollment was reset - triggering session invalidation to return to setup")
            // Post notification to trigger return to setup flow
            NotificationCenter.default.post(name: .userSessionInvalidated, object: nil)
            viewState = .error(message: "Your enrollment has been reset. Returning to setup...")
            remainingTimeString = ""
            stopTimer()
            return
        }

        let errorMessage = (error as? APIError)?.localizedDescription ?? "Failed to load current status. Please check your connection."
        viewState = .error(message: errorMessage)
        remainingTimeString = ""
        stopTimer()
    }
    
    /// Handles force policy sync notifications from push notifications.
    @objc private func handleForcePolicySync() {
        print("DashboardViewModel: Received .forcePolicySync notification. Forcing full sync.")
        Task {
            await forceFullSync()
        }
    }

    /// Handles Screen Time permission revoked notification from AppDelegate.
    ///
    /// Doesn't immediately show the compliance screen — AuthorizationCenter
    /// can fire transient status changes that resolve within a few hundred ms.
    /// Waits briefly and re-checks to avoid false positives.
    @objc private func handleScreenTimeRevoked() {
        print("DashboardViewModel: Received .screenTimePermissionRevoked notification. Verifying...")
        Task {
            // Wait for AuthorizationCenter to stabilize
            try? await Task.sleep(nanoseconds: 500_000_000) // 500ms

            let authStatus = restrictionService.currentAuthorizationStatus
            if authStatus != .approved {
                print("DashboardViewModel: Confirmed - Screen Time is revoked after stabilization.")
                viewState = .awaitingComplianceFix(issues: [.screenTimeDisabled])
            } else {
                print("DashboardViewModel: False alarm - Screen Time is approved after stabilization. Ignoring.")
            }
        }
    }

    /// Handles Screen Time permission restored notification from AppDelegate.
    @objc private func handleScreenTimeRestored() {
        print("DashboardViewModel: Received .screenTimePermissionRestored notification from AppDelegate.")
        // Trigger a full sync to restore normal operation
        Task {
            await forceFullSync()
        }
    }

    /// Handles location permission downgraded notification from GeofenceManager.
    /// Triggered when user changes location permission from "Always" to "When In Use" or less.
    @objc private func handleLocationPermissionDowngraded() {
        print("DashboardViewModel: Received .locationPermissionDowngraded notification - showing compliance fix screen.")
        viewState = .awaitingComplianceFix(issues: [.locationDowngraded])
    }

    /// Handles location permission restored notification from GeofenceManager.
    /// Triggered when user restores location permission to "Always".
    @objc private func handleLocationPermissionRestored() {
        print("DashboardViewModel: Received .locationPermissionRestored notification - resuming normal operation.")
        // Trigger a full sync to restore normal operation
        Task {
            await forceFullSync()
        }
    }

    // MARK: - Background / Foreground Timer Management

    /// Stops the 1-second countdown timer when the app enters background.
    /// The timer drives SwiftUI re-evaluations every second — burning CPU/GPU
    /// for a countdown nobody can see. On-device policy enforcement (shields,
    /// DeviceActivityMonitor) continues independently of this UI timer.
    @objc private func handleDidEnterBackground() {
        stopTimer()
        print("Dashboard Timer stopped (app backgrounded).")
    }

    /// Restarts the countdown timer when the app returns to foreground.
    /// Immediately recalculates remaining time so the UI is correct on first frame.
    @objc private func handleWillEnterForeground() {
        if case .loaded(let currentData) = viewState {
            updateRemainingTimeUI(appState: currentData)
            startTimerIfNeeded(appState: currentData)
            print("Dashboard Timer restarted (app foregrounded).")
        }
    }

    // MARK: - Time Helpers

    /// Parses date and time strings into a Date using the school's timezone.
    private func dateFrom(dateString: String, timeString: String, timezone: String?) -> Date? {
        let fullDateTimeString = "\(dateString) \(timeString)"
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd HH:mm"
        // Use the school's timezone, not the device's timezone
        if let tz = timezone, let timeZone = TimeZone(identifier: tz) {
            formatter.timeZone = timeZone
        }
        return formatter.date(from: fullDateTimeString)
    }
    
    /// Starts the countdown timer if there's a valid period end time in the future.
    private func startTimerIfNeeded(appState: AppState?) {
        stopTimer()
        
        guard let endTime = appState?.periodEndTime, endTime > TimeService.shared.now else {
            print("Dashboard Timer not starting (no end time or end time is past).")
            updateRemainingTimeUI(appState: appState)
            if let endTime = appState?.periodEndTime, endTime <= TimeService.shared.now {
                Task { await forceFullSync() }
            }
            return
        }
        
        print("Dashboard Timer scheduled to fire every second until \(endTime).")
        updateTimer = Timer(timeInterval: 1.0, repeats: true) { [weak self] _ in
            self?.timerFired()
        }
        RunLoop.main.add(updateTimer!, forMode: .common)
        updateRemainingTimeUI(appState: appState)
    }
    
    /// Stops and invalidates the countdown timer.
    private func stopTimer() {
        updateTimer?.invalidate()
        updateTimer = nil
        print("Dashboard Timer stopped.")
    }
    
    /// Timer callback that updates remaining time or triggers sync at period end.
    @objc private func timerFired() {
        guard case .loaded(let currentData) = viewState, let endTime = currentData.periodEndTime else {
            stopTimer()
            return
        }

        let now = TimeService.shared.now
        if now >= endTime {
            print("Dashboard Timer: Detected period end.")
            stopTimer()

            // Immediately reprocess the cached schedule so the UI transitions to the
            // next period without waiting for a network roundtrip. The full day's
            // schedule is already on-device — only the "current time" changed.
            if let cached = PolicyEngine.loadScheduledPolicies() {
                let nextState = processScheduledPolicies(cached)
                viewState = .loaded(data: nextState)
                updateRemainingTimeUI(appState: nextState)
                startTimerIfNeeded(appState: nextState)
                print("Dashboard Timer: Transitioned to next period from cache.")
            }

            // Background sync for freshness (policy changes, exceptions, etc.)
            Task { await forceFullSync() }
        } else {
            updateRemainingTimeUI(appState: currentData)
        }
    }
    
    /// Updates the remainingTimeString based on current time and period end.
    private func updateRemainingTimeUI(appState: AppState?) {
        guard let endTime = appState?.periodEndTime else {
            remainingTimeString = ""
            return
        }
        
        let now = TimeService.shared.now
        let remainingSeconds = endTime.timeIntervalSince(now)
        
        if remainingSeconds <= 0 {
            remainingTimeString = "Ended"
        } else {
            remainingTimeString = formatTimeInterval(remainingSeconds)
        }
    }
    
    /// Reusable formatter for countdown strings — allocated once to avoid per-tick overhead.
    private static let timeFormatter: DateComponentsFormatter = {
        let f = DateComponentsFormatter()
        f.allowedUnits = [.hour, .minute, .second]
        f.unitsStyle = .abbreviated
        return f
    }()

    /// Formats a time interval into a human-readable string (e.g., "5m 30s").
    /// - Parameter interval: Time interval in seconds
    /// - Returns: Formatted string with appropriate units
    func formatTimeInterval(_ interval: TimeInterval) -> String {
        guard interval > 0 else { return "0s" }

        if interval < 60 {
            Self.timeFormatter.allowedUnits = [.second]
            Self.timeFormatter.unitsStyle = .short
        } else if interval < 3600 {
            Self.timeFormatter.allowedUnits = [.minute, .second]
            Self.timeFormatter.unitsStyle = .abbreviated
        } else {
            Self.timeFormatter.allowedUnits = [.hour, .minute]
            Self.timeFormatter.unitsStyle = .abbreviated
        }
        Self.timeFormatter.zeroFormattingBehavior = .pad

        return Self.timeFormatter.string(from: interval) ?? ""
    }
    
    /// Retries compliance checks and policy sync after user fixes issues.
    ///
    /// Runs a full sync first (which may apply shields via PolicyEngine),
    /// then performs the complete compliance check including shield verification.
    /// This ensures shields are recovered before the compliance result is shown.
    func retryComplianceChecks() {
        Task {
            // forceFullSync() fetches fresh data then runs performComplianceCheck()
            // which covers all checks including shield recovery and VPN profile.
            await forceFullSync()
        }
    }

    // MARK: - Notification Inbox

    /// UserDefaults key for storing IDs of read notifications.
    private static let readNotificationIDsKey = "pawse_read_notification_ids"
    private static let relativeExpiryFormatter: RelativeDateTimeFormatter = {
        let f = RelativeDateTimeFormatter()
        f.dateTimeStyle = .named
        return f
    }()

    /// Notifications displayed in the inbox: pinned system tips + fetched announcements.
    var inboxNotifications: [InboxNotification] {
        var items: [InboxNotification] = [
            InboxNotification(
                id: "background_tip",
                icon: "info.circle.fill",
                iconColor: .blue,
                title: "Keep Pawse Running",
                body: "Keep Pawse running in the background for the best experience. This ensures your schedule stays accurate and shields activate on time.",
                isPinned: true
            ),
        ]

        // Append announcements from backend
        for a in fetchedAnnouncements {
            let icon = a.senderType == "admin" ? "megaphone.fill" : "bubble.left.fill"

            // Build subtitle with target and expiry
            var subtitle = a.targetLabel ?? ""
            if let expiresAt = a.expiresAt, let date = ISO8601DateFormatter().date(from: expiresAt) {
                let expiryText = "Expires \(Self.relativeExpiryFormatter.localizedString(for: date, relativeTo: Date()))"
                subtitle = subtitle.isEmpty ? expiryText : "\(subtitle) · \(expiryText)"
            }
            let fullBody = subtitle.isEmpty ? a.body : "\(subtitle)\n\(a.body)"

            items.append(InboxNotification(
                id: "announcement_\(a.id)",
                icon: icon,
                iconColor: .orange,
                title: a.senderName,
                body: fullBody
            ))
        }

        return items
    }

    /// Number of unread notifications.
    var unreadNotificationCount: Int {
        let readIDs = Self.readNotificationIDs
        return inboxNotifications.filter { !readIDs.contains($0.id) }.count
    }

    /// Checks whether a specific notification has been read.
    func isNotificationRead(_ id: String) -> Bool {
        Self.readNotificationIDs.contains(id)
    }

    /// Marks a single notification as read and persists the change.
    func markNotificationAsRead(_ id: String) {
        var readIDs = Self.readNotificationIDs
        readIDs.insert(id)
        UserDefaults.standard.set(Array(readIDs), forKey: Self.readNotificationIDsKey)
        objectWillChange.send()
    }

    /// Marks all current notifications as read.
    func markAllNotificationsAsRead() {
        let allIDs = inboxNotifications.map(\.id)
        UserDefaults.standard.set(allIDs, forKey: Self.readNotificationIDsKey)
        objectWillChange.send()
    }

    /// Returns the set of notification IDs the user has already read.
    private static var readNotificationIDs: Set<String> {
        Set(UserDefaults.standard.stringArray(forKey: readNotificationIDsKey) ?? [])
    }

    // MARK: - Live Activity

    /// Updates the Lock Screen Live Activity with current period information.
    ///
    /// Only shows Live Activity during school hours. Ends the activity
    /// when outside school hours. Updates include period name, time remaining,
    /// restriction status, and policy name.
    private func updateLiveActivity(appState: AppState, response: ScheduledPolicyResponse) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

        // Only show Live Activity during school hours
        let now = TimeService.shared.now
        guard response.schoolHours.isWithinSchoolHours(now) else {
            Task { await LiveActivityManager.shared.endActivity() }
            updateWidgetData(
                periodName: "Outside School Hours",
                statusText: "Enjoy your time!",
                isRestricted: false,
                endTime: nil,
                isWithinSchoolHours: false
            )
            return
        }

        // Get student info from UserDefaults
        let studentName = UserDefaults.appGroup?.string(forKey: "student_first_name") ?? "Student"
        let schoolName = UserDefaults.appGroup?.string(forKey: "school_name") ?? ""

        // Extract period info from context
        let periodName: String
        let periodNumber: String?
        let teacherName: String? = nil
        let isRestricted = appState.status == .restricted

        switch appState.context {
        case .classPeriod(let name):
            periodName = name
            periodNumber = nil
        case .lunch:
            periodName = "Lunch"
            periodNumber = nil
        case .passingTime:
            periodName = "Passing Time"
            periodNumber = nil
        case .breakTime:
            periodName = "Break"
            periodNumber = nil
        case .outsideSchoolHours:
            // School day is over or between-period gap with no active period
            // End the Live Activity so it doesn't linger on the lock screen
            Task { await LiveActivityManager.shared.endActivity() }
            updateWidgetData(
                periodName: "Outside School Hours",
                statusText: "Enjoy your time!",
                isRestricted: false,
                endTime: nil,
                isWithinSchoolHours: false
            )
            return
        case .offCampus:
            // Off-campus has no period times, so handle it directly (like emergencyOverride)
            let offCampusStart = now
            let offCampusEnd = now.addingTimeInterval(60 * 60) // Placeholder, not displayed

            if LiveActivityManager.shared.isActivityActive {
                Task {
                    await LiveActivityManager.shared.updateActivity(
                        periodName: "Off Campus",
                        periodNumber: nil,
                        teacherName: nil,
                        startTime: offCampusStart,
                        endTime: offCampusEnd,
                        isRestricted: false,
                        policyName: nil,
                        activeException: nil,
                        isOffCampus: true
                    )
                }
            } else {
                LiveActivityManager.shared.startActivity(
                    studentName: studentName,
                    schoolName: schoolName,
                    periodName: "Off Campus",
                    periodNumber: nil,
                    teacherName: nil,
                    startTime: offCampusStart,
                    endTime: offCampusEnd,
                    isRestricted: false,
                    policyName: nil,
                    activeException: nil,
                    isOffCampus: true
                )
            }

            updateWidgetData(
                periodName: "Off Campus",
                statusText: "All Access",
                isRestricted: false,
                endTime: nil,
                isWithinSchoolHours: true
            )
            return

        case .emergencyOverride:
            // Handle emergency override with special isEmergencyMode flag
            // This shows a distinct UI with red background, alarm emoji, and no timer
            let emergencyStart = now
            let emergencyEnd = now.addingTimeInterval(24 * 60 * 60) // Placeholder, not displayed

            if LiveActivityManager.shared.isActivityActive {
                Task {
                    await LiveActivityManager.shared.updateActivity(
                        periodName: "Emergency Mode",
                        periodNumber: nil,
                        teacherName: nil,
                        startTime: emergencyStart,
                        endTime: emergencyEnd,
                        isRestricted: false,
                        policyName: nil,
                        activeException: nil,
                        isEmergencyMode: true
                    )
                }
            } else {
                LiveActivityManager.shared.startActivity(
                    studentName: studentName,
                    schoolName: schoolName,
                    periodName: "Emergency Mode",
                    periodNumber: nil,
                    teacherName: nil,
                    startTime: emergencyStart,
                    endTime: emergencyEnd,
                    isRestricted: false,
                    policyName: nil,
                    activeException: nil,
                    isEmergencyMode: true
                )
            }

            // Update widget for emergency mode
            updateWidgetData(
                periodName: "Emergency Mode",
                statusText: "All Apps Allowed",
                isRestricted: false,
                endTime: nil, // No end time for emergency mode
                isWithinSchoolHours: true
            )
            return

        case .loading:
            return
        }

        guard let startTime = appState.periodStartTime,
              let endTime = appState.periodEndTime else {
            // No active period with times (e.g., passing time after last period)
            // Check if there are any remaining periods today
            let timezone = response.schoolHours.timezoneObject ?? .current
            let hasRemainingPeriods = response.scheduledPolicies.contains { policy in
                guard let end = policy.endDate(on: response.date, timezone: timezone) else { return false }
                return end > now
            }
            if !hasRemainingPeriods {
                // No more periods today — end the Live Activity
                Task { await LiveActivityManager.shared.endActivity() }
                updateWidgetData(
                    periodName: "School Day Ended",
                    statusText: "See you tomorrow!",
                    isRestricted: false,
                    endTime: nil,
                    isWithinSchoolHours: false
                )
            }
            return
        }

        // Get policy name from current period
        let timezone = response.schoolHours.timezoneObject ?? .current
        let currentPeriod = response.scheduledPolicies.first { policy in
            guard let start = policy.startDate(on: response.date, timezone: timezone),
                  let end = policy.endDate(on: response.date, timezone: timezone) else { return false }
            return now >= start && now < end
        }
        let policyName = currentPeriod?.policyName

        // Get active exception description - emergency override takes priority
        let activeException = response.emergencyOverride ? "🚨 Emergency Override Active" : response.activeException?.reason

        // Check if student is off campus (true only if definitively off campus)
        // nil/unknown defaults to on-campus behavior
        let isOffCampus = GeofenceManager.shared.isOnCampus == false

        // Start or update the Live Activity
        if LiveActivityManager.shared.isActivityActive {
            Task {
                await LiveActivityManager.shared.updateActivity(
                    periodName: periodName,
                    periodNumber: periodNumber,
                    teacherName: teacherName,
                    startTime: startTime,
                    endTime: endTime,
                    isRestricted: isRestricted,
                    policyName: policyName,
                    activeException: activeException,
                    isOffCampus: isOffCampus
                )
            }
        } else {
            LiveActivityManager.shared.startActivity(
                studentName: studentName,
                schoolName: schoolName,
                periodName: periodName,
                periodNumber: periodNumber,
                teacherName: teacherName,
                startTime: startTime,
                endTime: endTime,
                isRestricted: isRestricted,
                policyName: policyName,
                activeException: activeException,
                isOffCampus: isOffCampus
            )
        }

        // Update Home Screen widget data
        updateWidgetData(
            periodName: periodName,
            statusText: isRestricted ? "Dialed In" : "Free Time",
            isRestricted: isRestricted,
            endTime: endTime,
            isWithinSchoolHours: true
        )
    }

    // MARK: - Widget Data

    /// Updates shared UserDefaults data for Home Screen widget display.
    ///
    /// Stores period name, status text, restriction state, and end time
    /// in App Group UserDefaults, then triggers widget timeline reload.
    private func updateWidgetData(
        periodName: String,
        statusText: String,
        isRestricted: Bool,
        endTime: Date?,
        isWithinSchoolHours: Bool
    ) {
        guard let userDefaults = UserDefaults.appGroup else { return }

        userDefaults.set(periodName, forKey: "widget_period_name")
        userDefaults.set(statusText, forKey: "widget_status_text")
        userDefaults.set(isRestricted, forKey: "widget_is_restricted")
        userDefaults.set(isWithinSchoolHours, forKey: "widget_within_school_hours")

        if let endTime = endTime {
            userDefaults.set(endTime.timeIntervalSince1970, forKey: "widget_end_time")
        } else {
            userDefaults.removeObject(forKey: "widget_end_time")
        }

        // Reload widget timelines
        WidgetCenter.shared.reloadTimelines(ofKind: "PawseWidget")
    }
}
    
    
    

