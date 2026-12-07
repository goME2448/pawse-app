/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file KeychainTokenStorageService.swift
 * @description Keychain-based implementation of secure token storage.
 * @module Core/Services/Security
 */

import Foundation
import KeychainSwift

// MARK: - KeychainTokenStorageService

/// Secure token storage implementation using the iOS Keychain.
///
/// Uses the KeychainSwift library for simplified Keychain access.
/// Tokens are stored with a common prefix to identify app-related items.
///
/// ## Security
/// The iOS Keychain provides:
/// - Hardware-backed encryption on devices with Secure Enclave
/// - Protection against unauthorized access
/// - Persistence across app reinstalls (by default)
///
/// ## Key Prefix
/// All keys are prefixed with `com.pawseapp.student.` to avoid conflicts
/// with other apps or keychain items.
class KeychainTokenStorageService: TokenStorageServiceProtocol {

    // MARK: - Properties

    /// KeychainSwift instance with app-specific prefix.
    private let keychain = KeychainSwift(keyPrefix: "com.pawseapp.student.")

    /// Keychain key for the JWT access token.
    private let accessTokenKey = "accessToken"

    /// Keychain key for the refresh token.
    private let refreshTokenKey = "refreshToken"

    /// Keychain key for the stored device identifier (IDFV).
    private let deviceIdentifierKey = "deviceIdentifier"

    /// App Group UserDefaults for auth token storage.
    /// Tokens stored here are wiped on app deletion (unlike Keychain),
    /// which eliminates the split-brain state on reinstall.
    private let appGroup = UserDefaults(suiteName: "group.com.LockInApp.DeviceActivityMonitor")

    /// Separate KeychainSwift instance with iCloud sync enabled for recovery tokens.
    /// Uses the same prefix but with `synchronizable = true` so the token
    /// syncs to new devices via iCloud Keychain even on fresh setup.
    private let iCloudKeychain: KeychainSwift = {
        let kc = KeychainSwift(keyPrefix: "com.pawseapp.student.")
        kc.synchronizable = true
        return kc
    }()

    /// Keychain key for the iCloud-synced recovery token.
    private let recoveryTokenKey = "recoveryToken"

    /// Keychain key for the student's first name (for Welcome Back display).
    private let firstNameKey = "firstName"

    // MARK: - TokenStorageServiceProtocol

    func saveAccessToken(token: String) {
        appGroup?.set(token, forKey: AppGroupConstants.accessTokenKey)
        print("[TokenStorage] Access token saved to App Group")
    }

    func getAccessToken() -> String? {
        let token = appGroup?.string(forKey: AppGroupConstants.accessTokenKey)
        if token == nil {
            print("[TokenStorage] No access token in App Group")
        }
        return token
    }

    func saveRefreshToken(token: String) {
        appGroup?.set(token, forKey: AppGroupConstants.refreshTokenKey)
        print("[TokenStorage] Refresh token saved to App Group")
    }

    func getRefreshToken() -> String? {
        return appGroup?.string(forKey: AppGroupConstants.refreshTokenKey)
    }

    func deleteTokens() {
        print("[TokenStorage] Deleting all tokens...")

        // Clear auth tokens from App Group
        appGroup?.removeObject(forKey: AppGroupConstants.accessTokenKey)
        appGroup?.removeObject(forKey: AppGroupConstants.refreshTokenKey)
        appGroup?.removeObject(forKey: AppGroupConstants.storedIDFVKey)
        print("[TokenStorage] App Group tokens cleared")

        // Clear iCloud recovery token (prevents stale recovery after admin reset)
        iCloudKeychain.delete(recoveryTokenKey)
        iCloudKeychain.delete(firstNameKey)
        print("[TokenStorage] iCloud Keychain cleared")

        // Clear legacy Keychain tokens from old builds (one-time cleanup)
        keychain.delete(accessTokenKey)
        keychain.delete(refreshTokenKey)
        keychain.delete(deviceIdentifierKey)
    }

    // MARK: - Device Identity

    func saveDeviceIdentifier(_ id: String) {
        appGroup?.set(id, forKey: AppGroupConstants.storedIDFVKey)
        print("[TokenStorage] Device IDFV saved to App Group")
    }

    func getDeviceIdentifier() -> String? {
        return appGroup?.string(forKey: AppGroupConstants.storedIDFVKey)
    }

    // MARK: - iCloud Recovery

    func saveRecoveryToken(token: String) {
        let success = iCloudKeychain.set(token, forKey: recoveryTokenKey)
        if success {
            print("[KeychainService] Recovery token saved (iCloud sync enabled)")
        } else {
            print("[KeychainService] Error saving recovery token")
        }
    }

    func getRecoveryToken() -> String? {
        return iCloudKeychain.get(recoveryTokenKey)
    }

    func deleteRecoveryToken() {
        iCloudKeychain.delete(recoveryTokenKey)
        print("[KeychainService] Recovery token deleted")
    }

    // MARK: - First Name (Welcome Back)

    /// Saves the student's first name to iCloud Keychain for reinstall greeting.
    func saveFirstName(_ name: String) {
        iCloudKeychain.set(name, forKey: firstNameKey)
        print("[KeychainService] First name saved to iCloud Keychain")
    }

    /// Retrieves the student's first name from iCloud Keychain.
    func getFirstName() -> String? {
        return iCloudKeychain.get(firstNameKey)
    }
}
