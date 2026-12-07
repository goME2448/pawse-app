/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TokenStorageServiceProtocol.swift
 * @description Protocol defining secure token storage operations.
 * @module Core/Services/Security
 */

// MARK: - TokenStorageServiceProtocol

/// Protocol for secure storage and retrieval of authentication tokens.
///
/// Implementations should store tokens securely (e.g., in the iOS Keychain)
/// to prevent unauthorized access to authentication credentials.
///
/// ## Token Types
/// - **Access Token**: JWT for API authentication (30 days)
/// - **Refresh Token**: Long-lived token for obtaining new access tokens (90 days)
///
/// ## Security Considerations
/// - Tokens should never be stored in plain text or UserDefaults
/// - The Keychain is the recommended storage mechanism on iOS
/// - Tokens should be cleared on logout or session invalidation
protocol TokenStorageServiceProtocol {

    /// Saves the access token to secure storage.
    ///
    /// - Parameter token: The JWT access token to save.
    func saveAccessToken(token: String)

    /// Retrieves the access token from secure storage.
    ///
    /// - Returns: The stored access token, or `nil` if not present.
    func getAccessToken() -> String?

    /// Saves the refresh token to secure storage.
    ///
    /// - Parameter token: The refresh token to save.
    func saveRefreshToken(token: String)

    /// Retrieves the refresh token from secure storage.
    ///
    /// - Returns: The stored refresh token, or `nil` if not present.
    func getRefreshToken() -> String?

    /// Deletes all stored tokens from secure storage.
    ///
    /// Call this during logout or when the session is invalidated.
    func deleteTokens()

    // MARK: - Device Identity

    /// Saves the device's identifierForVendor at registration time.
    /// Used to detect device changes (e.g., phone clone/restore).
    func saveDeviceIdentifier(_ id: String)

    /// Retrieves the stored device identifier.
    func getDeviceIdentifier() -> String?

    // MARK: - iCloud Recovery

    /// Saves a recovery token with iCloud Keychain sync enabled.
    /// This allows a fresh-setup device to recover the student's session
    /// if they sign in with the same Apple ID.
    func saveRecoveryToken(token: String)

    /// Retrieves the iCloud-synced recovery token.
    func getRecoveryToken() -> String?

    /// Deletes the iCloud-synced recovery token.
    func deleteRecoveryToken()

    // MARK: - First Name (Welcome Back)

    /// Saves the student's first name to iCloud Keychain for reinstall greeting.
    func saveFirstName(_ name: String)

    /// Retrieves the student's first name from iCloud Keychain.
    func getFirstName() -> String?
}
