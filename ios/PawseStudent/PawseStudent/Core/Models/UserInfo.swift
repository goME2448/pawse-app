/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file UserInfo.swift
 * @description Basic user information model for minimal user identification.
 * @module Core/Models
 */

import Foundation

// MARK: - UserInfo

/// Basic user information for identification purposes.
///
/// This is a minimal model used in contexts where only basic user
/// identification is needed. For full user details, see `UserProfile`.
struct UserInfo: Codable, Equatable {
    /// Database ID of the user
    let userId: String

    /// User's first name
    let firstName: String

    /// User's last name
    let lastName: String

    /// Database ID of the user's school
    let schoolId: String
}
