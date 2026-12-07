/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AppState.swift
 * @description UI state models for the student dashboard including restriction status,
 *              period context, and allowed items display.
 * @module Core/Models
 */

import Foundation
import SwiftUI
import ManagedSettings

// MARK: - RestrictionStatus

/// Represents the current restriction state displayed to the student.
enum RestrictionStatus: Equatable {
    /// Device is actively restricted during a class period
    case restricted
    /// No restrictions are currently active
    case allowed
    /// A teacher has granted a temporary exception
    case exception

    /// Key suffix for persisting per-state Goldie expression overrides.
    var storageKey: String {
        switch self {
        case .restricted: return "restricted"
        case .allowed: return "allowed"
        case .exception: return "exception"
        }
    }
}

// MARK: - PeriodContext

/// Represents the current time context within the school day.
enum PeriodContext: Equatable {
    /// Student is in an active class period
    case classPeriod(name: String)
    /// Transition time between classes
    case passingTime
    /// Lunch break period
    case lunch
    /// General break time (e.g., recess)
    case breakTime
    /// Before or after school hours
    case outsideSchoolHours
    /// Device is outside the school's geofence boundary
    case offCampus
    /// Emergency override is active - all restrictions lifted school-wide
    case emergencyOverride
    /// Initial loading state while fetching schedule
    case loading
}

// MARK: - AllowedItem

/// Represents an app or category that is allowed during the current period.
/// Used for displaying the "allowed apps" list on the dashboard.
enum AllowedItem: Identifiable, Hashable {
    /// A specific application token
    case application(ApplicationToken)
    /// An entire app category token
    case category(ActivityCategoryToken)

    var id: some Hashable {
        switch self {
        case .application(let token):
            return token.hashValue
        case .category(let token):
            return token.hashValue
        }
    }
}

// MARK: - AppState

/// The primary UI state model for the student dashboard.
/// Contains all information needed to render the current restriction status,
/// period progress, and allowed items.
struct AppState: Equatable {
    /// Current restriction status
    var status: RestrictionStatus = .allowed

    /// Current period context
    var context: PeriodContext = .loading

    /// Start time of the current period (for progress calculation)
    var periodStartTime: Date? = nil

    /// End time of the current period (for progress calculation)
    var periodEndTime: Date? = nil

    /// List of apps/categories allowed during this period
    var allowedApps: [AllowedItem] = []

    /// Timestamp of the last successful policy sync
    var lastSyncTime: Date? = nil

    /// School's timezone identifier (e.g., "America/New_York")
    var schoolTimezone: String? = nil

    /// Description of the active exception (e.g., "Texting access granted")
    var exceptionReason: String? = nil

    // MARK: - Computed Properties

    /// Creates a DateFormatter configured for the school's timezone.
    /// Falls back to device timezone if school timezone is unavailable.
    /// - Returns: A DateFormatter for displaying times in the school's local time
    func timeFormatter() -> DateFormatter {
        let formatter = DateFormatter()
        formatter.dateStyle = .none
        formatter.timeStyle = .short
        if let tz = schoolTimezone, let timezone = TimeZone(identifier: tz) {
            formatter.timeZone = timezone
        }
        return formatter
    }

    /// The color associated with the current restriction status.
    var statusColor: Color {
        switch status {
        case .restricted: return .red
        case .allowed: return .green
        case .exception: return .blue
        }
    }

    /// Rotating messages for the restricted state, each paired with a Goldie expression.
    private static let restrictedVariants: [(message: String, expression: String)] = [
        ("Dialed In",       "GoldieSerious"),
        ("Pawsed",          "GoldieGrumpy"),
        ("Locked In",       "GoldieSleuth"),
        ("In the Zone",     "GoldieStick"),
        ("Focus Mode",      "GoldieSkeptic"),
        ("Heads Up",        "GoldieSurprise"),
        ("All Eyes Forward", "GoldieSerious"),
        ("Game Face On",    "GoldieNervous"),
    ]

    /// Index into `restrictedVariants` based on day of year.
    private static var dailyVariantIndex: Int {
        let dayOfYear = Calendar.current.ordinality(of: .day, in: .year, for: Date()) ?? 0
        return dayOfYear % restrictedVariants.count
    }

    /// Rotating variants for the allowed (no shields) state.
    private static let allowedVariants: [(message: String, expression: String)] = [
        ("No Active Shields", "GoldieHappy"),
        ("Free Range",        "GoldieWink"),
        ("You're Good",       "GoldieHappy"),
        ("All Clear",         "GoldieSurprise"),
    ]

    /// The default Goldie expression for the current status.
    /// Restricted and allowed states rotate daily to match `statusText`.
    var statusIconName: String {
        switch status {
        case .restricted: return Self.restrictedVariants[Self.dailyVariantIndex].expression
        case .allowed: return Self.allowedVariants[Self.dailyVariantIndex % Self.allowedVariants.count].expression
        case .exception: return "GoldieWink"
        }
    }

    /// Human-readable text for the current restriction status.
    /// Restricted and allowed states rotate through messages daily.
    var statusText: String {
        switch status {
        case .restricted: return Self.restrictedVariants[Self.dailyVariantIndex].message
        case .allowed: return Self.allowedVariants[Self.dailyVariantIndex % Self.allowedVariants.count].message
        case .exception: return "Teacher Exception"
        }
    }

    /// Detailed text for exceptions (e.g., "Texting access granted").
    /// Returns nil if no exception is active or no reason was provided.
    var exceptionDetailText: String? {
        guard status == .exception else { return nil }
        return exceptionReason
    }

    /// Rotating sub-labels for outside school hours.
    private static let outsideSchoolMessages = [
        "Outside School Hours",
        "School's Out",
        "Off the Clock",
        "After Hours",
    ]

    /// Human-readable text for the current period context.
    var contextText: String {
        switch context {
        case .classPeriod(let name): return "For \(name)"
        case .passingTime: return "Passing Time"
        case .lunch: return "Lunch Break"
        case .breakTime: return "Break Time"
        case .outsideSchoolHours:
            return Self.outsideSchoolMessages[Self.dailyVariantIndex % Self.outsideSchoolMessages.count]
        case .offCampus: return "Off Campus"
        case .emergencyOverride: return "All apps allowed until further notice"
        case .loading: return "Checking schedule..."
        }
    }

    /// Progress through the current period as a value from 0.0 to 1.0.
    /// Uses trusted server time via TimeService for accurate calculation.
    var progress: Double {
        guard let start = periodStartTime, let end = periodEndTime, end > start else {
            return 0.0
        }
        let now = TimeService.shared.now
        let clampedNow = max(start, min(now, end))
        let totalDuration = end.timeIntervalSince(start)
        let elapsedDuration = clampedNow.timeIntervalSince(start)

        return totalDuration > 0 ? (elapsedDuration / totalDuration) : 0.0
    }

    // MARK: - Equatable

    static func == (lhs: AppState, rhs: AppState) -> Bool {
        return lhs.status == rhs.status &&
               lhs.context == rhs.context &&
               lhs.periodStartTime == rhs.periodStartTime &&
               lhs.periodEndTime == rhs.periodEndTime &&
               lhs.allowedApps == rhs.allowedApps &&
               lhs.lastSyncTime == rhs.lastSyncTime &&
               lhs.schoolTimezone == rhs.schoolTimezone &&
               lhs.exceptionReason == rhs.exceptionReason
    }
}
