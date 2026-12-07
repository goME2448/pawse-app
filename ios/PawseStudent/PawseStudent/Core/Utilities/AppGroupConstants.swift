/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AppGroupConstants.swift
 * @description Shared constants for App Group UserDefaults keys used for
 *              communication between the main app and extensions.
 * @module Core/Utilities
 */

import Foundation

// MARK: - AppGroupConstants

/// Constants for App Group UserDefaults keys.
///
/// These keys enable data sharing between:
/// - Main app (PawseStudent)
/// - DeviceActivityMonitor extension (PawseMonitor)
/// - ShieldConfiguration extension (PawseShieldConfig)
/// - ShieldAction extension (PawseShieldAction)
///
/// All keys use the "Pawse_" prefix to avoid collisions.
struct AppGroupConstants {

    /// App Group identifier shared by all targets
    static let appGroupIdentifier = "group.com.LockInApp.DeviceActivityMonitor"

    // MARK: - Server Configuration

    /// Base URL for the Pawse backend API.
    /// Change this single value when switching between development/production servers.
    /// - Development (ngrok): "https://your-tunnel.ngrok-free.app"
    /// - Production: "https://api.pawseapp.com"
    static let serverBaseURL = "https://api.pawseapp.com"

    /// Family Activity selection data from Screen Time picker
    static let familyActivitySelectionDataKey = "Pawse_FamilyActivitySelectionData"

    // MARK: - App/Category Verification Flow Keys

    /// The internal key being verified (e.g., "Social", "Safari")
    /// Written by SetupViewModel, read by ShieldConfigurationExtension
    static let verificationTargetInternalKey = "Pawse_Verification_TargetInternalKey"

    /// Expected display name for verification UI
    /// Written by SetupViewModel, read by ShieldConfigurationExtension
    static let verificationExpectedDisplayNameKey = "Pawse_Verification_ExpectedDisplayNameKey"

    /// Candidate token data being verified
    /// Written by SetupViewModel, read by ShieldConfigurationExtension
    static let verificationCandidateTokenDataKey = "Pawse_Verification_CandidateTokenDataKey"

    /// Expected bundle ID for app verification
    /// Written by SetupViewModel, read by ShieldConfigurationExtension
    static let verificationExpectedBundleIdKey = "Pawse_Verification_ExpectedBundleIdKey"

    /// Verification outcome: "confirmed_match" or "mismatch_retry"
    /// Written by ShieldActionExtension, read by SetupViewModel
    static let verificationOutcomeKey = "Pawse_Verification_Outcome"

    /// Internal key that the outcome applies to
    /// Written by ShieldActionExtension, read by SetupViewModel
    static let verificationOutcomeForInternalKeyKey = "Pawse_Verification_OutcomeForInternalKeyKey"

    /// Confirmed token data after successful verification
    /// Written by ShieldActionExtension, read by SetupViewModel
    static let verificationOutcomeTokenDataKey = "Pawse_Verification_OutcomeTokenDataKey"

    /// Unique identifier of the last mapping return notification
    /// Written by ShieldActionExtension, read by SetupViewModel for cleanup
    static let lastMappingNotificationIdKey = "Pawse_LastMappingNotificationId"

    // MARK: - Finalized Mappings Keys

    /// Dictionary of [InternalKey: ActivityCategoryToken data]
    /// Written by SetupViewModel after mapping flow, read by PawseMonitor/PolicyEngine
    static let finalizedCategoryMappingsKey = "Pawse_FinalizedCategoryMappingsKey"

    /// Dictionary of [InternalKey: ApplicationToken data]
    /// Written by SetupViewModel after mapping flow, read by PawseMonitor/PolicyEngine
    static let finalizedAppMappingsKey = "Pawse_FinalizedAppMappingsKey"

    // MARK: - Policy & Schedule Keys

    /// Full day's scheduled policies with pre-resolved rules per period
    /// Written by PolicyEngine.processScheduledPolicies, read by PawseMonitor
    static let scheduledPoliciesKey = "Pawse_ScheduledPolicies"

    /// School operating hours configuration
    static let schoolHoursKey = "Pawse_SchoolHours"

    /// Cached user profile for offline access
    static let cachedUserProfileKey = "Pawse_CachedUserProfile"

    /// Whether the setup/onboarding flow has been completed
    static let setupCompletedKey = "Pawse_SetupCompleted"

    // MARK: - Geofence Keys

    /// School boundary polygon data for on-campus detection
    /// Stored locally only - never sent to server
    static let geoBoundaryKey = "Pawse_GeoBoundary"

    /// Current on-campus status based on geofence
    /// Stored locally only - never sent to server
    static let isOnCampusKey = "Pawse_IsOnCampus"

    // MARK: - Compliance Violation Detection Keys

    /// Timestamp when a compliance violation was detected by the extension
    /// Written by PawseMonitor when blocked apps are used during restricted period
    static let violationDetectedAtKey = "Pawse_ViolationDetectedAt"

    /// The period ID where the violation occurred
    /// Written by PawseMonitor, read by main app for reporting
    static let violationPeriodIdKey = "Pawse_ViolationPeriodId"

    /// Whether auth was revoked when violation was detected
    /// Written by PawseMonitor, read by main app for reporting
    static let violationAuthRevokedKey = "Pawse_ViolationAuthRevoked"

    /// Timestamp of last successful compliance check by extension
    /// Updated by PawseMonitor at each interval callback
    static let lastComplianceCheckAtKey = "Pawse_LastComplianceCheckAt"

    /// Auth status at last compliance check (true = approved)
    /// Updated by PawseMonitor at each interval callback
    static let lastComplianceAuthApprovedKey = "Pawse_LastComplianceAuthApproved"

    // MARK: - Escalation Keys

    /// Flag indicating Level 3 escalation fired but backend hasn't been notified yet.
    /// Set by UNNotification delivery, cleared by main app when it sends the backend report.
    static let pendingTeacherNotificationKey = "Pawse_PendingTeacherNotification"

    /// Timestamp when escalation started. Used to verify Level 3 has actually elapsed
    /// before sending the backend report on app relaunch.
    static let escalationStartTimeKey = "Pawse_EscalationStartTime"

    /// Identifier prefix for dead-man's-switch notifications scheduled by PawseMonitor.
    /// Cancelled by HeartbeatScheduler on each successful heartbeat with Screen Time approved.
    static let deadManSwitchPrefix = "pawse.deadman."

    // MARK: - Extension Keys

    /// JWT access token stored in App Group (read by PawseNotificationService)
    static let accessTokenKey = "Pawse_AccessToken"

    /// API base URL stored in App Group (read by PawseNotificationService)
    static let apiBaseUrlKey = "Pawse_ApiBaseUrl"

    /// Refresh token stored in App Group (wiped on app deletion, unlike Keychain)
    static let refreshTokenKey = "Pawse_RefreshToken"

    /// Stored IDFV for detecting device changes after iCloud backup restore
    static let storedIDFVKey = "Pawse_StoredIDFV"

    /// Cached Screen Time authorization status (written by main app + PawseMonitor, read by PawseNotificationService)
    /// Values: "approved", "denied", "notDetermined"
    static let cachedScreenTimeStatusKey = "Pawse_CachedScreenTimeStatus"

    /// Cached notification permission status (written by main app, read by PawseNotificationService)
    static let cachedNotificationStatusKey = "Pawse_CachedNotificationStatus"

    /// Cached location permission status (written by main app, read by PawseNotificationService)
    static let cachedLocationStatusKey = "Pawse_CachedLocationStatus"

    // MARK: - DeviceActivity Names

    /// DeviceActivity name for the school-hours boundary schedule.
    static let schoolHoursActivityName = "Pawse.SchoolHours"

    /// Prefix for compliance checkpoint activity names within periods.
    /// Format: "Pawse.Checkpoint.<periodId>.<index>"
    static let checkpointActivityPrefix = "Pawse.Checkpoint."
}

// MARK: - UserDefaults Extension

extension UserDefaults {
    /// Convenience accessor for the shared App Group UserDefaults.
    /// Returns nil if the App Group is not properly configured.
    static var appGroup: UserDefaults? {
        return UserDefaults(suiteName: AppGroupConstants.appGroupIdentifier)
    }
}

// MARK: - Notification Names

extension Notification.Name {
    /// Posted to request an immediate policy sync
    static let forcePolicySync = Notification.Name("com.PawseApp.forcePolicySync")

    /// Posted after policy data has been updated
    static let policyDidUpdate = Notification.Name("com.PawseApp.policyDidUpdate")

    /// Posted when the user's session is invalidated (e.g., token expired)
    static let userSessionInvalidated = Notification.Name("com.PawseApp.userSessionInvalidated")

    /// Posted when geofence on/off campus status changes
    static let geofenceStatusChanged = Notification.Name("com.PawseApp.geofenceStatusChanged")

    /// Posted when region monitoring fails and recovery is not possible.
    /// Indicates geofence coverage is degraded (e.g., iOS 20-region limit hit).
    static let geofenceCoverageDegraded = Notification.Name("com.PawseApp.geofenceCoverageDegraded")
}
