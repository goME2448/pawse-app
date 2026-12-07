/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PeriodInfo.swift
 * @description Model representing a single period within a daily schedule.
 * @module Core/Models
 */

import Foundation

// MARK: - PeriodInfo

/// Information about a single period in the school day.
///
/// Used for displaying the schedule to students and for determining
/// period boundaries. Note that policy information is contained in
/// `ScheduledPolicy`, not here - this model focuses on schedule display.
struct PeriodInfo: Identifiable, Codable, Hashable {
    /// Unique identifier for the period
    let id: String

    /// Display name (e.g., "Period 1", "Lunch", "Advisory")
    let periodName: String

    /// Start time of the period
    let startTime: Date

    /// End time of the period
    let endTime: Date

    /// Type of period (class, lunch, passing, etc.)
    let periodType: PeriodType

    // MARK: - Computed Properties

    /// Duration of the period in seconds.
    var duration: TimeInterval {
        return endTime.timeIntervalSince(startTime)
    }

    // MARK: - CodingKeys

    enum CodingKeys: String, CodingKey {
        case id
        case periodName
        case startTime
        case endTime
        case periodType
    }

    // MARK: - Initializer

    /// Creates a new PeriodInfo instance.
    /// - Parameters:
    ///   - id: Unique identifier (defaults to a new UUID)
    ///   - periodName: Display name of the period
    ///   - startTime: When the period starts
    ///   - endTime: When the period ends
    ///   - periodType: The type of period
    init(
        id: String = UUID().uuidString,
        periodName: String,
        startTime: Date,
        endTime: Date,
        periodType: PeriodType
    ) {
        self.id = id
        self.periodName = periodName
        self.startTime = startTime
        self.endTime = endTime
        self.periodType = periodType
    }
}
