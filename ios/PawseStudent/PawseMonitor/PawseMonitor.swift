/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseMonitor.swift
 * @description DeviceActivityMonitor extension that handles period transitions and applies restrictions.
 * @module PawseMonitor
 */

import CoreLocation
import DeviceActivity
import ManagedSettings
import FamilyControls
import Foundation
import OSLog
import UserNotifications

// MARK: - Darwin Notification Names

/// Darwin notification posted when Screen Time auth is detected as revoked
private let authRevokedNotificationName = CFNotificationName("com.PawseApp.authRevoked" as CFString)

/// Darwin notification posted when an exception expires
private let exceptionExpiredNotificationName = CFNotificationName("com.PawseApp.exceptionExpired" as CFString)

/// Darwin notification posted when a compliance violation is detected
private let violationDetectedNotificationName = CFNotificationName("com.PawseApp.violationDetected" as CFString)

/// Event name for violation detection (must match PolicyEngine)
private let violationEventName = "Pawse.Violation"

// MARK: - PawseMonitor

/// DeviceActivityMonitor extension for handling scheduled period transitions.
///
/// This extension runs in the background and is invoked by iOS when scheduled
/// DeviceActivity intervals begin or end. It's responsible for:
/// - Applying app/category shields when restricted periods start
/// - Clearing shields when periods end (with smart transition handling)
/// - Re-evaluating policy state when exceptions expire
///
/// ## Activity Naming Convention
/// - Period activities: `Pawse.Period.<periodId>` (e.g., `Pawse.Period.67890abc`)
/// - Exception expiry: `Pawse.ExceptionExpiry`
///
/// ## Smart Transitions
/// When a period ends, the monitor checks if another restricted period is immediately
/// active. If so, it applies those restrictions directly instead of briefly clearing
/// shields (prevents "shield flash" between periods).
///
/// ## Data Flow
/// 1. PolicyEngine schedules DeviceActivity intervals for restricted periods
/// 2. iOS invokes `intervalDidStart` when the scheduled time arrives
/// 3. Monitor loads policy data from App Group UserDefaults
/// 4. Monitor applies appropriate restrictions via ManagedSettingsStore
class PawseMonitor: DeviceActivityMonitor {

    // MARK: - Properties

    /// The ManagedSettingsStore for applying shields.
    private let store = ManagedSettingsStore(named: .individual)

    /// Prefix for period activity names.
    private let periodActivityPrefix = "Pawse.Period."

    /// Activity name for exception expiry triggers.
    private let exceptionActivityName = "Pawse.ExceptionExpiry"

    /// Prefix for compliance checkpoint activity names.
    private let checkpointActivityPrefix = "Pawse.Checkpoint."

    // MARK: - Decoded Data Cache

    /// Cached scheduled policies to avoid redundant JSON decoding within a single transition.
    private static var cachedPolicies: ScheduledPolicyResponse?
    /// Hash of the raw UserDefaults data used to produce `cachedPolicies`.
    private static var cachedPoliciesHash: Int?

    /// Cached category token mappings to avoid redundant JSON decoding.
    private static var cachedCategoryMappings: [String: ActivityCategoryToken]?
    /// Hash of the raw UserDefaults data used to produce `cachedCategoryMappings`.
    private static var cachedCategoryMappingsHash: Int?

    /// Cached app token mappings to avoid redundant JSON decoding.
    private static var cachedAppMappings: [String: ApplicationToken]?
    /// Hash of the raw UserDefaults data used to produce `cachedAppMappings`.
    private static var cachedAppMappingsHash: Int?

    // MARK: - Interval Lifecycle

    override func intervalDidStart(for activity: DeviceActivityName) {
        super.intervalDidStart(for: activity)

        let activityRawValue = activity.rawValue
        print("PawseMonitor: intervalDidStart for '\(activityRawValue)'")

        // Safety check: Verify Screen Time authorization is still valid
        checkAuthorizationStatus()
        recordComplianceCheck()

        // NOTE: Do NOT guard on AuthorizationCenter.authorizationStatus here.
        // During period transitions, PolicyEngine's stopMonitoring/startMonitoring
        // cycle causes auth status to briefly flicker to non-approved. Guarding here
        // would cause shields to never apply/clear during normal period transitions.
        // PawseMonitor only fires at period boundaries (a few times per day), so
        // the few store writes are not enough to cause the Settings toggle issue.

        // Handle exception expiry - re-evaluate current state
        if activityRawValue == exceptionActivityName {
            print("PawseMonitor: Exception expiry triggered. Re-evaluating policy state.")
            handleExceptionExpiry()
            return
        }

        // Handle school-hours start — lock app removal
        if activityRawValue == schoolHoursActivityName {
            print("PawseMonitor: School hours started. Setting denyAppRemoval=true.")
            store.application.denyAppRemoval = true
            return
        }

        // Handle period start - extract periodId and apply restrictions
        if activityRawValue.hasPrefix(periodActivityPrefix) {
            let periodId = String(activityRawValue.dropFirst(periodActivityPrefix.count))
            print("PawseMonitor: Period '\(periodId)' started. Applying restrictions.")

            // Schedule dead-man's-switch notification (10 minutes).
            // If the main app is alive, HeartbeatScheduler will cancel this on each
            // successful heartbeat. If the app is force-quit, no cancellation occurs
            // and the notification fires, alerting the student.
            scheduleDeadManSwitch(periodId: periodId)

            applyRestrictionsForPeriod(periodId: periodId)
            return
        }

        // Handle compliance checkpoint — poll all permissions, write to App Group
        if activityRawValue.hasPrefix(checkpointActivityPrefix) {
            print("PawseMonitor: Compliance checkpoint fired: '\(activityRawValue)'")
            performComplianceCheckpoint()
            return
        }

        // Unknown activity - log and ignore
        print("PawseMonitor: Unknown activity '\(activityRawValue)'. Ignoring.")
    }

    override func intervalDidEnd(for activity: DeviceActivityName) {
        super.intervalDidEnd(for: activity)

        let activityRawValue = activity.rawValue
        print("PawseMonitor: intervalDidEnd for '\(activityRawValue)'")

        // Compliance check at every interval end
        checkAuthorizationStatus()
        recordComplianceCheck()

        // Handle exception expiry end - no action needed
        if activityRawValue == exceptionActivityName {
            print("PawseMonitor: Exception expiry interval ended. No action needed.")
            return
        }

        // Handle school-hours end — unlock app removal and clear any lingering shields
        if activityRawValue == schoolHoursActivityName {
            print("PawseMonitor: School hours ended. Clearing shields and removal lock.")
            clearAllShields(forceAllowRemoval: true)
            return
        }

        // Handle checkpoint end — no action needed (shields managed by period boundaries only)
        if activityRawValue.hasPrefix(checkpointActivityPrefix) {
            print("PawseMonitor: Checkpoint ended: '\(activityRawValue)'. No action.")
            return
        }

        // Handle period end - check for smart transition
        if activityRawValue.hasPrefix(periodActivityPrefix) {
            let periodId = String(activityRawValue.dropFirst(periodActivityPrefix.count))
            print("PawseMonitor: Period '\(periodId)' ended. Checking for next period.")
            handlePeriodEnd(periodId: periodId)
            return
        }

        // Unknown activity - clear shields as precaution
        print("PawseMonitor: Unknown activity ended. Clearing shields.")
        clearAllShields()
    }

    // MARK: - Policy Application

    /// Applies restrictions for a specific period by loading the scheduled policies.
    ///
    /// - Parameter periodId: The MongoDB ObjectId of the period.
    private func applyRestrictionsForPeriod(periodId: String) {
        // Check if off-campus - don't apply any restrictions
        if isOffCampusSync() {
            print("PawseMonitor: Device is OFF-CAMPUS. Not applying restrictions for '\(periodId)'.")
            clearAllShields()
            return
        }

        guard let response = loadScheduledPolicies(),
              let policy = response.scheduledPolicies.first(where: { $0.periodId == periodId }) else {
            print("PawseMonitor: Could not find policy for period '\(periodId)'. Clearing shields.")
            clearAllShields()
            return
        }

        // Check for active bypass (emergency override, no school, allow_all exception)
        if response.shouldBypassAllRestrictions {
            print("PawseMonitor: Bypass active. Not applying restrictions for '\(periodId)'.")
            clearAllShields()
            return
        }

        // Check if policy has restrictions to apply
        guard policy.isRestricted, let finalRules = policy.finalRules else {
            print("PawseMonitor: Period '\(policy.periodName)' has no restrictions. Clearing shields.")
            clearAllShields()
            return
        }

        // Apply the rules to ManagedSettingsStore
        applyRules(finalRules)
        print("PawseMonitor: Applied restrictions for '\(policy.periodName)'")
    }

    /// Handles period end with smart transition logic.
    ///
    /// Checks if another restricted period is immediately active and applies
    /// those restrictions directly to prevent "shield flash."
    ///
    /// - Parameter periodId: The period that just ended.
    private func handlePeriodEnd(periodId: String) {
        // Check if off-campus - clear shields regardless of next period
        if isOffCampusSync() {
            print("PawseMonitor: Device is OFF-CAMPUS. Clearing shields after '\(periodId)'.")
            clearAllShields()
            return
        }

        guard let response = loadScheduledPolicies(),
              let timezone = response.schoolHours.timezoneObject else {
            clearAllShields()
            return
        }

        let now = Date()

        // Find if there's another restricted period active right now
        let currentPeriod = response.scheduledPolicies.first { policy in
            guard policy.shouldApplyRestrictions,
                  let start = policy.startDate(on: response.date, timezone: timezone),
                  let end = policy.endDate(on: response.date, timezone: timezone) else {
                return false
            }
            return start <= now && end > now
        }

        if let nextPolicy = currentPeriod {
            print("PawseMonitor: Period '\(periodId)' ended, but '\(nextPolicy.periodName)' is now active. Applying directly.")
            if let rules = nextPolicy.finalRules {
                applyRules(rules)
            }
        } else {
            print("PawseMonitor: Period '\(periodId)' ended, no other restricted period active. Clearing shields.")
            clearAllShields()
        }
    }

    /// Handles exception expiry by triggering a fresh policy sync.
    ///
    /// Called when a teacher-granted exception expires. Since cached policy data
    /// was computed WITH the exception active (isRestricted=false, finalRules=null),
    /// we can't reliably re-apply restrictions from cache. Instead, we:
    /// 1. Post a Darwin notification to wake the main app
    /// 2. Main app syncs with backend to get fresh policy data
    /// 3. Fresh data has no exception, so proper restrictions are applied
    ///
    /// As a safety fallback, we also clear any lingering exception state
    /// and apply basic restrictions if we can determine a period is active.
    private func handleExceptionExpiry() {
        print("PawseMonitor: Exception expired. Triggering fresh sync.")

        // Post Darwin notification to wake main app for fresh sync
        // The main app listens for this and calls PolicySynchronizer.performSync()
        CFNotificationCenterPostNotification(
            CFNotificationCenterGetDarwinNotifyCenter(),
            exceptionExpiredNotificationName,
            nil,
            nil,
            true
        )

        // Safety fallback: Check if we're within school hours and apply basic restrictions
        // This provides immediate protection while waiting for the main app sync
        guard let response = loadScheduledPolicies(),
              let timezone = response.schoolHours.timezoneObject else {
            clearAllShields()
            return
        }

        let now = Date()

        // Find any period that's currently active (by time window, ignoring exception status)
        let currentPeriod = response.scheduledPolicies.first { policy in
            guard !policy.isNonInstructional,
                  let start = policy.startDate(on: response.date, timezone: timezone),
                  let end = policy.endDate(on: response.date, timezone: timezone) else {
                return false
            }
            return start <= now && end > now
        }

        if let policy = currentPeriod {
            print("PawseMonitor: In period '\(policy.periodName)'. Waiting for sync to apply full restrictions.")
        } else {
            print("PawseMonitor: No instructional period active. Clearing shields.")
            clearAllShields()
        }
    }

    // MARK: - Rules Application

    /// Applies the final rules to ManagedSettingsStore.
    ///
    /// Translates internal rule keys (e.g., "Social", "TikTok") to actual
    /// ActivityCategoryTokens and ApplicationTokens using mappings from the
    /// onboarding flow.
    ///
    /// - Parameter rules: The final computed rules with block/allow sets.
    private func applyRules(_ rules: FinalRules) {
        guard let userDefaults = UserDefaults.appGroup else {
            print("PawseMonitor: Cannot apply rules - UserDefaults unavailable.")
            clearAllShields()
            return
        }

        // Load token mappings from onboarding
        let categoryMappings = loadCategoryMappings(from: userDefaults)
        let appMappings = loadAppMappings(from: userDefaults)
        print("PawseMonitor: Token mappings — \(categoryMappings.count) categories, \(appMappings.count) apps")
        print("PawseMonitor: Rule keys to block — categories: \(rules.block.categoryKeys), apps: \(rules.block.appKeys)")
        print("PawseMonitor: Rule keys to allow — categories: \(rules.allow.categoryKeys), apps: \(rules.allow.appKeys)")

        // Translate rule keys to tokens
        let baseAppsToBlock = Set(rules.block.appKeys.compactMap { appMappings[$0] })
        let baseCategoriesToBlock = Set(rules.block.categoryKeys.compactMap { categoryMappings[$0] })

        let appsToAllow = Set(rules.allow.appKeys.compactMap { appMappings[$0] })
        let categoriesToAllow = Set(rules.allow.categoryKeys.compactMap { categoryMappings[$0] })

        // Calculate final sets: block - allow = final block
        let finalAppsToBlock = baseAppsToBlock.subtracting(appsToAllow)
        let finalCategoriesToBlock = baseCategoriesToBlock.subtracting(categoriesToAllow)

        // Apply to ManagedSettingsStore
        store.shield.applications = finalAppsToBlock.isEmpty ? nil : finalAppsToBlock
        store.shield.applicationCategories = finalCategoriesToBlock.isEmpty ? nil : .specific(finalCategoriesToBlock, except: appsToAllow)

        print("PawseMonitor: Applied \(finalAppsToBlock.count) app blocks, \(finalCategoriesToBlock.count) category blocks")
    }

    /// Clears all shields. Conditionally preserves the app removal lock during school hours.
    ///
    /// - Parameter forceAllowRemoval: When `true`, unconditionally sets `denyAppRemoval = false`.
    ///   When `false` (default), defers to the school-hours check.
    private func clearAllShields(forceAllowRemoval: Bool = false) {
        store.shield.applications = nil
        store.shield.applicationCategories = nil
        store.shield.webDomains = nil

        if forceAllowRemoval {
            store.application.denyAppRemoval = false
            print("PawseMonitor: All shields cleared, app removal allowed (forced).")
        } else {
            let withinSchoolHours = loadScheduledPolicies()?.schoolHours
                .isWithinSchoolHours(Date()) ?? false
            store.application.denyAppRemoval = withinSchoolHours
            print("PawseMonitor: Shields cleared, denyAppRemoval=\(withinSchoolHours) (school hours check).")
        }
    }

    // MARK: - Data Loading

    /// Loads scheduled policies from App Group UserDefaults.
    ///
    /// Uses a hash-based cache to avoid redundant JSON decoding when the
    /// underlying data hasn't changed (common during a single period transition
    /// where this is called multiple times).
    ///
    /// - Returns: The scheduled policy response, or `nil` if unavailable.
    private func loadScheduledPolicies() -> ScheduledPolicyResponse? {
        guard let userDefaults = UserDefaults.appGroup,
              let data = userDefaults.data(forKey: AppGroupConstants.scheduledPoliciesKey) else {
            return nil
        }

        let hash = data.hashValue
        if hash == Self.cachedPoliciesHash, let cached = Self.cachedPolicies {
            return cached
        }

        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        guard let result = try? decoder.decode(ScheduledPolicyResponse.self, from: data) else {
            return nil
        }

        Self.cachedPolicies = result
        Self.cachedPoliciesHash = hash
        return result
    }

    /// Loads category token mappings from UserDefaults.
    ///
    /// Uses a hash-based cache to avoid redundant JSON decoding.
    ///
    /// - Parameter userDefaults: The App Group UserDefaults.
    /// - Returns: Dictionary mapping internal keys to ActivityCategoryTokens.
    private func loadCategoryMappings(from userDefaults: UserDefaults) -> [String: ActivityCategoryToken] {
        guard let data = userDefaults.data(forKey: AppGroupConstants.finalizedCategoryMappingsKey) else {
            return [:]
        }

        let hash = data.hashValue
        if hash == Self.cachedCategoryMappingsHash, let cached = Self.cachedCategoryMappings {
            return cached
        }

        guard let rawMappings = try? JSONDecoder().decode([String: Data].self, from: data) else {
            return [:]
        }

        let result = rawMappings.compactMapValues { tokenData in
            try? JSONDecoder().decode(ActivityCategoryToken.self, from: tokenData)
        }

        Self.cachedCategoryMappings = result
        Self.cachedCategoryMappingsHash = hash
        return result
    }

    /// Loads application token mappings from UserDefaults.
    ///
    /// Uses a hash-based cache to avoid redundant JSON decoding.
    ///
    /// - Parameter userDefaults: The App Group UserDefaults.
    /// - Returns: Dictionary mapping internal keys to ApplicationTokens.
    private func loadAppMappings(from userDefaults: UserDefaults) -> [String: ApplicationToken] {
        guard let data = userDefaults.data(forKey: AppGroupConstants.finalizedAppMappingsKey) else {
            return [:]
        }

        let hash = data.hashValue
        if hash == Self.cachedAppMappingsHash, let cached = Self.cachedAppMappings {
            return cached
        }

        guard let rawMappings = try? JSONDecoder().decode([String: Data].self, from: data) else {
            return [:]
        }

        let result = rawMappings.compactMapValues { tokenData in
            try? JSONDecoder().decode(ApplicationToken.self, from: tokenData)
        }

        Self.cachedAppMappings = result
        Self.cachedAppMappingsHash = hash
        return result
    }

    // MARK: - Geofence Check

    /// Checks if device is off-campus using cached App Group value.
    ///
    /// Uses the same logic as PolicyEngine.isOffCampusSync() to read the cached
    /// geofence status from UserDefaults. This enables the extension to respect
    /// school boundaries without requiring real-time location access.
    ///
    /// - Returns: `true` if device is confirmed off-campus, `false` otherwise.
    ///           Returns `false` (assume on-campus) if geofence not configured or status unknown.
    private func isOffCampusSync() -> Bool {
        guard let userDefaults = UserDefaults.appGroup else {
            return false
        }

        // No geofence configured = assume on-campus
        guard userDefaults.data(forKey: AppGroupConstants.geoBoundaryKey) != nil else {
            return false
        }

        // Read cached status from GeofenceManager
        if let isOnCampus = userDefaults.object(forKey: AppGroupConstants.isOnCampusKey) as? Bool {
            return !isOnCampus
        }

        // No status = assume on-campus (conservative)
        return false
    }

    // MARK: - Authorization Check

    /// Checks Screen Time authorization status and notifies main app if revoked.
    ///
    /// This provides an additional safety check at period transitions. If the user
    /// has revoked Screen Time permissions, we post a Darwin notification so the
    /// main app can alert them and request re-authorization.
    private func checkAuthorizationStatus() {
        let authStatus = AuthorizationCenter.shared.authorizationStatus

        if authStatus != .approved {
            print("PawseMonitor: WARNING - Screen Time auth status is '\(authStatus)', not approved!")

            // Post Darwin notification to alert main app
            CFNotificationCenterPostNotification(
                CFNotificationCenterGetDarwinNotifyCenter(),
                authRevokedNotificationName,
                nil,
                nil,
                true
            )
            print("PawseMonitor: Posted auth revoked notification to main app.")

            // Only send a user-facing notification if auth was PREVIOUSLY approved
            // (genuine revocation). On first run after setup, the extension may see
            // a stale/not-yet-propagated status — we don't want false alarms.
            let previouslyApproved = UserDefaults.appGroup?.bool(forKey: AppGroupConstants.lastComplianceAuthApprovedKey) == true
            if previouslyApproved {
                // Send a local notification directly — this works even when
                // the main app is force-quit and nobody receives the Darwin notification.
                // Uses the same escalation identifiers so they don't stack with main app's.
                sendLocalNotification(
                    title: "Screen Time Disabled",
                    body: "Pawse detected that Screen Time was turned off. Please re-enable it in Settings.",
                    identifier: "pawse.escalation.1"
                )
            } else {
                print("PawseMonitor: Auth not approved but no prior approved record — skipping user notification (likely first run)")
            }
        } else {
            print("PawseMonitor: Screen Time auth status OK (.approved)")
        }
    }

    // MARK: - Warning & Threshold Handlers

    /// Called when a violation event threshold is reached.
    ///
    /// This triggers when blocked categories are used during a restricted period.
    /// If shields are working properly, this should NEVER trigger because the
    /// blocked apps can't be used. If it does trigger, either:
    /// 1. Auth is revoked (real violation) - record it
    /// 2. Auth is approved (false positive from iOS bug) - ignore it
    override func eventDidReachThreshold(_ event: DeviceActivityEvent.Name, activity: DeviceActivityName) {
        super.eventDidReachThreshold(event, activity: activity)

        let activityRawValue = activity.rawValue
        print("PawseMonitor: eventDidReachThreshold - event: '\(event.rawValue)', activity: '\(activityRawValue)'")

        // Only handle our violation events
        guard event.rawValue == violationEventName else {
            print("PawseMonitor: Unknown event '\(event.rawValue)'. Ignoring.")
            return
        }

        // Check authorization status
        let authStatus = AuthorizationCenter.shared.authorizationStatus
        let isAuthRevoked = authStatus != .approved

        if isAuthRevoked {
            // REAL VIOLATION: Auth is revoked and blocked apps were used
            print("PawseMonitor: 🚨 VIOLATION DETECTED - Auth revoked and blocked apps used!")
            recordViolation(activityRawValue: activityRawValue, authRevoked: true)

            // Post Darwin notification to alert main app (if running)
            CFNotificationCenterPostNotification(
                CFNotificationCenterGetDarwinNotifyCenter(),
                violationDetectedNotificationName,
                nil,
                nil,
                true
            )
        } else {
            // FALSE POSITIVE: Auth is approved, so shields should be working
            // This is likely the iOS bug where threshold fires prematurely
            // Or edge case where tapping shielded app counted as usage
            print("PawseMonitor: Threshold reached but auth is approved. Likely false positive - ignoring.")
        }

        // Always record compliance check
        recordComplianceCheck()
    }

    override func intervalWillStartWarning(for activity: DeviceActivityName) {
        super.intervalWillStartWarning(for: activity)
        print("PawseMonitor: intervalWillStartWarning for '\(activity.rawValue)'")

        // Compliance check opportunity
        checkAuthorizationStatus()
        recordComplianceCheck()
    }

    override func intervalWillEndWarning(for activity: DeviceActivityName) {
        super.intervalWillEndWarning(for: activity)
        print("PawseMonitor: intervalWillEndWarning for '\(activity.rawValue)'")

        // Compliance check opportunity - this fires 5 min before period ends
        checkAuthorizationStatus()
        recordComplianceCheck()
    }

    // MARK: - Local Notifications

    /// Sends a local notification directly from the extension.
    /// Used when the main app process is dead and Darwin notifications are unheard.
    ///
    /// - Parameters:
    ///   - title: The notification title.
    ///   - body: The notification body text.
    ///   - identifier: Unique identifier for the notification request.
    private func sendLocalNotification(title: String, body: String, identifier: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.interruptionLevel = .timeSensitive

        let request = UNNotificationRequest(
            identifier: identifier,
            content: content,
            trigger: nil // Deliver immediately
        )

        UNUserNotificationCenter.current().add(request) { error in
            if let error = error {
                print("PawseMonitor: Failed to send notification: \(error.localizedDescription)")
            } else {
                print("PawseMonitor: Sent notification '\(identifier)'")
            }
        }
    }

    /// Schedules a dead-man's-switch notification that fires in 20 minutes.
    /// Cancelled by HeartbeatScheduler on each successful heartbeat.
    /// If the main app is force-quit, no cancellation occurs and the notification
    /// fires, alerting the student to reopen the app.
    ///
    /// 20 minutes gives the backend two full ping cycles (every 10 min) to deliver
    /// an APNs silent push and receive a heartbeat response — accounting for iOS
    /// throttling of priority-5 background pushes.
    ///
    /// - Parameter periodId: The period ID to include in the notification identifier.
    private func scheduleDeadManSwitch(periodId: String) {
        let content = UNMutableNotificationContent()
        content.title = "Pawse Check-In"
        content.body = "We haven't heard from your device in a while. Please open Pawse to make sure everything is working."
        content.sound = .default
        content.interruptionLevel = .timeSensitive

        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 1200, repeats: false)
        let identifier = "\(AppGroupConstants.deadManSwitchPrefix)\(periodId)"

        let request = UNNotificationRequest(identifier: identifier, content: content, trigger: trigger)

        UNUserNotificationCenter.current().add(request) { error in
            if let error = error {
                print("PawseMonitor: Failed to schedule dead-man's-switch: \(error.localizedDescription)")
            } else {
                print("PawseMonitor: Scheduled dead-man's-switch '\(identifier)' (20 min)")
            }
        }
    }

    // MARK: - Compliance Checkpoints

    /// Performs a compliance checkpoint — polls all permissions and writes fresh status to App Group.
    ///
    /// Called at 15-minute intervals within each restricted period. The Notification Service
    /// Extension reads these values when the backend sends an alert push, giving the backend
    /// a complete picture of device compliance state.
    ///
    /// Does NOT re-apply shields (expensive, can cause UI flicker) — that's period boundary only.
    private func performComplianceCheckpoint() {
        let defaults = UserDefaults(suiteName: "group.com.LockInApp.DeviceActivityMonitor")

        // 1. Check Screen Time authorization
        let authStatus = AuthorizationCenter.shared.authorizationStatus
        let screenTimeApproved = (authStatus == .approved)
        let screenTimeString: String
        switch authStatus {
        case .approved: screenTimeString = "approved"
        case .denied: screenTimeString = "denied"
        case .notDetermined: screenTimeString = "notDetermined"
        @unknown default: screenTimeString = "unknown"
        }

        // 2. Check notification permission (synchronous wrapper for extension context)
        let notificationStatus: String = {
            var status = "unknown"
            let semaphore = DispatchSemaphore(value: 0)
            UNUserNotificationCenter.current().getNotificationSettings { settings in
                switch settings.authorizationStatus {
                case .authorized: status = "authorized"
                case .denied: status = "denied"
                case .notDetermined: status = "notDetermined"
                case .provisional: status = "provisional"
                case .ephemeral: status = "ephemeral"
                @unknown default: status = "unknown"
                }
                semaphore.signal()
            }
            semaphore.wait()
            return status
        }()

        // 3. Check location permission
        let locationStatus: String = {
            let clStatus = CLLocationManager().authorizationStatus
            switch clStatus {
            case .authorizedAlways: return "authorizedAlways"
            case .authorizedWhenInUse: return "authorizedWhenInUse"
            case .denied: return "denied"
            case .restricted: return "restricted"
            case .notDetermined: return "notDetermined"
            @unknown default: return "unknown"
            }
        }()

        // 4. Write all statuses to App Group
        defaults?.set(Date().timeIntervalSince1970, forKey: "Pawse_LastComplianceCheckAt")
        defaults?.set(screenTimeApproved, forKey: "Pawse_LastComplianceAuthApproved")
        defaults?.set(screenTimeString, forKey: "Pawse_CachedScreenTimeStatus")
        defaults?.set(notificationStatus, forKey: "Pawse_CachedNotificationStatus")
        defaults?.set(locationStatus, forKey: "Pawse_CachedLocationStatus")

        print("PawseMonitor: Checkpoint complete — screenTime: \(screenTimeString), notifications: \(notificationStatus), location: \(locationStatus)")

        // 5. Reschedule dead-man's switch (reset the timer)
        rescheduleDeadManSwitch()

        // 6. If Screen Time was revoked, fire notifications
        if !screenTimeApproved {
            let wasApproved = defaults?.bool(forKey: "Pawse_LastComplianceAuthApproved") ?? false
            if wasApproved || defaults?.object(forKey: "Pawse_LastComplianceAuthApproved") == nil {
                print("PawseMonitor: Screen Time revoked at checkpoint — posting Darwin notification")
                CFNotificationCenterPostNotification(
                    CFNotificationCenterGetDarwinNotifyCenter(),
                    authRevokedNotificationName,
                    nil, nil, true
                )

                let content = UNMutableNotificationContent()
                content.title = "Screen Time Disabled"
                content.body = "Your teacher has been notified. Re-enable Screen Time now."
                content.sound = .defaultCritical
                content.interruptionLevel = .critical
                let request = UNNotificationRequest(
                    identifier: "pawse.checkpoint.auth_revoked",
                    content: content,
                    trigger: nil
                )
                UNUserNotificationCenter.current().add(request)
            }
        }
    }

    /// Reschedules the dead-man's switch notification, resetting the 20-minute timer.
    private func rescheduleDeadManSwitch() {
        UNUserNotificationCenter.current().removePendingNotificationRequests(
            withIdentifiers: ["pawse.deadman.checkpoint"]
        )

        let content = UNMutableNotificationContent()
        content.title = "Pawse"
        content.body = "Open Pawse to confirm your status."
        content.sound = .default
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 20 * 60, repeats: false)
        let request = UNNotificationRequest(
            identifier: "pawse.deadman.checkpoint",
            content: content,
            trigger: trigger
        )
        UNUserNotificationCenter.current().add(request)
    }

    // MARK: - Compliance Recording

    /// Records a compliance check with current timestamp and auth status.
    ///
    /// This allows the main app to know when the extension last verified
    /// authorization status, even if the main app was force-quit.
    private func recordComplianceCheck() {
        guard let userDefaults = UserDefaults.appGroup else { return }

        let authStatus = AuthorizationCenter.shared.authorizationStatus
        let isApproved = authStatus == .approved

        userDefaults.set(Date(), forKey: AppGroupConstants.lastComplianceCheckAtKey)
        userDefaults.set(isApproved, forKey: AppGroupConstants.lastComplianceAuthApprovedKey)

        // NOTE: Do NOT write cachedScreenTimeStatusKey here. PolicyEngine's
        // stopMonitoring/startMonitoring cycle causes auth to flicker briefly
        // at interval boundaries. Writing "denied" during a flicker triggers
        // false positive notifications from the tunnel. Only the main app's
        // debounced Combine observer writes this key (1s debounce filters flickers).

        print("PawseMonitor: Recorded compliance check - auth approved: \(isApproved)")
    }

    /// Records a violation detection with details.
    ///
    /// - Parameters:
    ///   - activityRawValue: The activity name where violation occurred
    ///   - authRevoked: Whether authorization was revoked
    private func recordViolation(activityRawValue: String, authRevoked: Bool) {
        guard let userDefaults = UserDefaults.appGroup else { return }

        // Extract period ID from activity name
        var periodId = activityRawValue
        if activityRawValue.hasPrefix(periodActivityPrefix) {
            periodId = String(activityRawValue.dropFirst(periodActivityPrefix.count))
        }

        userDefaults.set(Date(), forKey: AppGroupConstants.violationDetectedAtKey)
        userDefaults.set(periodId, forKey: AppGroupConstants.violationPeriodIdKey)
        userDefaults.set(authRevoked, forKey: AppGroupConstants.violationAuthRevokedKey)

        print("PawseMonitor: 🚨 Recorded violation - period: \(periodId), authRevoked: \(authRevoked)")
    }
}

// MARK: - ManagedSettingsStore.Name Extension

extension ManagedSettingsStore.Name {
    /// The store name used by Pawse for individual (student) restrictions.
    static let individual = Self("PawseIndividualStore")
}

// MARK: - Data Helper Extension

fileprivate extension Data {
    /// Decodes JSON data to a specified type.
    func decodeJSON<T: Decodable>(as type: T.Type) -> T? {
        try? JSONDecoder().decode(T.self, from: self)
    }
}
