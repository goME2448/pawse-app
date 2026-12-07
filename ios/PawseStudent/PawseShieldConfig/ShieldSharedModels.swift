/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ShieldSharedModels.swift
 * @description Shared constants for the Shield Configuration extension.
 * @module PawseShieldConfig
 *
 * @note This file is duplicated in PawseShieldAction since extensions compile separately.
 */

import Foundation

// MARK: - App Group Constants

/// Constants for App Group communication during onboarding verification.
struct AppGroupConstants {
    /// The App Group identifier shared by all Pawse components.
    static let appGroupIdentifier = "group.com.LockInApp.DeviceActivityMonitor"

    // MARK: - Verification Flow Keys

    /// The internal key being verified (e.g., "Social", "TikTok").
    /// Set by main app before verification, read by Shield extensions.
    static let verificationTargetInternalKey = "Pawse_Verification_TargetInternalKey"

    /// Expected display name for validation.
    static let verificationExpectedDisplayNameKey = "Pawse_Verification_ExpectedDisplayNameKey"

    /// Candidate token data for the item being verified.
    static let verificationCandidateTokenDataKey = "Pawse_Verification_CandidateTokenDataKey"

    /// Expected bundle ID for app verification.
    static let verificationExpectedBundleIdKey = "Pawse_Verification_ExpectedBundleIdKey"

    // MARK: - Verification Outcome Keys

    /// The verification outcome ("confirmed_match" or "mismatch_retry").
    /// Written by ShieldActionExtension, read by main app.
    static let verificationOutcomeKey = "Pawse_Verification_Outcome"

    /// The internal key that was verified (for correlation).
    static let verificationOutcomeForInternalKeyKey = "Pawse_Verification_OutcomeForInternalKeyKey"

    /// The confirmed token data (only set on successful match).
    /// Written by ShieldActionExtension, read by main app.
    static let verificationOutcomeTokenDataKey = "Pawse_Verification_OutcomeTokenDataKey"

    /// Unique identifier of the last mapping return notification.
    /// Written by ShieldActionExtension, read by main app for cleanup.
    static let lastMappingNotificationIdKey = "Pawse_LastMappingNotificationId"
}

// MARK: - UserDefaults Extension

extension UserDefaults {
    /// Returns the App Group UserDefaults for shared data access.
    static var appGroup: UserDefaults? {
        return UserDefaults(suiteName: AppGroupConstants.appGroupIdentifier)
    }
}
