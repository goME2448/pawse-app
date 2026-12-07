/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PeriodType.swift
 * @description Enumeration of all possible period types in a school schedule.
 * @module Core/Models
 */

import Foundation

// MARK: - PeriodType

/// Types of periods that can appear in a school schedule.
///
/// Period types determine UI presentation and can influence policy behavior.
/// The raw values match the backend API's period type identifiers.
enum PeriodType: String, Codable, CaseIterable, Hashable {
    /// Regular instructional class period
    case classPeriod = "class"

    /// Transition time between classes
    case passingTime = "passing"

    /// Lunch break
    case lunch = "lunch"

    /// General break time (e.g., recess, snack break)
    case breakTime = "break"

    /// School-wide assembly
    case assembly = "assembly"

    /// Unstructured free period
    case freePeriod = "free"

    /// Supervised study hall
    case studyHall = "study_hall"

    /// Time before school officially starts
    case beforeSchool = "before_school"

    /// Time after school officially ends
    case afterSchool = "after_school"

    /// Generic period type for special cases
    case other = "other"

    /// In-school period without specific classification
    case inSchoolUnspecified = "in_school_unspecified"

    /// Fallback for unrecognized period types from the API
    case unknown

    // MARK: - Custom Decoding

    /// Custom decoder that handles unknown period types gracefully.
    /// If the API returns an unrecognized type, this defaults to `.unknown`
    /// rather than failing decoding entirely.
    public init(from decoder: Decoder) throws {
        let rawValue = try decoder.singleValueContainer().decode(String.self)
        self = PeriodType(rawValue: rawValue) ?? .unknown
    }
}
