/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file CompliancePayload.swift
 * @description Data models for compliance heartbeat payloads sent to the backend.
 * @module Core/Models
 */

import Foundation

// MARK: - HeartbeatPayload

/// Payload sent to the `/api/compliance/heartbeat` endpoint.
///
/// Contains device state information used by the backend to determine
/// compliance status. Sent periodically when the app is active and
/// in response to silent push notification requests.
struct HeartbeatPayload: Codable {
    /// Screen Time authorization status (e.g., "approved", "denied", "notDetermined")
    let screenTimeStatus: String

    /// Push notification authorization status (e.g., "authorized", "denied", "notDetermined")
    /// Used to detect if the student has disabled notifications in Settings.
    let notificationStatus: String?

    /// Location authorization status (e.g., "authorizedAlways", "authorizedWhenInUse", "denied")
    /// Used to detect if the student has disabled location permissions.
    let locationStatus: String?

    /// Whether the device is currently on campus (nil if location not yet determined).
    /// Replaces raw GPS coordinates — location data never leaves the device.
    let isOnCampus: Bool?

    /// Timestamp when this payload was generated
    let timestamp: Date?

    /// Whether Low Power Mode is enabled
    let isLowPowerMode: Bool?

    /// Source of the heartbeat: "foreground" for app heartbeats, "notification" for NSE
    let source: String

    enum CodingKeys: String, CodingKey {
        case screenTimeStatus = "screen_time_status"
        case notificationStatus = "notification_status"
        case locationStatus = "location_status"
        case isOnCampus = "is_on_campus"
        case timestamp
        case isLowPowerMode = "is_low_power_mode"
        case source
    }

    /// Creates a new heartbeat payload.
    /// - Parameters:
    ///   - screenTimeStatus: Current Screen Time authorization status
    ///   - notificationStatus: Current push notification authorization status
    ///   - locationStatus: Current location authorization status
    ///   - isOnCampus: Whether the device is on campus
    ///   - timestamp: When the payload was created
    ///   - isLowPowerMode: Whether Low Power Mode is on
    ///   - source: Source of the heartbeat ("foreground" or "notification")
    init(
        screenTimeStatus: String,
        notificationStatus: String? = nil,
        locationStatus: String? = nil,
        isOnCampus: Bool?,
        timestamp: Date? = nil,
        isLowPowerMode: Bool? = nil,
        source: String = "foreground"
    ) {
        self.screenTimeStatus = screenTimeStatus
        self.notificationStatus = notificationStatus
        self.locationStatus = locationStatus
        self.isOnCampus = isOnCampus
        self.timestamp = timestamp
        self.isLowPowerMode = isLowPowerMode
        self.source = source
    }
}

// MARK: - ComplianceStatus

/// Current compliance status for UI display.
///
/// Used by the dashboard to show the student their current
/// compliance state with appropriate visual feedback.
enum ComplianceStatus {
    /// Device is fully compliant with all requirements
    case compliant

    /// Device is non-compliant (e.g., Screen Time not approved)
    case nonCompliant(reason: String)

    // MARK: - Computed Properties

    /// Whether the device is in a compliant state.
    var isCompliant: Bool {
        if case .compliant = self { return true }
        return false
    }

    /// Human-readable status text for display.
    var displayText: String {
        switch self {
        case .compliant:
            return "Compliant"
        case .nonCompliant(let reason):
            return "Non-Compliant: \(reason)"
        }
    }

    /// Color name for status indicator.
    var color: String {
        switch self {
        case .compliant: return "green"
        case .nonCompliant: return "red"
        }
    }
}
