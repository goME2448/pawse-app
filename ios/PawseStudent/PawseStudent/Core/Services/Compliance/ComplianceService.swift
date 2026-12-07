/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ComplianceService.swift
 * @description Gathers device compliance data and sends heartbeat payloads to the backend.
 * @module Core/Services/Compliance
 */

import Foundation
import FamilyControls
import UserNotifications
import CoreLocation

// MARK: - ComplianceService

/// Service for gathering and sending device compliance data to the backend.
///
/// Collects various device metrics to verify compliance:
/// - Screen Time authorization status
/// - Push notification authorization status
/// - Location authorization status
/// - On-campus boolean (from GeofenceManager)
///
/// ## Privacy
/// Raw GPS coordinates never leave the device — only the on-campus boolean is sent.
///
/// ## Usage
/// ```swift
/// await ComplianceService.shared.gatherPayloadAndSend()
/// ```
@MainActor
class ComplianceService {

    /// Shared singleton instance.
    static let shared = ComplianceService()

    // MARK: - Properties

    private let apiService: APIServiceProtocol

    /// Timestamp of the last successful heartbeat.
    private(set) var lastSuccessfulHeartbeat: Date?

    /// The last payload that was sent (for debugging).
    private(set) var lastPayload: HeartbeatPayload?

    // MARK: - Initialization

    init(apiService: APIServiceProtocol = APIService.shared) {
        self.apiService = apiService
    }

    // MARK: - Heartbeat

    /// Gathers compliance data and sends it to the backend.
    ///
    /// This method is called by `HeartbeatScheduler` at regular intervals.
    /// Errors are thrown so the caller can handle retry logic.
    ///
    /// - Throws: Network or encoding errors from the API call.
    func gatherPayloadAndSend() async throws {
        print("[ComplianceService] Gathering payload for heartbeat...")

        // Read on-campus status from GeofenceManager (no GPS leaves the device)
        let isOnCampus = GeofenceManager.shared.isOnCampus

        // Get notification permission status
        // This detects if the student has disabled notifications in Settings
        let notificationStatus = await getNotificationStatus()
        print("[ComplianceService] Notification status: \(notificationStatus)")

        // Get location permission status
        // This detects if the student has disabled location permissions
        let locationStatus = getLocationStatus()
        print("[ComplianceService] Location status: \(locationStatus)")

        // Build payload
        let payload = HeartbeatPayload(
            screenTimeStatus: AuthorizationCenter.shared.authorizationStatus.description,
            notificationStatus: notificationStatus,
            locationStatus: locationStatus,
            isOnCampus: isOnCampus,
            timestamp: Date(),
            isLowPowerMode: ProcessInfo.processInfo.isLowPowerModeEnabled,
            source: "foreground"
        )

        lastPayload = payload

        // Cache permission states for tunnel extension to read
        UserDefaults.appGroup?.set(notificationStatus, forKey: AppGroupConstants.cachedNotificationStatusKey)
        UserDefaults.appGroup?.set(locationStatus, forKey: AppGroupConstants.cachedLocationStatusKey)

        // Send to backend — throws on failure so HeartbeatScheduler can retry
        try await apiService.sendHeartbeat(payload: payload)
        lastSuccessfulHeartbeat = Date()
        print("[ComplianceService] Successfully sent heartbeat")
    }

    // MARK: - Private Helpers

    /// Retrieves the current push notification authorization status.
    ///
    /// This is used to detect if the student has disabled notifications in Settings,
    /// which would prevent silent push notifications from being delivered.
    ///
    /// - Returns: A string describing the notification authorization status.
    private func getNotificationStatus() async -> String {
        let settings = await UNUserNotificationCenter.current().notificationSettings()

        switch settings.authorizationStatus {
        case .authorized:
            return "authorized"
        case .denied:
            return "denied"
        case .notDetermined:
            return "notDetermined"
        case .provisional:
            return "provisional"
        case .ephemeral:
            return "ephemeral"
        @unknown default:
            return "unknown"
        }
    }

    /// Retrieves the current location authorization status.
    ///
    /// This is used to detect if the student has disabled location permissions,
    /// which would prevent geofencing and campus detection from working.
    ///
    /// - Returns: A string describing the location authorization status.
    private func getLocationStatus() -> String {
        let status = LocationManager.shared.authorizationStatus

        switch status {
        case .notDetermined:
            return "notDetermined"
        case .restricted:
            return "restricted"
        case .denied:
            return "denied"
        case .authorizedAlways:
            return "authorizedAlways"
        case .authorizedWhenInUse:
            return "authorizedWhenInUse"
        @unknown default:
            return "unknown"
        }
    }
}
