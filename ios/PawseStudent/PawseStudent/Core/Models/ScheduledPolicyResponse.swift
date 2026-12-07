/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ScheduledPolicyResponse.swift
 * @description Models for the `/api/policy/scheduled` endpoint response.
 *              Contains the full day's schedule with pre-resolved policies for each period,
 *              enabling efficient DeviceActivityMonitor scheduling.
 * @module Core/Models
 */

import Foundation

// MARK: - ScheduledPolicyResponse

/// Response from `GET /api/policy/scheduled`.
///
/// This is the primary policy model used by the iOS app. Unlike the legacy `PolicyState`
/// which only provides current state, this response contains the entire day's schedule
/// with pre-resolved policies for each period. This enables:
/// - Scheduling all DeviceActivityMonitor events upfront
/// - Smooth transitions between periods without network calls
/// - Offline operation after initial sync
///
/// The backend resolves all policy inheritance, accommodations, and exceptions
/// before sending this response, so the app applies rules directly.
struct ScheduledPolicyResponse: Codable, Equatable {
    /// All scheduled periods for the day with their resolved policies
    let scheduledPolicies: [ScheduledPolicy]

    /// Currently active exception (if any)
    let activeException: ActiveException?

    /// Whether emergency override is active (bypasses all restrictions)
    let emergencyOverride: Bool

    /// School operating hours configuration
    let schoolHours: SchoolHours

    /// Date this schedule applies to (format: "yyyy-MM-dd")
    let date: String

    /// Whether this is a no-school day (holiday, weekend, etc.)
    let noSchool: Bool?

    /// WiFi network SSIDs that indicate student is on campus
    let allowedSSIDs: [String]?

    /// School geofence polygon(s) for on-campus detection
    let geoBoundary: GeoJSONGeometry?

    enum CodingKeys: String, CodingKey {
        case scheduledPolicies = "scheduled_policies"
        case activeException = "active_exception"
        case emergencyOverride = "emergency_override"
        case schoolHours = "school_hours"
        case date
        case noSchool = "no_school"
        case allowedSSIDs = "allowed_ssids"
        case geoBoundary = "geo_boundary"
    }

    // MARK: - Computed Properties

    /// Returns `true` if any of the following conditions are met:
    /// - Emergency override is active
    /// - Today is a no-school day
    /// - Student has an "allow all" exception
    var shouldBypassAllRestrictions: Bool {
        return emergencyOverride ||
               noSchool == true ||
               activeException?.type == "allow_all"
    }
}

// MARK: - ScheduledPolicy

/// A single period's policy configuration.
///
/// Contains all information needed to apply restrictions for a specific period,
/// including the time window, restriction rules, and metadata about the source
/// of the policy (teacher, class, or period-level default).
struct ScheduledPolicy: Codable, Equatable, Identifiable {
    /// Unique identifier for the period
    let periodId: String

    /// Display name of the period (e.g., "Period 1", "Advisory")
    let periodName: String

    /// Type of period (e.g., "class", "lunch", "passing", "break", "free")
    let periodType: String

    /// Start time in "HH:mm" format (school timezone)
    let startTime: String

    /// End time in "HH:mm" format (school timezone)
    let endTime: String

    /// Whether restrictions should be applied during this period
    let isRestricted: Bool

    /// Name of the policy being applied, if any
    let policyName: String?

    /// Source of the policy: "teacher", "class", "period", or nil
    let policySource: String?

    /// Resolved block/allow rules for this period
    let finalRules: FinalRules?

    /// Name of the class during this period, if applicable
    let className: String?

    /// Whether a teacher exception has been applied to this period
    let exceptionApplied: Bool

    enum CodingKeys: String, CodingKey {
        case periodId = "period_id"
        case periodName = "period_name"
        case periodType = "period_type"
        case startTime = "start_time"
        case endTime = "end_time"
        case isRestricted = "is_restricted"
        case policyName = "policy_name"
        case policySource = "policy_source"
        case finalRules = "final_rules"
        case className = "class_name"
        case exceptionApplied = "exception_applied"
    }

    /// Identifiable conformance using periodId
    var id: String { periodId }

    // MARK: - Time Conversion Methods

    /// Converts the start time string to a Date using the school's timezone.
    /// - Parameters:
    ///   - dateString: The date in "yyyy-MM-dd" format
    ///   - timezone: The school's timezone
    /// - Returns: A Date representing the start of this period, or nil if parsing fails
    func startDate(on dateString: String, timezone: TimeZone) -> Date? {
        return dateFrom(dateString: dateString, timeString: startTime, timezone: timezone)
    }

    /// Converts the end time string to a Date using the school's timezone.
    /// - Parameters:
    ///   - dateString: The date in "yyyy-MM-dd" format
    ///   - timezone: The school's timezone
    /// - Returns: A Date representing the end of this period, or nil if parsing fails
    func endDate(on dateString: String, timezone: TimeZone) -> Date? {
        return dateFrom(dateString: dateString, timeString: endTime, timezone: timezone)
    }

    /// Calculates the duration of this period in seconds.
    /// - Parameters:
    ///   - dateString: The date in "yyyy-MM-dd" format
    ///   - timezone: The school's timezone
    /// - Returns: Duration in seconds, or nil if times cannot be parsed
    func duration(on dateString: String, timezone: TimeZone) -> TimeInterval? {
        guard let start = startDate(on: dateString, timezone: timezone),
              let end = endDate(on: dateString, timezone: timezone) else {
            return nil
        }
        return end.timeIntervalSince(start)
    }

    // MARK: - Computed Properties

    /// Whether this is a non-instructional period (lunch, passing, break, free).
    /// Non-instructional periods typically don't have restrictions applied.
    var isNonInstructional: Bool {
        return ["passing", "lunch", "break", "free"].contains(periodType)
    }

    /// Whether this period should have restrictions applied.
    ///
    /// Returns `true` only if:
    /// - The period is marked as restricted
    /// - It's an instructional period (not lunch, passing, etc.)
    /// - There are actual rules to apply
    var shouldApplyRestrictions: Bool {
        return isRestricted && !isNonInstructional && finalRules != nil
    }

    // MARK: - Private Helpers

    /// Reusable date formatter for period time parsing.
    /// DateFormatter init costs ~1ms; with 8 periods x 2 calls per sync, this saves ~16ms per sync.
    private static let dateTimeFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd HH:mm"
        return formatter
    }()

    /// Parses a date string and time string into a Date object.
    private func dateFrom(dateString: String, timeString: String, timezone: TimeZone) -> Date? {
        let fullDateTimeString = "\(dateString) \(timeString)"
        let formatter = Self.dateTimeFormatter
        formatter.timeZone = timezone
        return formatter.date(from: fullDateTimeString)
    }
}

// MARK: - ActiveException

/// Represents an active exception that modifies the student's restrictions.
///
/// Exceptions can be:
/// - **allow_all**: Full bypass, all apps allowed temporarily
/// - **allow_specific**: Partial bypass, specific apps/categories allowed
struct ActiveException: Codable, Equatable {
    /// Type of exception: "allow_all" or "allow_specific"
    let type: String

    /// Optional reason for the exception
    let reason: String?

    /// When this exception expires (nil for indefinite exceptions)
    let expiresAt: Date?

    /// Specific rules for "allow_specific" exceptions
    let rules: ExceptionRules?

    enum CodingKeys: String, CodingKey {
        case type
        case reason
        case expiresAt = "expires_at"
        case rules
    }

    // MARK: - Computed Properties

    /// Whether this exception completely bypasses all restrictions.
    var isFullBypass: Bool {
        return type == "allow_all"
    }
}

// MARK: - ExceptionRules

/// Rules for "allow_specific" type exceptions.
///
/// These rules specify which additional apps or categories
/// should be allowed beyond the base policy.
struct ExceptionRules: Codable, Equatable {
    /// Category keys to allow (e.g., ["Social"])
    let categoryKeys: [String]?

    /// Application keys to allow (e.g., ["Safari", "Messages"])
    let appKeys: [String]?
}

// MARK: - SchoolHours

/// School operating hours configuration.
///
/// Used to determine:
/// - Whether restrictions should be active (within school hours)
/// - Timezone for all schedule calculations
struct SchoolHours: Codable, Equatable {
    /// School start time in "HH:mm" format
    let start: String

    /// School end time in "HH:mm" format
    let end: String

    /// IANA timezone identifier (e.g., "America/New_York")
    let timezone: String

    // MARK: - Computed Properties

    /// TimeZone object for the school's timezone.
    /// Returns nil if the timezone identifier is invalid.
    var timezoneObject: TimeZone? {
        TimeZone(identifier: timezone)
    }

    // MARK: - Methods

    /// Determines if a given time falls within school hours.
    /// - Parameter date: The date/time to check
    /// - Returns: `true` if the time is within school hours, `false` otherwise
    func isWithinSchoolHours(_ date: Date) -> Bool {
        guard let tz = timezoneObject else { return false }

        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm"
        formatter.timeZone = tz

        let currentTime = formatter.string(from: date)
        return currentTime >= start && currentTime < end
    }
}
