/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AuthResponse.swift
 * @description Authentication response model from device registration endpoint.
 * @module Core/Models
 */

import Foundation

// MARK: - AuthResponse

/// Response from the `/api/auth/register` endpoint.
///
/// Contains the JWT tokens and user information returned after
/// successful device registration. The access token is used for
/// subsequent API calls, while the refresh token enables token renewal.
struct AuthResponse: Codable, Equatable {
    /// Success message from the server
    let message: String

    /// JWT access token for API authentication
    let accessToken: String

    /// Basic user information
    let user: UserInfo

    /// JWT refresh token for obtaining new access tokens
    let refreshToken: String?
}
