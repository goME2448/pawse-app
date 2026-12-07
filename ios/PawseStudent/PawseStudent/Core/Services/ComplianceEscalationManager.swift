/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ComplianceEscalationManager.swift
 * @description Manages escalating notification system when Screen Time is disabled.
 * @module Core/Services
 */

import Foundation
import UserNotifications
import FamilyControls

// MARK: - ComplianceEscalationManager

/// Manages notifications when students disable Screen Time permissions.
///
/// When Screen Time is disabled, this manager immediately notifies the teacher
/// via a single critical notification. There is no grace period.
///
/// ## Escalation Behavior
/// - **Immediate**: Teacher notified instantly via critical notification
///
/// ## Usage
/// ```swift
/// // Start escalation when permissions disabled
/// ComplianceEscalationManager.shared.startEscalation(apiService: apiService)
///
/// // Cancel if user re-enables permissions
/// ComplianceEscalationManager.shared.cancelEscalation(apiService: apiService)
/// ```
@MainActor
class ComplianceEscalationManager {

    /// Shared singleton instance.
    static let shared = ComplianceEscalationManager()

    // MARK: - Private State

    private var currentEscalationLevel: EscalationLevel = .none
    private var violationStartTime: Date?
    private var hasNotifiedTeacher = false

    /// Timestamp of last escalation start to prevent rapid-fire triggers
    private var lastEscalationStartTime: Date?

    /// Minimum time between escalation start attempts (debounce interval)
    private let escalationDebounceInterval: TimeInterval = 5.0

    // MARK: - Notification Content

    private let violationNotifications = [
        NotificationContent(
            title: "Teacher Notified",
            body: "We really didn't want to do this, but your teacher now knows. Turn Screen Time back on and show them it was just a momentary lapse."
        ),
        NotificationContent(
            title: "Teacher Notified",
            body: "Well, this is awkward... Your teacher just found out Screen Time was turned off. Turn it back on and maybe this blows over."
        ),
        NotificationContent(
            title: "Teacher Notified",
            body: "So... your teacher got an alert. It happens. Turn Screen Time back on now and you can explain it was just a moment of weakness."
        )
    ]

    // Resolution notifications - shown when student re-enables Screen Time
    private let resolutionNotifications = [
        NotificationContent(
            title: "Back on Track",
            body: "Screen Time is back on. Your teacher was notified earlier, but at least you fixed it. That counts for something."
        ),
        NotificationContent(
            title: "Better Late Than Never",
            body: "Screen Time restored. Your teacher already knows, but showing you fixed it is a good look."
        ),
        NotificationContent(
            title: "All Set",
            body: "You're compliant again. Your teacher got an alert earlier—maybe just say it was an accident?"
        )
    ]

    // MARK: - Types

    /// Escalation levels.
    enum EscalationLevel: Int {
        /// No active escalation.
        case none = 0
        /// Teacher notified (red status).
        case teacherNotified = 3
    }

    /// Notification content container.
    struct NotificationContent {
        let title: String
        let body: String
    }

    // MARK: - Initialization

    private init() {}

    // MARK: - Public Interface

    /// Starts the escalation sequence when Screen Time is disabled.
    ///
    /// Only escalates if the user has completed registration AND setup.
    /// This prevents false escalations during onboarding or for unregistered devices.
    /// Includes debouncing to prevent rapid-fire triggers from multiple detection sources.
    ///
    /// - Parameter apiService: The API service for logging events.
    func startEscalation(apiService: APIServiceProtocol) {
        // Check if escalation already in progress
        guard currentEscalationLevel == .none else {
            print("[ComplianceEscalation] Escalation already in progress at level \(currentEscalationLevel.rawValue)")
            return
        }

        // Debounce: Prevent rapid-fire escalation attempts
        if let lastStart = lastEscalationStartTime,
           Date().timeIntervalSince(lastStart) < escalationDebounceInterval {
            print("[ComplianceEscalation] Debouncing - escalation attempted too soon after last attempt")
            return
        }

        // Check if user is registered and setup complete
        let tokenStorage = KeychainTokenStorageService()
        let isRegistered = tokenStorage.getAccessToken() != nil
        let isSetupComplete = UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey)
        guard isRegistered && isSetupComplete else {
            print("[ComplianceEscalation] Skipping - user not fully set up")
            return
        }

        // Final check: Verify authorization is actually not approved
        let currentAuthStatus = AuthorizationCenter.shared.authorizationStatus
        if currentAuthStatus == .approved {
            print("[ComplianceEscalation] Skipping - authorization is actually approved")
            return
        }

        print("[ComplianceEscalation] Screen Time disabled — notifying teacher immediately")
        lastEscalationStartTime = Date()
        violationStartTime = Date()
        currentEscalationLevel = .teacherNotified
        hasNotifiedTeacher = true

        // Store escalation state for process death recovery
        UserDefaults.appGroup?.set(true, forKey: AppGroupConstants.pendingTeacherNotificationKey)
        UserDefaults.appGroup?.set(Date().timeIntervalSince1970, forKey: AppGroupConstants.escalationStartTimeKey)

        // Send a single immediate notification
        sendViolationNotification()

        // Report directly to backend — don't wait for next heartbeat cycle.
        // Fire-and-forget: if it fails, the next heartbeat will catch it.
        Task {
            do {
                try await apiService.reportViolation(
                    violationType: "screen_time_disabled",
                    reason: "Screen Time permissions were disabled by student."
                )
                print("[ComplianceEscalation] Backend notified of Screen Time revocation")
            } catch {
                print("[ComplianceEscalation] Backend notification failed (heartbeat will retry): \(error.localizedDescription)")
            }
        }
    }

    /// Cancels the escalation when Screen Time is re-enabled.
    ///
    /// Sends a resolution notification acknowledging that the teacher was notified.
    ///
    /// - Parameter apiService: The API service for logging events.
    func cancelEscalation(apiService: APIServiceProtocol) {
        guard currentEscalationLevel != .none else { return }

        let duration = violationStartTime.map { Date().timeIntervalSince($0) } ?? 0
        print("[ComplianceEscalation] Cancelled after \(Int(duration))s")

        // Cancel pending notifications
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [
            "pawse.escalation.1", "pawse.escalation.2", "pawse.escalation.3",
            "pawse.escalation.violation"
        ])

        // Clear escalation state
        UserDefaults.appGroup?.set(false, forKey: AppGroupConstants.pendingTeacherNotificationKey)
        UserDefaults.appGroup?.removeObject(forKey: AppGroupConstants.escalationStartTimeKey)

        // Send resolution notification — teacher was always notified in the new system
        sendResolutionNotification(teacherWasNotified: true)

        // Log resolution
        Task {
            try? await apiService.logComplianceEvent(
                eventType: "permissions_restored_after_\(Int(duration))s"
            )
        }

        // Reset state
        currentEscalationLevel = .none
        violationStartTime = nil
        hasNotifiedTeacher = false
    }

    /// Whether an escalation is currently active.
    var isEscalating: Bool {
        return currentEscalationLevel != .none
    }

    /// The current escalation level.
    var currentLevel: EscalationLevel {
        return currentEscalationLevel
    }

    // MARK: - Private Methods

    /// Sends a single immediate violation notification.
    private func sendViolationNotification() {
        let center = UNUserNotificationCenter.current()

        // Cancel any stale pending notifications
        center.removePendingNotificationRequests(withIdentifiers: [
            "pawse.escalation.1", "pawse.escalation.2", "pawse.escalation.3"
        ])

        let notification = violationNotifications.randomElement()!
        let content = UNMutableNotificationContent()
        content.title = notification.title
        content.body = notification.body
        content.sound = .defaultCritical
        content.interruptionLevel = .critical
        content.relevanceScore = 1.0
        content.categoryIdentifier = "COMPLIANCE_ALERT"

        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false)
        let request = UNNotificationRequest(identifier: "pawse.escalation.violation", content: content, trigger: trigger)

        center.add(request) { error in
            if let error {
                print("[ComplianceEscalation] Error scheduling notification: \(error)")
            }
        }
    }

    /// Sends a resolution notification when compliance is restored.
    ///
    /// - Parameter teacherWasNotified: Whether the teacher was notified before the student fixed the issue.
    private func sendResolutionNotification(teacherWasNotified: Bool) {
        let content: NotificationContent = resolutionNotifications.randomElement()!

        let notificationContent = UNMutableNotificationContent()
        notificationContent.title = content.title
        notificationContent.body = content.body
        notificationContent.interruptionLevel = .active
        notificationContent.relevanceScore = 0.8
        notificationContent.sound = .default
        notificationContent.categoryIdentifier = "COMPLIANCE_RESOLVED"

        let request = UNNotificationRequest(
            identifier: "pawse.escalation.resolved",
            content: notificationContent,
            trigger: nil
        )

        UNUserNotificationCenter.current().add(request) { error in
            if let error = error {
                print("[ComplianceEscalation] Failed to send resolution notification: \(error)")
            } else {
                print("[ComplianceEscalation] Resolution notification sent: \(content.title)")
            }
        }
    }
}
