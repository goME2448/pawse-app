/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SchoolInfo.swift
 * @description School and district information models for school selection during onboarding.
 * @module Core/Models
 */

import Foundation

// MARK: - DistrictInfo

/// Information about a school district.
struct DistrictInfo: Codable, Equatable, Hashable {
    /// Database ID of the district
    let districtId: String

    /// Display name of the district
    let districtName: String
}

// MARK: - SchoolInfo

/// Information about a school for display and selection.
///
/// Used during onboarding when students select their school from a list.
/// The `Identifiable` conformance enables use in SwiftUI lists.
struct SchoolInfo: Codable, Equatable, Hashable, Identifiable {
    /// Identifiable conformance using schoolId
    var id: String { schoolId }

    /// Database ID of the school
    let schoolId: String

    /// Display name of the school
    let schoolName: String

    /// Parent district information
    let districtId: DistrictInfo

    /// IANA timezone identifier for the school (e.g., "America/New_York")
    let timezone: String
}
