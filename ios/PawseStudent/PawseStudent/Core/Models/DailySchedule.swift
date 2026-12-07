/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DailySchedule.swift
 * @description Model representing a day's schedule of periods.
 * @module Core/Models
 */

import Foundation

// MARK: - DailySchedule

/// Represents a complete daily schedule with all periods.
///
/// Used primarily for displaying the schedule to students and for
/// determining the current period context.
struct DailySchedule: Codable, Hashable {
    /// The date this schedule applies to
    let date: Date

    /// All periods in the schedule, ordered by start time
    let periods: [PeriodInfo]

    /// IANA timezone identifier for the school (e.g., "America/New_York")
    let schoolTimezone: String?

    // MARK: - Factory Methods

    /// Creates an empty schedule for the current date.
    /// Used as a placeholder while loading or when no schedule is available.
    static var empty: DailySchedule {
        DailySchedule(date: Date(), periods: [], schoolTimezone: nil)
    }

    // MARK: - Helper Methods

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
}
