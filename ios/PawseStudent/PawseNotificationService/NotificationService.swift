/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file NotificationService.swift
 * @description UNNotificationServiceExtension that reads compliance state from App Group
 *              and POSTs it to the backend. Fires even when the main app is force-quit.
 * @module PawseNotificationService
 */

import UserNotifications
import Foundation

/// Notification Service Extension for Pawse compliance heartbeats.
///
/// When the backend sends an alert push with `mutable-content: 1`, iOS invokes this
/// extension in a separate process — even if the main app is force-quit. The extension:
/// 1. Reads the latest compliance state from App Group (written by PawseMonitor DA checkpoints)
/// 2. POSTs a compliance heartbeat to the backend
/// 3. Sets the notification to `.passive` (no banner, no sound — just Notification Center)
///
/// This is Tier 2 of the compliance detection system. The push IS the ping, the POST IS the pong.
class NotificationService: UNNotificationServiceExtension {

    /// App Group shared with main app and PawseMonitor.
    private let appGroup = UserDefaults(suiteName: AppGroupConstants.appGroupIdentifier)

    /// Retained reference for timeout handler.
    var contentHandler: ((UNNotificationContent) -> Void)?
    var bestAttemptContent: UNMutableNotificationContent?

    /// Guards against delivering twice when the heartbeat finishes at the same
    /// moment iOS calls `serviceExtensionTimeWillExpire`.
    private var hasDelivered = false

    override func didReceive(
        _ request: UNNotificationRequest,
        withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
    ) {
        self.contentHandler = contentHandler
        bestAttemptContent = (request.content.mutableCopy() as? UNMutableNotificationContent)

        guard let content = bestAttemptContent else {
            deliver(request.content)
            return
        }

        // Only process compliance pings (ignore other push types)
        guard request.content.userInfo["compliancePing"] as? Bool == true else {
            deliver(content)
            return
        }

        // Set passive interruption level — no banner, no sound, just Notification Center
        content.interruptionLevel = .passive
        content.sound = nil

        // Update body from push payload if present
        if let periodName = request.content.userInfo["periodName"] as? String {
            let className = request.content.userInfo["className"] as? String
            if let cls = className, !cls.isEmpty {
                content.body = "\(periodName) — \(cls)"
            } else {
                content.body = periodName
            }
        }

        // Read compliance state from App Group and POST to backend
        let payload = buildCompliancePayload()

        Task {
            await sendHeartbeat(payload: payload)
            // Back to the main actor before delivering: iOS calls didReceive and
            // serviceExtensionTimeWillExpire on the extension's main thread, and
            // this Task otherwise finishes on a background executor — which would
            // leave `hasDelivered` racing between the two.
            await MainActor.run { self.deliver(content) }
        }
    }

    override func serviceExtensionTimeWillExpire() {
        // Deliver whatever we have — backend will interpret no POST as a missed heartbeat
        if let bestAttemptContent = bestAttemptContent {
            deliver(bestAttemptContent)
        }
    }

    /// Hands the notification to iOS exactly once.
    ///
    /// The heartbeat can finish at the same moment iOS runs out of patience, and
    /// calling the handler twice is a hard error in an extension.
    private func deliver(_ content: UNNotificationContent) {
        guard !hasDelivered, let contentHandler = contentHandler else { return }
        hasDelivered = true
        contentHandler(content)
    }

    // MARK: - Compliance Payload

    /// Reads the latest compliance state from App Group, written by PawseMonitor at DA checkpoints.
    private func buildCompliancePayload() -> [String: Any] {
        var payload: [String: Any] = [
            "source": "notification_extension"
        ]

        // Last DA checkpoint timestamp (critical for staleness detection)
        if let checkpointTimestamp = appGroup?.double(forKey: AppGroupConstants.lastComplianceCheckAtKey),
           checkpointTimestamp > 0 {
            let checkpointDate = Date(timeIntervalSince1970: checkpointTimestamp)
            let formatter = ISO8601DateFormatter()
            payload["lastCheckpointAt"] = formatter.string(from: checkpointDate)
        }

        // Permission statuses from last checkpoint
        if let screenTime = appGroup?.string(forKey: AppGroupConstants.cachedScreenTimeStatusKey) {
            payload["screenTimeStatus"] = screenTime
        }
        if let notifications = appGroup?.string(forKey: AppGroupConstants.cachedNotificationStatusKey) {
            payload["notificationStatus"] = notifications
        }
        if let location = appGroup?.string(forKey: AppGroupConstants.cachedLocationStatusKey) {
            payload["locationStatus"] = location
        }

        // On-campus status (from GeofenceManager — uses object(forKey:) not bool(forKey:)
        // because bool returns false for missing keys, which would be wrong)
        if let isOnCampus = appGroup?.object(forKey: AppGroupConstants.isOnCampusKey) as? Bool {
            payload["isOnCampus"] = isOnCampus
        }

        return payload
    }

    // MARK: - Network

    /// POSTs the compliance payload to the backend's extension-heartbeat endpoint.
    ///
    /// Delegates to `ExtensionHeartbeatClient`, which refreshes the cached access
    /// token if the backend rejects it. That refresh is what keeps this heartbeat
    /// working once `STUDENT_ACCESS_TOKEN_TTL` is shortened: the token in the App
    /// Group is only as fresh as the last time the main app ran, and a force-quit
    /// student — the exact case this path exists to catch — never runs it.
    private func sendHeartbeat(payload: [String: Any]) async {
        guard let appGroup = appGroup,
              let baseURL = appGroup.string(forKey: AppGroupConstants.apiBaseUrlKey) else {
            print("[PawseNotificationService] Missing App Group or baseURL — skipping heartbeat")
            return
        }

        let client = ExtensionHeartbeatClient(store: appGroup, session: .shared, baseURL: baseURL)

        if let status = await client.sendHeartbeat(payload: payload) {
            print("[PawseNotificationService] Heartbeat response: \(status)")
        } else {
            print("[PawseNotificationService] Heartbeat not delivered")
        }
    }
}
