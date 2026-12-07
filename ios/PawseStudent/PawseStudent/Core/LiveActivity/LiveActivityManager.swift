/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file LiveActivityManager.swift
 * @description Manages Live Activity lifecycle for lock screen and Dynamic Island.
 *              Displays current period status, countdown, and restriction state.
 * @module Core/LiveActivity
 */

import ActivityKit
import Foundation
import WidgetKit

// MARK: - LiveActivityManager

/// Singleton manager for Live Activity lifecycle on lock screen and Dynamic Island.
///
/// Handles starting, updating, and ending Live Activities that show:
/// - Current period name and number
/// - Time remaining with countdown
/// - Restriction status (Locked In / Free Time)
/// - Progress through the period
///
/// Automatically cleans up duplicate activities and manages push token registration.
@MainActor
class LiveActivityManager: ObservableObject {
    /// Shared singleton instance
    static let shared = LiveActivityManager()

    /// The currently active Live Activity, if any
    @Published private(set) var currentActivity: Activity<PawseLiveActivityAttributes>?
    /// Whether there is an active Live Activity
    @Published private(set) var isActivityActive: Bool = false

    /// Timer for periodic countdown updates
    private var updateTimer: Timer?

    /// Master kill switch — set to `true` to disable all Live Activity functionality.
    /// The Live Activity extension's watchdog timeout ("Watchdog provision violated for
    /// getActivities(2)") causes a crash loop where chronod repeatedly spawns and kills
    /// the extension, burning CPU. Disabled until the extension is optimized.
    private static let isDisabled = true

    private init() {
        guard !Self.isDisabled else { return }
        checkForExistingActivity()
    }

    // MARK: - Public Interface

    /// Start or update a Live Activity for the current school period
    /// If an activity already exists, it will be updated instead of replaced
    func startActivity(
        studentName: String,
        schoolName: String,
        periodName: String,
        periodNumber: String?,
        teacherName: String?,
        startTime: Date,
        endTime: Date,
        isRestricted: Bool,
        policyName: String? = nil,
        activeException: String? = nil,
        isEmergencyMode: Bool = false,
        isOffCampus: Bool = false
    ) {
        guard !Self.isDisabled else { return }
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

        // Don't start Live Activities until setup is complete
        guard UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey) else {
            print("LiveActivityManager: Skipping - setup not complete")
            return
        }

        // Emergency mode uses a special content state with distinct UI
        if isEmergencyMode {
            let contentState = PawseLiveActivityAttributes.ContentState.emergencyOverride()
            let activityContent = ActivityContent(
                state: contentState,
                staleDate: nil // Emergency mode has no defined end time
            )

            startOrUpdateActivityWithContent(
                activityContent,
                studentName: studentName,
                schoolName: schoolName,
                periodName: "Emergency Mode",
                startTime: startTime,
                endTime: endTime,
                skipTimer: true, // No timer for emergency mode
                isOffCampus: false
            )
            return
        }

        // Truncate period name for widget display constraints
        let displayName = Self.truncatePeriodName(periodName)

        let contentState: PawseLiveActivityAttributes.ContentState
        if isOffCampus {
            // Off campus: show unrestricted state with special "Off Campus" status
            // Preserves period info so student knows when class ends
            contentState = .offCampus(
                periodName: displayName,
                periodNumber: periodNumber,
                startTime: startTime,
                endTime: endTime
            )
        } else if isRestricted {
            contentState = .restricted(
                periodName: displayName,
                periodNumber: periodNumber,
                teacherName: teacherName,
                startTime: startTime,
                endTime: endTime,
                policyName: policyName,
                activeException: activeException
            )
        } else if let exception = activeException {
            // Teacher exception active - show exception state instead of "Free Time"
            contentState = .exception(
                periodName: displayName,
                periodNumber: periodNumber,
                teacherName: teacherName,
                startTime: startTime,
                endTime: endTime,
                exceptionDescription: exception
            )
        } else {
            contentState = .unrestricted(
                periodName: displayName,
                startTime: startTime,
                endTime: endTime
            )
        }

        let activityContent = ActivityContent(
            state: contentState,
            staleDate: endTime.addingTimeInterval(60)
        )

        startOrUpdateActivityWithContent(
            activityContent,
            studentName: studentName,
            schoolName: schoolName,
            periodName: periodName,
            startTime: startTime,
            endTime: endTime,
            skipTimer: false,
            isOffCampus: isOffCampus
        )
    }

    /// Start a lightweight Live Activity during onboarding setup.
    /// Bypasses the setupCompleted check. Serves as a persistent "return to Pawse"
    /// button on the Lock Screen and Dynamic Island during the mapping flow.
    func startSetupActivity(studentName: String, schoolName: String) {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }

        let now = Date()
        let contentState = PawseLiveActivityAttributes.ContentState(
            periodName: "Setting up Pawse",
            timeRemaining: "",
            startTime: now,
            endTime: now.addingTimeInterval(30 * 60), // 30 min placeholder
            isRestricted: false,
            statusText: "Tap to return",
            teacherName: nil,
            periodNumber: nil,
            policyName: nil,
            activeException: nil,
            isEmergencyMode: false,
            isOffCampus: false
        )

        let activityContent = ActivityContent(
            state: contentState,
            staleDate: nil
        )

        startOrUpdateActivityWithContent(
            activityContent,
            studentName: studentName,
            schoolName: schoolName,
            periodName: "Setup",
            startTime: now,
            endTime: now.addingTimeInterval(30 * 60),
            skipTimer: true
        )
    }

    /// Internal helper to start or update an activity with given content
    private func startOrUpdateActivityWithContent(
        _ activityContent: ActivityContent<PawseLiveActivityAttributes.ContentState>,
        studentName: String,
        schoolName: String,
        periodName: String,
        startTime: Date,
        endTime: Date,
        skipTimer: Bool,
        isOffCampus: Bool = false
    ) {
        // Check ALL activities from iOS, not just our cached reference
        // This handles race conditions during period transitions
        let allActivities = Activity<PawseLiveActivityAttributes>.activities

        // Find any active activity to update (prefer our cached one if it's still active)
        let activeActivity: Activity<PawseLiveActivityAttributes>? = {
            // First check our cached reference
            if let cached = currentActivity, cached.activityState == .active {
                return cached
            }
            // Fall back to any active activity from iOS
            return allActivities.first { $0.activityState == .active }
        }()

        if let existingActivity = activeActivity {
            // Update the existing activity instead of creating a new one
            currentActivity = existingActivity
            isActivityActive = true
            Task {
                await existingActivity.update(activityContent)
                print("LiveActivityManager: Updated existing activity for '\(periodName)'")
            }

            if !skipTimer {
                startUpdateTimer(startTime: startTime, endTime: endTime)
            } else {
                stopUpdateTimer()
            }

            // Clean up any other stale activities
            Task {
                for activity in allActivities where activity.id != existingActivity.id {
                    if activity.activityState != .ended {
                        await activity.end(nil, dismissalPolicy: .immediate)
                        print("LiveActivityManager: Cleaned up stale activity")
                    }
                }
            }
            return
        }

        // End any stale/dismissed activities before creating a new one
        // This prevents duplicates when the old activity hasn't fully dismissed
        Task {
            for activity in allActivities {
                if activity.activityState != .ended {
                    await activity.end(nil, dismissalPolicy: .immediate)
                    print("LiveActivityManager: Ended stale activity before creating new one")
                }
            }
        }

        // No existing active activity - create a new one
        let attributes = PawseLiveActivityAttributes(
            studentName: studentName,
            schoolName: schoolName
        )

        do {
            let activity = try Activity.request(
                attributes: attributes,
                content: activityContent,
                pushType: .token
            )

            currentActivity = activity
            isActivityActive = true
            print("LiveActivityManager: Started new activity for '\(periodName)'")

            // Listen for push token updates
            Task {
                for await pushToken in activity.pushTokenUpdates {
                    let tokenString = pushToken.map { String(format: "%02x", $0) }.joined()
                    await sendPushTokenToBackend(tokenString)
                }
            }

            if !skipTimer {
                startUpdateTimer(startTime: startTime, endTime: endTime)
            }

        } catch {
            print("LiveActivityManager: Failed to start activity: \(error.localizedDescription)")
        }
    }

    /// Update the current Live Activity with new period info.
    /// Falls back to starting a fresh activity if the current one is no longer active.
    func updateActivity(
        periodName: String,
        periodNumber: String?,
        teacherName: String?,
        startTime: Date,
        endTime: Date,
        isRestricted: Bool,
        policyName: String? = nil,
        activeException: String? = nil,
        isEmergencyMode: Bool = false,
        isOffCampus: Bool = false
    ) async {
        guard !Self.isDisabled else { return }
        guard let activity = currentActivity, activity.activityState == .active else {
            // Activity is no longer active — reset state and start a fresh one
            print("LiveActivityManager: Current activity is stale/ended. Starting fresh.")
            currentActivity = nil
            isActivityActive = false
            let studentName = UserDefaults.appGroup?.string(forKey: "student_first_name") ?? "Student"
            let schoolName = UserDefaults.appGroup?.string(forKey: "school_name") ?? ""
            startActivity(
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
                isEmergencyMode: isEmergencyMode,
                isOffCampus: isOffCampus
            )
            return
        }

        // Emergency mode uses a special content state with distinct UI
        if isEmergencyMode {
            let contentState = PawseLiveActivityAttributes.ContentState.emergencyOverride()
            let activityContent = ActivityContent(
                state: contentState,
                staleDate: nil // Emergency mode has no defined end time
            )
            await activity.update(activityContent)
            stopUpdateTimer() // No timer for emergency mode
            print("LiveActivityManager: Updated to emergency mode")
            return
        }

        // Truncate period name for widget display constraints
        let displayName = Self.truncatePeriodName(periodName)

        let contentState: PawseLiveActivityAttributes.ContentState
        if isOffCampus {
            // Off campus: show unrestricted state with special "Off Campus" status
            // Preserves period info so student knows when class ends
            contentState = .offCampus(
                periodName: displayName,
                periodNumber: periodNumber,
                startTime: startTime,
                endTime: endTime
            )
        } else if isRestricted {
            contentState = .restricted(
                periodName: displayName,
                periodNumber: periodNumber,
                teacherName: teacherName,
                startTime: startTime,
                endTime: endTime,
                policyName: policyName,
                activeException: activeException
            )
        } else if let exception = activeException {
            // Teacher exception active - show exception state instead of "Free Time"
            contentState = .exception(
                periodName: displayName,
                periodNumber: periodNumber,
                teacherName: teacherName,
                startTime: startTime,
                endTime: endTime,
                exceptionDescription: exception
            )
        } else {
            contentState = .unrestricted(
                periodName: displayName,
                startTime: startTime,
                endTime: endTime
            )
        }

        let activityContent = ActivityContent(
            state: contentState,
            staleDate: endTime.addingTimeInterval(60)
        )

        await activity.update(activityContent)
        startUpdateTimer(startTime: startTime, endTime: endTime, isOffCampus: isOffCampus)

        // Also refresh home screen and Control Center widgets
        WidgetCenter.shared.reloadAllTimelines()
    }

    /// End the current Live Activity
    func endActivity(dismissalPolicy: ActivityUIDismissalPolicy = .immediate) async {
        guard let activity = currentActivity else { return }

        let now = Date()
        let finalState = PawseLiveActivityAttributes.ContentState(
            periodName: "School Day Ended",
            timeRemaining: "Done",
            startTime: now,
            endTime: now,
            isRestricted: false,
            statusText: "See you tomorrow!",
            teacherName: nil,
            periodNumber: nil,
            policyName: nil,
            activeException: nil
        )

        let finalContent = ActivityContent(
            state: finalState,
            staleDate: Date()
        )

        await activity.end(finalContent, dismissalPolicy: dismissalPolicy)

        currentActivity = nil
        isActivityActive = false
        stopUpdateTimer()

        // Clear push token from backend since activity is ending
        await clearPushTokenFromBackend()
    }

    /// End all Pawse activities (cleanup)
    func endAllActivities() async {
        for activity in Activity<PawseLiveActivityAttributes>.activities {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
        currentActivity = nil
        isActivityActive = false
        stopUpdateTimer()

        // Clear push token from backend since all activities are ending
        await clearPushTokenFromBackend()
    }

    // MARK: - Private Methods

    /// Checks for and cleans up any existing activities on init.
    /// Ends all activities if outside school hours. Otherwise keeps
    /// only the most recent active activity and ends duplicates.
    private func checkForExistingActivity() {
        let activities = Activity<PawseLiveActivityAttributes>.activities

        // If outside school hours, end all lingering activities immediately
        if !isWithinSchoolHours() {
            guard !activities.isEmpty else { return }
            print("LiveActivityManager: Outside school hours on init — ending all activities")
            Task {
                for activity in activities where activity.activityState != .ended {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
                currentActivity = nil
                isActivityActive = false
            }
            return
        }

        // If there are multiple activities, keep only the most recent one
        if activities.count > 1 {
            print("LiveActivityManager: Found \(activities.count) activities - cleaning up duplicates")
            Task {
                // Sort by most recent and keep only the first active one
                var keptOne = false
                for activity in activities {
                    if !keptOne && activity.activityState == .active {
                        currentActivity = activity
                        isActivityActive = true
                        keptOne = true
                    } else {
                        // End duplicate activities
                        await activity.end(nil, dismissalPolicy: .immediate)
                    }
                }
            }
        } else if let existing = activities.first, existing.activityState == .active {
            currentActivity = existing
            isActivityActive = true
        }
    }

    /// Starts a timer to update the activity's time remaining every minute.
    /// Also checks school hours — if school has ended, the activity is dismissed.
    /// Period transitions are handled by DashboardViewModel calling startActivity()
    /// with the new period info, which updates the existing activity.
    private func startUpdateTimer(startTime: Date, endTime: Date, isOffCampus: Bool = false) {
        stopUpdateTimer()

        updateTimer = Timer.scheduledTimer(withTimeInterval: 60, repeats: true) { [weak self] _ in
            Task { @MainActor in
                guard let self = self, let activity = self.currentActivity else { return }

                // End the Live Activity if we're outside school hours
                if !self.isWithinSchoolHours() {
                    print("LiveActivityManager: Outside school hours — ending activity")
                    await self.endActivity()
                    return
                }

                // Don't auto-end - let DashboardViewModel handle period transitions
                // This prevents race conditions when one period ends and another begins
                // The next startActivity() call will update this activity with new period info
                guard Date() < endTime else {
                    // Period has ended, stop updating but don't end the activity
                    // DashboardViewModel will either update it with the next period
                    // or end it if school has ended
                    return
                }

                let currentState = activity.content.state
                let updatedState = PawseLiveActivityAttributes.ContentState(
                    periodName: currentState.periodName,
                    timeRemaining: Self.formatTimeRemaining(until: endTime),
                    startTime: startTime,
                    endTime: endTime,
                    isRestricted: currentState.isRestricted,
                    statusText: currentState.statusText,
                    teacherName: currentState.teacherName,
                    periodNumber: currentState.periodNumber,
                    policyName: currentState.policyName,
                    activeException: currentState.activeException,
                    isEmergencyMode: currentState.isEmergencyMode,
                    isOffCampus: currentState.isOffCampus
                )

                let content = ActivityContent(
                    state: updatedState,
                    staleDate: endTime.addingTimeInterval(60)
                )

                await activity.update(content)
            }
        }
    }

    /// Checks if current time is within school hours using cached schedule data.
    ///
    /// Loads the cached `ScheduledPolicyResponse` from App Group UserDefaults
    /// and checks the school hours. Returns `false` if no cached data exists
    /// (conservative — if we don't know, assume school is over so the
    /// Live Activity doesn't linger indefinitely).
    private func isWithinSchoolHours() -> Bool {
        guard let userDefaults = UserDefaults.appGroup,
              let data = userDefaults.data(forKey: AppGroupConstants.scheduledPoliciesKey) else {
            return false
        }

        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        guard let response = try? decoder.decode(ScheduledPolicyResponse.self, from: data) else {
            return false
        }

        return response.schoolHours.isWithinSchoolHours(Date())
    }

    /// Stops the update timer.
    private func stopUpdateTimer() {
        updateTimer?.invalidate()
        updateTimer = nil
    }

    /// Formats time remaining as a human-readable string.
    private static func formatTimeRemaining(until endTime: Date) -> String {
        let remaining = endTime.timeIntervalSince(Date())
        guard remaining > 0 else { return "Ending" }

        let minutes = Int(remaining / 60)
        if minutes < 60 {
            return "\(minutes) min"
        } else {
            let hours = minutes / 60
            let mins = minutes % 60
            return "\(hours)h \(mins)m"
        }
    }

    /// Truncates a period name for Live Activity display.
    ///
    /// Dynamic Island and lock screen have limited space. This function:
    /// - Keeps common prefixes (AP, IB, Honors)
    /// - Truncates to max 25 characters with ellipsis
    /// - Preserves meaningful words over partial cuts
    ///
    /// - Parameter name: The full period/class name
    /// - Returns: A display-friendly truncated name
    static func truncatePeriodName(_ name: String) -> String {
        let maxLength = 25

        // If already short enough, return as-is
        guard name.count > maxLength else { return name }

        // Try to find a good break point (space) before the limit
        let truncated = String(name.prefix(maxLength))
        if let lastSpace = truncated.lastIndex(of: " ") {
            let distance = truncated.distance(from: truncated.startIndex, to: lastSpace)
            // Only use the space break if it's not too early (at least 15 chars)
            if distance >= 15 {
                return String(truncated[..<lastSpace]) + "…"
            }
        }

        // Otherwise hard truncate
        return String(name.prefix(maxLength - 1)) + "…"
    }

    /// Sends the Live Activity push token to the backend for remote updates.
    ///
    /// This enables the backend to send push updates to the Live Activity,
    /// allowing period changes and exception notifications to appear on the
    /// lock screen even when the app isn't running.
    ///
    /// - Parameter token: The hex-encoded push token from ActivityKit.
    private func sendPushTokenToBackend(_ token: String) async {
        print("[LiveActivityManager] Registering Live Activity push token with backend...")

        do {
            let appServices = AppServices()
            try await appServices.apiService.registerPushTokens(
                pushToken: nil,
                liveActivityPushToken: token
            )
            print("[LiveActivityManager] Successfully registered Live Activity push token")
        } catch {
            // Log but don't throw - Live Activity still works locally without remote updates
            print("[LiveActivityManager] Failed to register Live Activity push token: \(error.localizedDescription)")
        }
    }

    /// Clears the Live Activity push token from the backend when activity ends.
    ///
    /// Called when the Live Activity is dismissed to prevent the backend
    /// from attempting to send updates to a stale token.
    private func clearPushTokenFromBackend() async {
        print("[LiveActivityManager] Clearing Live Activity push token from backend...")

        do {
            let appServices = AppServices()

            // Create a URLRequest directly for the DELETE endpoint
            let tokenStorage = KeychainTokenStorageService()
            guard let accessToken = tokenStorage.getAccessToken() else {
                print("[LiveActivityManager] No access token available for clearing push token")
                return
            }

            guard let url = URL(string: AppGroupConstants.serverBaseURL + "/api/devices/live-activity-token") else {
                print("[LiveActivityManager] Invalid URL for clearing push token")
                return
            }

            var request = URLRequest(url: url)
            request.httpMethod = "DELETE"
            request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")

            let (_, response) = try await URLSession.shared.data(for: request)
            if let httpResponse = response as? HTTPURLResponse, (200...299).contains(httpResponse.statusCode) {
                print("[LiveActivityManager] Successfully cleared Live Activity push token")
            } else {
                print("[LiveActivityManager] Failed to clear push token - status: \((response as? HTTPURLResponse)?.statusCode ?? 0)")
            }
        } catch {
            print("[LiveActivityManager] Error clearing Live Activity push token: \(error.localizedDescription)")
        }
    }
}
