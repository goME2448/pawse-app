/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PolicyEngine.swift
 * @description Central engine for applying app restriction policies using Apple's Screen Time APIs.
 *              Handles DeviceActivityMonitor scheduling and ManagedSettings shield application.
 * @module Core/Utilities
 */

import Foundation
import DeviceActivity
import ManagedSettings
import FamilyControls

// MARK: - PolicyEngine

/// Central engine for policy enforcement using Apple's Screen Time APIs.
///
/// PolicyEngine is responsible for:
/// - Saving scheduled policies to App Group UserDefaults for extensions
/// - Scheduling DeviceActivityMonitor events for each restricted period
/// - Applying/clearing ManagedSettings shields based on current state
/// - Handling geofence-based restrictions (on/off campus)
/// - Managing smart transitions between periods
///
/// ## Architecture
/// PolicyEngine uses two main Apple APIs:
/// - **DeviceActivityCenter**: Schedules time-based monitoring events
/// - **ManagedSettingsStore**: Applies app/category shields
///
/// ## Data Flow
/// 1. `PolicySynchronizer` calls `processScheduledPolicies()`
/// 2. PolicyEngine saves data for extensions and schedules all periods
/// 3. `PawseMonitor` extension receives callbacks at period start/end
/// 4. `PawseMonitor` calls back to `applyRestrictionsForPeriod()` or `handlePeriodEnd()`
class PolicyEngine {

    // MARK: - Private Properties

    /// DeviceActivityCenter for scheduling monitoring events
    private static let activityCenter = DeviceActivityCenter()

    /// ManagedSettingsStore for applying app/category shields
    private static let store = ManagedSettingsStore(named: .individual)

    /// Prefix for period-specific activity names
    private static let periodActivityPrefix = "Pawse.Period."

    /// Activity name for exception expiry monitoring
    private static let exceptionActivityName = DeviceActivityName("Pawse.ExceptionExpiry")

    /// Event name for violation detection (blocked app usage during restricted period)
    private static let violationEventName = DeviceActivityEvent.Name("Pawse.Violation")

    /// Warning time before period ends (5 minutes) for additional compliance check
    private static let periodWarningTime = DateComponents(minute: 5)

    /// App Group key for the "needs full reprocess" flag.
    /// Set when device enforcement state is wiped (Screen Time revoked, cold launch)
    /// and cleared after a full processScheduledPolicies run completes.
    private static let needsReprocessKey = "Pawse_NeedsFullReprocess"

    /// Hash-based caches for token mappings — avoid re-decoding on every applyRules() call.
    /// Token mappings are written once during onboarding and never change during a school day.
    private static var cachedCategoryMappings: [String: ActivityCategoryToken]?
    private static var cachedCategoryMappingsHash: Int?
    private static var cachedAppMappings: [String: ApplicationToken]?
    private static var cachedAppMappingsHash: Int?

    /// Forces the next `processScheduledPolicies` call to skip the fast path and
    /// run the full processing pipeline (schedule re-registration, shield application).
    ///
    /// Call this when device enforcement state is wiped:
    /// - Screen Time authorization revoked (all schedules + shields cleared by iOS)
    /// - Cold app launch (schedules may not have survived force-quit)
    static func invalidateEnforcementState() {
        UserDefaults.appGroup?.set(true, forKey: needsReprocessKey)
        print("PolicyEngine: Enforcement state invalidated — next sync will force full reprocess.")
    }

    // MARK: - Main Entry Point

    /// Processes scheduled policies and sets up the day's restrictions.
    ///
    /// This is the main entry point called by PolicySynchronizer. It:
    /// 1. Saves the full response to App Group UserDefaults
    /// 2. Updates geofence boundary configuration
    /// 3. Clears existing monitoring schedules
    /// 4. Checks for bypass conditions (emergency, no school, allow_all, off-campus)
    /// 5. Schedules DeviceActivityMonitor events for each restricted period
    /// 6. Applies immediate restrictions if currently in a restricted period
    /// 7. Schedules exception expiry if applicable
    ///
    /// - Parameter response: The scheduled policies from the backend
    static func processScheduledPolicies(_ response: ScheduledPolicyResponse, force: Bool = false) async {
        print("PolicyEngine: Processing \(response.scheduledPolicies.count) scheduled policies for \(response.date)")

        // If Screen Time authorization is revoked, stop all enforcement.
        // Still save policies and update geofence so data is cached for when auth is restored,
        // but skip all DeviceActivity scheduling and ManagedSettings shield work.
        // Hammering these APIs when auth is revoked causes iOS to rate-limit the Screen Time
        // daemon, making the Settings toggle unresponsive for minutes.
        if AuthorizationCenter.shared.authorizationStatus != .approved {
            print("PolicyEngine: Screen Time not approved — saving data but skipping all enforcement")
            await saveScheduledPolicies(response)
            await MainActor.run {
                GeofenceManager.shared.updateGeoBoundary(response.geoBoundary)
            }
            return
        }

        // Fast path: skip all daemon work if policies are unchanged from the cached version.
        // BYPASS the fast path when enforcement state was invalidated (Screen Time revoked,
        // cold launch). In those cases the policies are identical but all DeviceActivity
        // schedules and ManagedSettings shields were wiped by iOS — we must re-register everything.
        let needsReprocess = UserDefaults.appGroup?.bool(forKey: needsReprocessKey) ?? false
        let cached = loadScheduledPolicies()
        if let cached, cached == response, !needsReprocess {
            print("PolicyEngine: Policies unchanged from cache — skipping daemon work.")
            await MainActor.run {
                GeofenceManager.shared.updateGeoBoundary(response.geoBoundary)
            }
            verifyCurrentShields(response)
            return
        }

        if needsReprocess {
            print("PolicyEngine: Enforcement state was invalidated — forcing full reprocess despite unchanged policies.")
            UserDefaults.appGroup?.set(false, forKey: needsReprocessKey)
        }

        // Step 1: Save to UserDefaults for extensions
        await saveScheduledPolicies(response)

        // Step 2: Update geofence boundary
        await MainActor.run {
            GeofenceManager.shared.updateGeoBoundary(response.geoBoundary)
        }

        // Step 3: Clear existing schedules
        clearAllMonitoring()

        // Step 3b: Schedule school-hours boundary for denyAppRemoval toggling
        if let timezone = response.schoolHours.timezoneObject {
            await scheduleSchoolHoursBoundary(
                schoolHours: response.schoolHours,
                date: response.date,
                timezone: timezone
            )
        }

        // Step 4: Check for bypass conditions
        // Emergency override and no-school day force-clear the removal lock.
        // Allow-all exception only clears shields; removal lock defers to school-hours check.
        if response.emergencyOverride {
            print("PolicyEngine: Emergency override active. Clearing all shields + removal lock.")
            clearAllShields(forceAllowRemoval: true)
            return
        }

        if response.noSchool == true {
            print("PolicyEngine: No school today. Clearing all shields + removal lock.")
            clearAllShields(forceAllowRemoval: true)
            return
        }

        if response.activeException?.type == "allow_all" {
            print("PolicyEngine: Allow-all exception active. Clearing shields (removal lock follows school hours).")
            clearAllShields()

            // Schedule exception expiry if applicable
            if let exception = response.activeException,
               let expiresAt = exception.expiresAt,
               !exception.isFullBypass,
               let tz = response.schoolHours.timezoneObject {
                await scheduleExceptionExpiry(expiresAt: expiresAt, timezone: tz)
            }
            return
        }

        // Step 4b: Check off-campus status
        if await isOffCampus() {
            print("PolicyEngine: Device is OFF-CAMPUS. Clearing all shields.")
            clearAllShields()
            return
        }

        // Step 5: Validate timezone
        guard let timezone = response.schoolHours.timezoneObject else {
            print("PolicyEngine: ERROR - Invalid timezone: \(response.schoolHours.timezone)")
            clearAllShields()
            return
        }

        // Step 6: Schedule each restricted period
        let now = TimeService.shared.now
        var currentPeriodPolicy: ScheduledPolicy? = nil

        // Violation detection events removed — tunnel DNS blocking is faster and more reliable.
        // Category mappings are no longer needed for DeviceActivity scheduling.

        for policy in response.scheduledPolicies {
            guard policy.shouldApplyRestrictions,
                  let startDate = policy.startDate(on: response.date, timezone: timezone),
                  let endDate = policy.endDate(on: response.date, timezone: timezone),
                  endDate > now else {
                continue
            }

            // Track current period for immediate application
            if startDate <= now && endDate > now {
                currentPeriodPolicy = policy
            }

            await scheduleMonitoringForPeriod(
                policy: policy,
                startDate: startDate,
                endDate: endDate,
                timezone: timezone
            )
        }

        // Step 7: Apply immediate restrictions if in a restricted period
        if let currentPolicy = currentPeriodPolicy {
            if force {
                // Force sync (exception granted/expired) — must apply updated shields immediately.
                // PawseMonitor won't fire until the next period boundary, so the main app is
                // the only actor that can apply exception-modified rules mid-period.
                print("PolicyEngine: Force sync — applying restrictions for '\(currentPolicy.periodName)' immediately.")
                applyRestrictions(from: currentPolicy)
            } else {
                // Normal sync — PawseMonitor already applied shields at the period boundary.
                // Just verify they're still present (safety net) without redundantly re-writing.
                print("PolicyEngine: Normal sync during '\(currentPolicy.periodName)'. Verifying shields only.")
                verifyCurrentShields(response)
            }
        } else {
            print("PolicyEngine: Not currently in a restricted period. Clearing shields.")
            clearAllShields()
        }

        // Step 8: Schedule exception expiry if applicable
        if let exception = response.activeException, let expiresAt = exception.expiresAt {
            await scheduleExceptionExpiry(expiresAt: expiresAt, timezone: timezone)
        }

        print("PolicyEngine: Processing complete.")
    }

    // MARK: - Storage

    /// Saves the scheduled policies to App Group UserDefaults.
    ///
    /// Both the full response and school hours are saved separately,
    /// allowing extensions to access the data they need.
    private static func saveScheduledPolicies(_ response: ScheduledPolicyResponse) async {
        guard let userDefaults = UserDefaults.appGroup else {
            print("PolicyEngine: CRITICAL - Failed to access App Group UserDefaults.")
            return
        }

        do {
            let encoder = JSONEncoder()
            encoder.dateEncodingStrategy = .iso8601

            let responseData = try encoder.encode(response)
            userDefaults.set(responseData, forKey: AppGroupConstants.scheduledPoliciesKey)

            let schoolHoursData = try encoder.encode(response.schoolHours)
            userDefaults.set(schoolHoursData, forKey: AppGroupConstants.schoolHoursKey)

            print("PolicyEngine: Saved ScheduledPolicyResponse to App Group (\(responseData.count) bytes).")
        } catch {
            print("PolicyEngine: CRITICAL - Failed to encode ScheduledPolicyResponse: \(error)")
        }
    }

    /// Loads scheduled policies from App Group UserDefaults.
    ///
    /// Called by extensions and internal methods to retrieve the current day's policies.
    ///
    /// - Returns: The cached ScheduledPolicyResponse, or nil if not available
    static func loadScheduledPolicies() -> ScheduledPolicyResponse? {
        guard let userDefaults = UserDefaults.appGroup,
              let data = userDefaults.data(forKey: AppGroupConstants.scheduledPoliciesKey) else {
            return nil
        }

        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try? decoder.decode(ScheduledPolicyResponse.self, from: data)
    }

    // MARK: - DeviceActivity Scheduling

    /// Schedules monitoring for a specific period.
    ///
    /// Creates a DeviceActivitySchedule that triggers `PawseMonitor.intervalDidStart()`
    /// when the period begins and `intervalDidEnd()` when it ends. Also sets up:
    /// - **Warning time**: Triggers `intervalWillEndWarning` 5 minutes before period ends
    ///   for additional compliance check opportunity
    ///
    /// - Parameters:
    ///   - policy: The scheduled policy containing period info and blocked categories
    ///   - startDate: When the period starts
    ///   - endDate: When the period ends
    ///   - timezone: The school's timezone
    private static func scheduleMonitoringForPeriod(
        policy: ScheduledPolicy,
        startDate: Date,
        endDate: Date,
        timezone: TimeZone
    ) async {
        let activityName = DeviceActivityName(rawValue: "\(periodActivityPrefix)\(policy.periodId)")
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timezone

        let startComponents = calendar.dateComponents([.hour, .minute, .second], from: startDate)
        let endComponents = calendar.dateComponents([.hour, .minute, .second], from: endDate)

        // Calculate if we have enough time for a warning (need at least 6 minutes for 5-min warning)
        let periodDuration = endDate.timeIntervalSince(startDate)
        let includeWarning = periodDuration >= 6 * 60

        let schedule = DeviceActivitySchedule(
            intervalStart: startComponents,
            intervalEnd: endComponents,
            repeats: false,
            warningTime: includeWarning ? periodWarningTime : nil
        )

        // Violation detection events removed — the VPN tunnel catches restricted app
        // usage via DNS in milliseconds, making the 60-second DeviceActivity threshold
        // redundant. Removing events reduces iOS background usage tracking overhead
        // and eliminates a source of auth status flicker during re-registration.

        do {
            try activityCenter.startMonitoring(activityName, during: schedule)

            let warningStr = includeWarning ? " (with 5-min warning)" : ""
            print("PolicyEngine: Scheduled period '\(policy.periodId)' from \(startDate.formatted(date: .omitted, time: .shortened)) to \(endDate.formatted(date: .omitted, time: .shortened))\(warningStr)")

            // Schedule compliance checkpoints within this period
            PolicyEngine.scheduleCheckpoints(
                periodId: policy.periodId,
                startDate: startDate,
                endDate: endDate
            )
        } catch {
            print("PolicyEngine: ERROR - Failed to schedule period '\(policy.periodId)': \(error.localizedDescription)")
        }
    }

    /// Schedules a monitoring event for exception expiry.
    ///
    /// When a teacher grants a temporary exception, this schedules an event
    /// to trigger policy re-evaluation when the exception expires.
    ///
    /// - Parameter expiresAt: When the exception expires
    private static func scheduleExceptionExpiry(expiresAt: Date, timezone: TimeZone) async {
        activityCenter.stopMonitoring([exceptionActivityName])

        guard expiresAt > Date() else {
            print("PolicyEngine: Exception already expired, not scheduling.")
            return
        }

        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timezone
        let startComponents = calendar.dateComponents([.hour, .minute, .second], from: expiresAt)
        let endComponents = calendar.dateComponents([.hour, .minute, .second], from: expiresAt.addingTimeInterval(60))

        let schedule = DeviceActivitySchedule(
            intervalStart: startComponents,
            intervalEnd: endComponents,
            repeats: false
        )

        do {
            try activityCenter.startMonitoring(exceptionActivityName, during: schedule)
            print("PolicyEngine: Scheduled exception expiry at \(expiresAt.formatted())")
        } catch {
            print("PolicyEngine: ERROR - Failed to schedule exception expiry: \(error.localizedDescription)")
        }
    }

    /// Schedules a single DeviceActivity spanning school hours for denyAppRemoval toggling.
    ///
    /// `intervalDidStart` fires at school start → `denyAppRemoval = true`
    /// `intervalDidEnd` fires at school end → `denyAppRemoval = false`
    ///
    /// - Parameters:
    ///   - schoolHours: The school's operating hours
    ///   - date: The date string (YYYY-MM-DD) for the schedule
    ///   - timezone: The school's timezone
    private static func scheduleSchoolHoursBoundary(
        schoolHours: SchoolHours,
        date: String,
        timezone: TimeZone
    ) async {
        let calendar = Calendar.current
        let now = TimeService.shared.now

        // Parse school hours start/end into Date objects for today
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd HH:mm"
        formatter.timeZone = timezone

        guard let startDate = formatter.date(from: "\(date) \(schoolHours.start)"),
              let endDate = formatter.date(from: "\(date) \(schoolHours.end)") else {
            print("PolicyEngine: Could not parse school hours for boundary scheduling.")
            return
        }

        // Only schedule if end is still in the future
        guard endDate > now else {
            print("PolicyEngine: School hours already ended — skipping boundary schedule.")
            return
        }

        let startComponents = calendar.dateComponents([.hour, .minute], from: startDate)
        let endComponents = calendar.dateComponents([.hour, .minute], from: endDate)

        let activityName = DeviceActivityName(AppGroupConstants.schoolHoursActivityName)
        let schedule = DeviceActivitySchedule(
            intervalStart: startComponents,
            intervalEnd: endComponents,
            repeats: false
        )

        do {
            try activityCenter.startMonitoring(activityName, during: schedule)
            print("PolicyEngine: Scheduled school-hours boundary \(schoolHours.start) → \(schoolHours.end)")
        } catch {
            print("PolicyEngine: ERROR scheduling school hours boundary: \(error.localizedDescription)")
        }

        // If already within school hours, ensure lock is active immediately
        if startDate <= now {
            store.application.denyAppRemoval = true
            print("PolicyEngine: Already within school hours — denyAppRemoval set to true.")
        }
    }

    /// Schedules compliance checkpoints at 15-minute intervals within a period.
    ///
    /// Each checkpoint triggers PawseMonitor's `intervalDidStart`, where it checks
    /// all permissions (Screen Time, notifications, location) and writes fresh
    /// status to App Group. The 15-minute interval is the minimum DeviceActivity allows.
    ///
    /// - Parameters:
    ///   - periodId: The period's MongoDB ID
    ///   - startDate: Period start time
    ///   - endDate: Period end time
    static func scheduleCheckpoints(periodId: String, startDate: Date, endDate: Date) {
        let center = DeviceActivityCenter()
        let calendar = Calendar.current
        let checkpointInterval: TimeInterval = 15 * 60 // 15 minutes

        // Clear any existing checkpoints for this period
        let existingActivities = center.activities
        let checkpointPrefix = "\(AppGroupConstants.checkpointActivityPrefix)\(periodId)."
        let oldCheckpoints = existingActivities.filter { $0.rawValue.hasPrefix(checkpointPrefix) }
        if !oldCheckpoints.isEmpty {
            center.stopMonitoring(oldCheckpoints)
        }

        // Calculate checkpoint boundaries
        var checkpointStart = startDate
        var index = 0

        while checkpointStart.addingTimeInterval(checkpointInterval) <= endDate.addingTimeInterval(5 * 60) {
            let checkpointEnd = checkpointStart.addingTimeInterval(checkpointInterval)
            let activityName = DeviceActivityName("\(checkpointPrefix)\(index)")

            let startComponents = calendar.dateComponents([.hour, .minute, .second], from: checkpointStart)
            let endComponents = calendar.dateComponents([.hour, .minute, .second], from: checkpointEnd)

            let schedule = DeviceActivitySchedule(
                intervalStart: startComponents,
                intervalEnd: endComponents,
                repeats: false
            )

            do {
                try center.startMonitoring(activityName, during: schedule)
                print("[PolicyEngine] Scheduled checkpoint \(index) for period \(periodId): \(startComponents.hour ?? 0):\(String(format: "%02d", startComponents.minute ?? 0)) - \(endComponents.hour ?? 0):\(String(format: "%02d", endComponents.minute ?? 0))")
            } catch {
                print("[PolicyEngine] Failed to schedule checkpoint \(index): \(error)")
                break // Hit limit or intervalTooShort
            }

            checkpointStart = checkpointEnd
            index += 1
        }
    }

    /// Clears all existing monitoring schedules.
    private static func clearAllMonitoring() {
        let allActivities = activityCenter.activities
        if !allActivities.isEmpty {
            activityCenter.stopMonitoring(allActivities)
            print("PolicyEngine: Cleared \(allActivities.count) existing monitoring schedules.")
        }
    }

    // MARK: - Restriction Application

    /// Applies restrictions from a scheduled policy.
    ///
    /// - Parameter policy: The policy containing the rules to apply
    static func applyRestrictions(from policy: ScheduledPolicy) {
        guard policy.isRestricted, let finalRules = policy.finalRules else {
            print("PolicyEngine: Policy '\(policy.periodName)' has no restrictions. Clearing shields.")
            clearAllShields()
            return
        }

        applyRules(finalRules)
        store.application.denyAppRemoval = true  // Defense-in-depth: always lock during restricted periods
        print("PolicyEngine: Applied restrictions for '\(policy.periodName)'")
    }

    /// Applies restrictions for a period by ID.
    ///
    /// Called by PawseMonitor when a scheduled interval starts.
    /// Looks up the policy and applies its rules.
    ///
    /// - Parameter periodId: The period ID from the activity name
    static func applyRestrictionsForPeriod(periodId: String) {
        guard let response = loadScheduledPolicies(),
              let policy = response.scheduledPolicies.first(where: { $0.periodId == periodId }) else {
            print("PolicyEngine: Could not find policy for period '\(periodId)'. Clearing shields.")
            clearAllShields()
            return
        }

        // Check bypass conditions
        if response.shouldBypassAllRestrictions {
            print("PolicyEngine: Bypass active. Not applying restrictions for '\(periodId)'.")
            clearAllShields()
            return
        }

        // Check off-campus status
        if isOffCampusSync() {
            print("PolicyEngine: Device is OFF-CAMPUS. Not applying restrictions for '\(periodId)'.")
            clearAllShields()
            return
        }

        applyRestrictions(from: policy)
    }

    /// Applies the final rules to ManagedSettingsStore.
    ///
    /// Translates rule keys to actual tokens and applies block/allow logic:
    /// - Blocked items form the base restriction set
    /// - Allowed items are subtracted from blocks (allow overrides block)
    ///
    /// - Parameter rules: The FinalRules containing block and allow lists
    private static func applyRules(_ rules: FinalRules) {
        guard let userDefaults = UserDefaults.appGroup else {
            print("PolicyEngine: Cannot apply rules - UserDefaults unavailable.")
            clearAllShields()
            return
        }

        // Load token mappings
        let categoryMappings = loadCategoryMappings(from: userDefaults)
        let appMappings = loadAppMappings(from: userDefaults)

        // Translate keys to tokens
        let baseAppsToBlock = Set(rules.block.appKeys.compactMap { appMappings[$0] })
        let baseCategoriesToBlock = Set(rules.block.categoryKeys.compactMap { categoryMappings[$0] })

        let appsToAllow = Set(rules.allow.appKeys.compactMap { appMappings[$0] })
        let categoriesToAllow = Set(rules.allow.categoryKeys.compactMap { categoryMappings[$0] })

        // Calculate final sets: block - allow = final block
        let finalAppsToBlock = baseAppsToBlock.subtracting(appsToAllow)
        let finalCategoriesToBlock = baseCategoriesToBlock.subtracting(categoriesToAllow)

        // Apply to ManagedSettingsStore
        store.shield.applications = finalAppsToBlock.isEmpty ? nil : finalAppsToBlock
        store.shield.applicationCategories = finalCategoriesToBlock.isEmpty
            ? nil
            : .specific(finalCategoriesToBlock, except: appsToAllow)

        print("PolicyEngine: Applied \(finalAppsToBlock.count) app blocks, \(finalCategoriesToBlock.count) category blocks")
    }

    /// Clears all shields. Conditionally preserves the app removal lock during school hours.
    ///
    /// - Parameter forceAllowRemoval: When `true`, unconditionally sets `denyAppRemoval = false`
    ///   (used for emergency override and no-school day). When `false` (default), defers to
    ///   the school-hours check — `denyAppRemoval` stays `true` if within school hours.
    static func clearAllShields(forceAllowRemoval: Bool = false) {
        store.shield.applications = nil
        store.shield.applicationCategories = nil
        store.shield.webDomains = nil

        if forceAllowRemoval {
            store.application.denyAppRemoval = false
            print("PolicyEngine: All shields cleared, app removal allowed (forced).")
        } else {
            let withinSchoolHours = loadScheduledPolicies()?.schoolHours
                .isWithinSchoolHours(Date()) ?? false
            store.application.denyAppRemoval = withinSchoolHours
            print("PolicyEngine: Shields cleared, denyAppRemoval=\(withinSchoolHours) (school hours check).")
        }
    }

    // MARK: - Geofence Checks

    /// Checks if device is off-campus (async version).
    ///
    /// Uses GeofenceManager for real-time location checking.
    /// Returns false (assume on-campus) if no geofence is configured.
    @MainActor
    private static func isOffCampus() async -> Bool {
        let geofenceManager = GeofenceManager.shared

        // No geofence configured = assume on-campus
        guard geofenceManager.isGeofenceConfigured else {
            return false
        }

        // Use cached status if available
        if let isOnCampus = geofenceManager.isOnCampus {
            return !isOnCampus
        }

        // No location yet = assume on-campus (conservative)
        return false
    }

    /// Checks if device is off-campus (sync version).
    ///
    /// Reads from cached UserDefaults value for use in non-async contexts
    /// like extension callbacks.
    private static func isOffCampusSync() -> Bool {
        guard let userDefaults = UserDefaults.appGroup else {
            return false
        }

        // No geofence configured = assume on-campus
        guard userDefaults.data(forKey: AppGroupConstants.geoBoundaryKey) != nil else {
            return false
        }

        // Read cached status
        if let isOnCampus = userDefaults.object(forKey: AppGroupConstants.isOnCampusKey) as? Bool {
            return !isOnCampus
        }

        // No status = assume on-campus
        return false
    }

    // MARK: - Smart Transitions

    /// Handles period end events from PawseMonitor.
    ///
    /// Checks if another restricted period is now active and applies
    /// its restrictions, or clears shields if no restrictions apply.
    /// This enables seamless back-to-back restricted periods.
    ///
    /// - Parameter periodId: The period that just ended
    static func handlePeriodEnd(periodId: String) {
        guard let response = loadScheduledPolicies(),
              let timezone = response.schoolHours.timezoneObject else {
            clearAllShields()
            return
        }

        // Check off-campus status
        if isOffCampusSync() {
            print("PolicyEngine: Period '\(periodId)' ended. Device is OFF-CAMPUS. Clearing shields.")
            clearAllShields()
            return
        }

        let now = TimeService.shared.now

        // Find any currently active restricted period
        let currentPeriod = response.scheduledPolicies.first { policy in
            guard policy.shouldApplyRestrictions,
                  let start = policy.startDate(on: response.date, timezone: timezone),
                  let end = policy.endDate(on: response.date, timezone: timezone) else {
                return false
            }
            return start <= now && end > now
        }

        if let nextPolicy = currentPeriod {
            print("PolicyEngine: Period '\(periodId)' ended, but '\(nextPolicy.periodName)' is now active. Applying directly.")
            applyRestrictions(from: nextPolicy)
        } else {
            print("PolicyEngine: Period '\(periodId)' ended, no other restricted period active. Clearing shields.")
            clearAllShields()
        }
    }

    // MARK: - Shield Verification

    /// Verifies shields match what the current period requires.
    ///
    /// Called as a safety net during fast-path processing. If shields should be
    /// active but aren't (e.g., because PawseMonitor's `intervalDidStart` failed
    /// to fire due to a DeviceActivity scheduling race), this re-applies them.
    ///
    /// This is a lightweight operation — one store read + optional write — that
    /// does NOT involve DeviceActivity daemon work (no monitoring scheduling).
    ///
    /// - Parameter response: The current scheduled policy response
    private static func verifyCurrentShields(_ response: ScheduledPolicyResponse) {
        guard let timezone = response.schoolHours.timezoneObject else { return }

        if response.shouldBypassAllRestrictions || isOffCampusSync() { return }

        let now = TimeService.shared.now

        let currentPolicy = response.scheduledPolicies.first { policy in
            guard policy.shouldApplyRestrictions,
                  let start = policy.startDate(on: response.date, timezone: timezone),
                  let end = policy.endDate(on: response.date, timezone: timezone) else {
                return false
            }
            return start <= now && end > now
        }

        guard let policy = currentPolicy else { return }

        // Check if shields are actually applied
        let hasAppShields = store.shield.applications?.isEmpty == false
        let hasCategoryShields: Bool
        if case .specific(let cats, _) = store.shield.applicationCategories {
            hasCategoryShields = !cats.isEmpty
        } else {
            hasCategoryShields = false
        }

        if !hasAppShields && !hasCategoryShields {
            print("PolicyEngine: SAFETY NET — shields missing during '\(policy.periodName)'. Re-applying.")
            applyRestrictions(from: policy)
        }
    }

    /// Attempts to recover shields when the compliance check detects they're missing.
    ///
    /// Called by DashboardViewModel as a last resort before flagging `.shieldsRemoved`.
    /// Loads cached policies, finds the current restricted period, and applies shields.
    ///
    /// - Returns: `true` if recovery was attempted (shields re-applied), `false` if
    ///   no restricted period is active or a bypass condition prevents application
    static func attemptShieldRecovery() -> Bool {
        guard let response = loadScheduledPolicies(),
              let timezone = response.schoolHours.timezoneObject else {
            return false
        }

        if response.shouldBypassAllRestrictions || isOffCampusSync() {
            return false
        }

        let now = TimeService.shared.now

        let currentPolicy = response.scheduledPolicies.first { policy in
            guard policy.shouldApplyRestrictions,
                  let start = policy.startDate(on: response.date, timezone: timezone),
                  let end = policy.endDate(on: response.date, timezone: timezone) else {
                return false
            }
            return start <= now && end > now
        }

        guard let policy = currentPolicy else {
            print("PolicyEngine: Shield recovery — no restricted period currently active.")
            return false
        }

        print("PolicyEngine: SHIELD RECOVERY — applying restrictions for '\(policy.periodName)'")
        applyRestrictions(from: policy)
        return true
    }

    // MARK: - Token Mapping Helpers

    /// Loads category token mappings from UserDefaults.
    private static func loadCategoryMappings(from userDefaults: UserDefaults) -> [String: ActivityCategoryToken] {
        guard let data = userDefaults.data(forKey: AppGroupConstants.finalizedCategoryMappingsKey) else {
            return [:]
        }

        let hash = data.hashValue
        if hash == cachedCategoryMappingsHash, let cached = cachedCategoryMappings {
            return cached
        }

        guard let rawMappings = try? JSONDecoder().decode([String: Data].self, from: data) else {
            return [:]
        }

        let result = rawMappings.compactMapValues { tokenData in
            try? JSONDecoder().decode(ActivityCategoryToken.self, from: tokenData)
        }
        cachedCategoryMappings = result
        cachedCategoryMappingsHash = hash
        return result
    }

    /// Loads application token mappings from UserDefaults.
    private static func loadAppMappings(from userDefaults: UserDefaults) -> [String: ApplicationToken] {
        guard let data = userDefaults.data(forKey: AppGroupConstants.finalizedAppMappingsKey) else {
            return [:]
        }

        let hash = data.hashValue
        if hash == cachedAppMappingsHash, let cached = cachedAppMappings {
            return cached
        }

        guard let rawMappings = try? JSONDecoder().decode([String: Data].self, from: data) else {
            return [:]
        }

        let result = rawMappings.compactMapValues { tokenData in
            try? JSONDecoder().decode(ApplicationToken.self, from: tokenData)
        }
        cachedAppMappings = result
        cachedAppMappingsHash = hash
        return result
    }
}
