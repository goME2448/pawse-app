/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseControlCenterWidget.swift
 * @description iOS 18+ Control Center widget showing compact period status.
 *              Tap opens the Pawse app. Reuses data from the same App Group
 *              source as the home screen widget.
 * @module PawseWidget
 */

import SwiftUI
import WidgetKit

// MARK: - Control Center Widget (iOS 18+)

/// Control Center widget showing compact period name and lock icon.
///
/// Appears in the iOS 18 Control Center as a small toggle-style button.
/// Tapping opens the Pawse app via `OpenPawseIntent`.
///
/// ## Data Source
/// Reads from the same App Group UserDefaults as `PawseWidgetProvider`.
@available(iOSApplicationExtension 18.0, *)
struct PawseControlCenterWidget: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "PawseControlCenter") {
            ControlWidgetButton(action: OpenPawseIntent()) {
                let state = ControlCenterDataProvider.currentState()

                Label {
                    Text(state.periodName)
                    Text(state.statusText)
                } icon: {
                    Image(systemName: state.isRestricted ? "lock.fill" : "lock.open.fill")
                }
            }
        }
        .displayName("Pawse Status")
        .description("See current period and restriction status.")
    }
}

// MARK: - Control Center Data Provider

/// Reads policy data from App Group for the Control Center widget.
private enum ControlCenterDataProvider {

    struct State {
        let periodName: String
        let statusText: String
        let isRestricted: Bool
    }

    static func currentState() -> State {
        guard let defaults = UserDefaults(suiteName: "group.com.LockInApp.DeviceActivityMonitor"),
              let data = defaults.data(forKey: "Pawse_ScheduledPolicies") else {
            return State(periodName: "Pawse", statusText: "No Schedule", isRestricted: false)
        }

        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601

        guard let response = try? decoder.decode(CCPolicyResponse.self, from: data) else {
            return State(periodName: "Pawse", statusText: "No Data", isRestricted: false)
        }

        if response.emergencyOverride {
            return State(periodName: "Emergency", statusText: "Override Active", isRestricted: false)
        }

        let isOnCampus = defaults.bool(forKey: "Pawse_IsOnCampus")
        if !isOnCampus {
            return State(periodName: "Off Campus", statusText: "Shields Down", isRestricted: false)
        }

        // Find current period
        let tz = response.schoolHours.timezoneObject ?? .current
        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm"
        formatter.timeZone = tz
        let now = formatter.string(from: Date())

        if let current = response.scheduledPolicies.first(where: { $0.startTime <= now && $0.endTime > now }) {
            let status = current.isRestricted ? "Pawsed" : "Free Time"
            return State(periodName: current.periodName, statusText: status, isRestricted: current.isRestricted)
        }

        return State(periodName: "Free Time", statusText: "No Restrictions", isRestricted: false)
    }
}

/// Minimal policy response for Control Center decoding.
private struct CCPolicyResponse: Codable {
    let scheduledPolicies: [CCScheduledPolicy]
    let emergencyOverride: Bool
    let schoolHours: CCSchoolHours

    enum CodingKeys: String, CodingKey {
        case scheduledPolicies = "scheduled_policies"
        case emergencyOverride = "emergency_override"
        case schoolHours = "school_hours"
    }
}

/// Minimal scheduled policy for Control Center decoding.
private struct CCScheduledPolicy: Codable {
    let periodName: String
    let startTime: String
    let endTime: String
    let isRestricted: Bool

    enum CodingKeys: String, CodingKey {
        case periodName = "period_name"
        case startTime = "start_time"
        case endTime = "end_time"
        case isRestricted = "is_restricted"
    }
}

/// School hours with timezone for Control Center widget.
private struct CCSchoolHours: Codable {
    let start: String
    let end: String
    let timezone: String

    var timezoneObject: TimeZone? {
        TimeZone(identifier: timezone)
    }
}
