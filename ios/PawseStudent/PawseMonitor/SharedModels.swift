/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SharedModels.swift
 * @description Shared model definitions for the DeviceActivityMonitor extension.
 * @module PawseMonitor
 *
 * @note These models duplicate the main app's models since extensions compile separately.
 *       Changes to the main app models must be mirrored here.
 */

import Foundation

// MARK: - App Group Constants

/// Constants for App Group communication between main app and extensions.
struct AppGroupConstants {
    /// The App Group identifier shared by all Pawse components.
    static let appGroupIdentifier = "group.com.LockInApp.DeviceActivityMonitor"

    /// Key for storing scheduled policy data.
    static let scheduledPoliciesKey = "Pawse_ScheduledPolicies"

    /// Key for category token mappings (from onboarding).
    static let finalizedCategoryMappingsKey = "Pawse_FinalizedCategoryMappingsKey"

    /// Key for application token mappings (from onboarding).
    static let finalizedAppMappingsKey = "Pawse_FinalizedAppMappingsKey"

    // MARK: - Geofence Keys

    /// Key for geoboundary polygon data (GeoJSON).
    static let geoBoundaryKey = "Pawse_GeoBoundary"

    /// Key for cached on-campus status (Bool).
    static let isOnCampusKey = "Pawse_IsOnCampus"

    // MARK: - Escalation Keys

    /// Identifier prefix for dead-man's-switch notifications scheduled by PawseMonitor.
    /// Cancelled by HeartbeatScheduler on each successful heartbeat with Screen Time approved.
    static let deadManSwitchPrefix = "pawse.deadman."

    // MARK: - Compliance Violation Detection Keys

    /// Timestamp when a compliance violation was detected by the extension.
    /// Written when blocked apps are used during a restricted period.
    static let violationDetectedAtKey = "Pawse_ViolationDetectedAt"

    /// The period ID where the violation occurred.
    static let violationPeriodIdKey = "Pawse_ViolationPeriodId"

    /// Whether auth was revoked when violation was detected (true = revoked).
    static let violationAuthRevokedKey = "Pawse_ViolationAuthRevoked"

    /// Timestamp of last successful compliance check by extension.
    static let lastComplianceCheckAtKey = "Pawse_LastComplianceCheckAt"

    /// Auth status at last compliance check (true = approved).
    static let lastComplianceAuthApprovedKey = "Pawse_LastComplianceAuthApproved"

    /// Cached Screen Time authorization status (written by main app + PawseMonitor, read by tunnel).
    static let cachedScreenTimeStatusKey = "Pawse_CachedScreenTimeStatus"
}

// MARK: - UserDefaults Extension

extension UserDefaults {
    /// Returns the App Group UserDefaults for shared data access.
    static var appGroup: UserDefaults? {
        return UserDefaults(suiteName: AppGroupConstants.appGroupIdentifier)
    }
}

// MARK: - Scheduled Policy Response

/// Response from the `/api/policy/scheduled` endpoint.
///
/// Contains all scheduled policies for the day with pre-resolved rules.
struct ScheduledPolicyResponse: Codable, Equatable {
    /// Array of scheduled policies for each period.
    let scheduledPolicies: [ScheduledPolicy]

    /// Currently active teacher-granted exception (if any).
    let activeException: ActiveException?

    /// Emergency override flag (allows all apps).
    let emergencyOverride: Bool

    /// School operating hours for the day.
    let schoolHours: SchoolHours

    /// The date these policies apply to (YYYY-MM-DD format).
    let date: String

    /// Whether today is a no-school day.
    let noSchool: Bool?

    /// Allowed Wi-Fi SSIDs for on-campus detection.
    let allowedSSIDs: [String]?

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

// MARK: - Scheduled Policy

/// A single period's policy with resolved rules.
struct ScheduledPolicy: Codable, Equatable, Identifiable {
    /// MongoDB ObjectId of the period.
    let periodId: String

    /// Display name of the period (e.g., "1st Period", "Lunch").
    let periodName: String

    /// Type of period (class, lunch, passing, break, free).
    let periodType: String

    /// Start time in HH:mm format.
    let startTime: String

    /// End time in HH:mm format.
    let endTime: String

    /// Whether restrictions are active for this period.
    let isRestricted: Bool

    /// Name of the applied policy (if restricted).
    let policyName: String?

    /// Source of the policy (class, default, accommodation).
    let policySource: String?

    /// Pre-computed block/allow rules.
    let finalRules: FinalRules?

    /// Class name (for class periods).
    let className: String?

    /// Whether a teacher exception modified this policy.
    let exceptionApplied: Bool

    var id: String { periodId }

    /// Converts start time to a Date for the given date string.
    func startDate(on dateString: String, timezone: TimeZone) -> Date? {
        return dateFrom(dateString: dateString, timeString: startTime, timezone: timezone)
    }

    /// Converts end time to a Date for the given date string.
    func endDate(on dateString: String, timezone: TimeZone) -> Date? {
        return dateFrom(dateString: dateString, timeString: endTime, timezone: timezone)
    }

    /// Returns `true` if this is a non-instructional period.
    var isNonInstructional: Bool {
        return ["passing", "lunch", "break", "free"].contains(periodType)
    }

    /// Returns `true` if restrictions should be applied for this period.
    var shouldApplyRestrictions: Bool {
        return isRestricted && !isNonInstructional && finalRules != nil
    }

    private static let dateTimeFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd HH:mm"
        return formatter
    }()

    private func dateFrom(dateString: String, timeString: String, timezone: TimeZone) -> Date? {
        let fullDateTimeString = "\(dateString) \(timeString)"
        let formatter = Self.dateTimeFormatter
        formatter.timeZone = timezone
        return formatter.date(from: fullDateTimeString)
    }
}

// MARK: - Active Exception

/// A teacher-granted exception modifying current restrictions.
struct ActiveException: Codable, Equatable {
    /// Type of exception (allow_all, allow_specific).
    let type: String

    /// Reason provided by the teacher.
    let reason: String?

    /// When the exception expires.
    let expiresAt: Date?

    /// Additional rules granted by the exception.
    let rules: ExceptionRules?

    /// Returns `true` if this is a full bypass exception.
    var isFullBypass: Bool {
        return type == "allow_all"
    }
}

// MARK: - Exception Rules

/// Rules granted by a teacher exception.
struct ExceptionRules: Codable, Equatable {
    /// Category keys to allow (e.g., ["Social", "Entertainment"]).
    let categoryKeys: [String]?

    /// App keys to allow (e.g., ["TikTok", "Instagram"]).
    let appKeys: [String]?
}

// MARK: - School Hours

/// School operating hours with timezone.
struct SchoolHours: Codable, Equatable {
    /// Start time in HH:mm format.
    let start: String

    /// End time in HH:mm format.
    let end: String

    /// IANA timezone identifier (e.g., "America/Los_Angeles").
    let timezone: String

    /// Returns the TimeZone object for this school.
    var timezoneObject: TimeZone? {
        TimeZone(identifier: timezone)
    }

    /// Reusable date formatter for HH:mm time comparisons.
    /// Allocated once and reused to avoid repeated heap allocations in the extension's 50MB limit.
    private static let timeFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm"
        return formatter
    }()

    /// Checks if a given time is within school hours.
    ///
    /// - Parameter date: The date/time to check.
    /// - Returns: `true` if within school hours.
    func isWithinSchoolHours(_ date: Date) -> Bool {
        guard let tz = timezoneObject else { return false }

        let formatter = Self.timeFormatter
        formatter.timeZone = tz

        let currentTime = formatter.string(from: date)
        return currentTime >= start && currentTime < end
    }
}

// MARK: - Activity Name Constants

/// DeviceActivity name for the school-hours boundary schedule.
let schoolHoursActivityName = "Pawse.SchoolHours"

// MARK: - Policy Rules

/// A set of category and app keys for block/allow rules.
struct RuleSet: Codable, Equatable {
    /// Category keys (e.g., "Social", "Games").
    let categoryKeys: [String]

    /// App keys (e.g., "TikTok", "Snapchat").
    let appKeys: [String]
}

/// Final computed rules with separate block and allow sets.
struct FinalRules: Codable, Equatable {
    /// Categories and apps to block.
    let block: RuleSet

    /// Categories and apps to explicitly allow (overrides blocks).
    let allow: RuleSet
}
