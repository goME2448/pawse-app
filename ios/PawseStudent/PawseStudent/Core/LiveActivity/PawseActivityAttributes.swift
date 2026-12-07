/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseActivityAttributes.swift
 * @description Data model for Live Activities on lock screen and Dynamic Island.
 *              Shared between main app and widget extension.
 * @module Core/LiveActivity
 */

import ActivityKit
import Foundation

// MARK: - PawseLiveActivityAttributes

/// ActivityKit attributes for Pawse Live Activities.
///
/// Contains both static attributes (set at activity start) and dynamic
/// ContentState (updated throughout the period).
struct PawseLiveActivityAttributes: ActivityAttributes {

    // MARK: - Content State (Dynamic - updates in real-time)

    public struct ContentState: Codable, Hashable {
        /// Current period name (e.g., "AP Chemistry", "Lunch")
        var periodName: String

        /// Time remaining in current period (formatted string like "23 min")
        var timeRemaining: String

        /// Start time of current period (for progress calculation)
        var startTime: Date

        /// End time of current period (for countdown timer)
        var endTime: Date

        /// Whether restrictions are currently active
        var isRestricted: Bool

        /// Current restriction status for display
        var statusText: String

        /// Optional: Teacher name for the current class
        var teacherName: String?

        /// Period number (e.g., "3rd Period")
        var periodNumber: String?

        /// Active policy name (e.g., "Standard Restrictions")
        var policyName: String?

        /// Active exception description (e.g., "Calculator access granted")
        var activeException: String?

        /// Whether this is an emergency override mode
        var isEmergencyMode: Bool = false

        /// Whether the student is currently off campus
        var isOffCampus: Bool = false

        /// Calculate progress through the period (0.0 to 1.0)
        var progress: Double {
            // Don't calculate progress for emergency mode
            guard !isEmergencyMode else { return 0 }
            let now = Date()
            let total = endTime.timeIntervalSince(startTime)
            let elapsed = now.timeIntervalSince(startTime)
            guard total > 0 else { return 0 }
            return min(max(elapsed / total, 0), 1)
        }
    }

    // MARK: - Static Attributes (Set when activity starts)

    /// Student's first name for personalization
    var studentName: String

    /// School name
    var schoolName: String
}

// MARK: - Convenience Initializers

extension PawseLiveActivityAttributes.ContentState {

    /// Create a restricted period state
    static func restricted(
        periodName: String,
        periodNumber: String?,
        teacherName: String?,
        startTime: Date,
        endTime: Date,
        policyName: String?,
        activeException: String? = nil
    ) -> Self {
        let remaining = Self.formatTimeRemaining(until: endTime)
        return Self(
            periodName: periodName,
            timeRemaining: remaining,
            startTime: startTime,
            endTime: endTime,
            isRestricted: true,
            statusText: "Pawsed",
            teacherName: teacherName,
            periodNumber: periodNumber,
            policyName: policyName,
            activeException: activeException
        )
    }

    /// Create an unrestricted period state (lunch, passing time, etc.)
    static func unrestricted(
        periodName: String,
        startTime: Date,
        endTime: Date
    ) -> Self {
        let remaining = Self.formatTimeRemaining(until: endTime)
        return Self(
            periodName: periodName,
            timeRemaining: remaining,
            startTime: startTime,
            endTime: endTime,
            isRestricted: false,
            statusText: "Free Time",
            teacherName: nil,
            periodNumber: nil,
            policyName: nil,
            activeException: nil
        )
    }

    /// Create an exception period state (teacher exception active)
    static func exception(
        periodName: String,
        periodNumber: String?,
        teacherName: String?,
        startTime: Date,
        endTime: Date,
        exceptionDescription: String
    ) -> Self {
        let remaining = Self.formatTimeRemaining(until: endTime)
        return Self(
            periodName: periodName,
            timeRemaining: remaining,
            startTime: startTime,
            endTime: endTime,
            isRestricted: false,
            statusText: "Exception Active",
            teacherName: teacherName,
            periodNumber: periodNumber,
            policyName: nil,
            activeException: exceptionDescription
        )
    }

    /// Create an emergency override state.
    ///
    /// Emergency mode shows a distinct UI with red background, alarm emoji,
    /// and no timer. All restrictions are lifted until the emergency is cleared.
    static func emergencyOverride() -> Self {
        let now = Date()
        return Self(
            periodName: "Emergency Mode",
            timeRemaining: "",
            startTime: now,
            endTime: now.addingTimeInterval(24 * 60 * 60), // Placeholder, not displayed
            isRestricted: false,
            statusText: "All Shields Lifted",
            teacherName: nil,
            periodNumber: nil,
            policyName: nil,
            activeException: nil,
            isEmergencyMode: true
        )
    }

    /// Create an off-campus state.
    ///
    /// Shows unrestricted status while preserving period information
    /// so the student knows when the period ends.
    static func offCampus(
        periodName: String,
        periodNumber: String?,
        startTime: Date,
        endTime: Date
    ) -> Self {
        let remaining = Self.formatTimeRemaining(until: endTime)
        return Self(
            periodName: periodName,
            timeRemaining: remaining,
            startTime: startTime,
            endTime: endTime,
            isRestricted: false,
            statusText: "Off Campus",
            teacherName: nil,
            periodNumber: periodNumber,
            policyName: nil,
            activeException: nil,
            isEmergencyMode: false,
            isOffCampus: true
        )
    }

    /// Format time remaining as a readable string
    private static func formatTimeRemaining(until endTime: Date) -> String {
        let now = Date()
        let remaining = endTime.timeIntervalSince(now)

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
}
