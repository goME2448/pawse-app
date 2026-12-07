/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file UserProfile.swift
 * @description Complete user profile model returned from `/api/users/me`.
 * @module Core/Models
 */

import Foundation

// MARK: - UserProfile

/// Complete user profile information.
///
/// Returned from the `/api/users/me` endpoint, this model contains
/// all relevant information about the authenticated student user.
struct UserProfile: Codable, Equatable {
    /// Database ID of the user
    let userId: String

    /// User's first name
    let firstName: String

    /// User's last name
    let lastName: String

    /// School-assigned student ID (e.g., "12345")
    let studentIdSchool: String

    /// Database ID of the user's school
    let schoolId: String

    /// Student's grade level (e.g., "9", "10", "11", "12")
    let gradeLevel: String

    /// Display name of the user's school
    let schoolName: String

    enum CodingKeys: String, CodingKey {
        case userId
        case firstName
        case lastName
        case studentIdSchool
        case schoolId
        case gradeLevel
        case schoolName
    }
}
