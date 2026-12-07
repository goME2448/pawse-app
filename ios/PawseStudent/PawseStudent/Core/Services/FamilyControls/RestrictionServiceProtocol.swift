/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file RestrictionServiceProtocol.swift
 * @description Protocol and error types for Screen Time restriction management.
 * @module Core/Services/FamilyControls
 */

import Foundation
import FamilyControls
import ManagedSettings

// MARK: - RestrictionServiceError

/// Errors that can occur during Screen Time restriction operations.
enum RestrictionServiceError: Error, LocalizedError {

    /// The user denied Family Controls authorization.
    case authorizationDenied

    /// The authorization request failed.
    case authorizationFailed(Error?)

    /// Failed to apply app/category shields.
    case restrictionApplyFailed(Error?)

    /// Failed to remove shields.
    case restrictionRemoveFailed(Error?)

    /// Shield was assigned but read-back verification showed it didn't take effect.
    case shieldApplicationFailed

    /// Shields were set to nil but read-back still shows active shields.
    case shieldClearFailed

    var errorDescription: String? {
        switch self {
        case .authorizationDenied:
            return "Authorization for Family Controls was denied."
        case .authorizationFailed(let underlyingError):
            return "Failed to request Family Controls authorization: \(underlyingError?.localizedDescription ?? "Unknown error")"
        case .restrictionApplyFailed(let underlyingError):
            return "Failed to apply shields: \(underlyingError?.localizedDescription ?? "Unknown error")"
        case .restrictionRemoveFailed(let underlyingError):
            return "Failed to remove shields: \(underlyingError?.localizedDescription ?? "Unknown error")"
        case .shieldApplicationFailed:
            return "Shield was applied but did not take effect. Screen Time may be disabled in Settings."
        case .shieldClearFailed:
            return "Failed to clear shields after retry."
        }
    }
}

// MARK: - RestrictionServiceProtocol

/// Protocol for managing Screen Time app restrictions.
///
/// This protocol abstracts the Apple Screen Time APIs (FamilyControls, ManagedSettings)
/// to allow for easier testing and separation of concerns.
///
/// ## Apple Frameworks Used
/// - **FamilyControls**: Provides authorization for Screen Time access
/// - **ManagedSettings**: Applies app/category shields via `ManagedSettingsStore`
///
/// ## Authorization Flow
/// 1. User must approve Screen Time access in Settings
/// 2. Once approved, the app can apply shields to apps/categories
/// 3. Shields are enforced system-wide until removed
///
/// ## Shield Types
/// - **Application Shields**: Block specific apps by their `ApplicationToken`
/// - **Category Shields**: Block entire categories (Social, Games, etc.) by `ActivityCategoryToken`
protocol RestrictionServiceProtocol {

    /// The current Family Controls authorization status.
    var currentAuthorizationStatus: AuthorizationStatus { get }

    /// Whether any shields are currently active in the ManagedSettingsStore.
    var hasActiveShields: Bool { get }

    /// Human-readable description of current shield state for debugging.
    var shieldStateDescription: String { get }

    /// Whether Screen Time Restrictions are fully enabled (authorized + enforced).
    var isScreenTimeRestrictionsEnabled: Bool { get }

    /// Verifies if Screen Time Restrictions are actually being enforced.
    ///
    /// Uses a probe mechanism to test if the ManagedSettingsStore is working.
    ///
    /// - Returns: `true` if restrictions are enforced, `false` otherwise.
    func verifyScreenTimeRestrictionsEnabled() -> Bool

    /// Requests Family Controls authorization for the specified member type.
    ///
    /// For the student app, use `.individual` to authorize the current user.
    ///
    /// - Parameter member: The family member type to authorize.
    /// - Throws: `RestrictionServiceError.authorizationFailed` if the request fails.
    func requestAuthorization(for member: FamilyControlsMember) async throws

    /// Shields specific activity categories.
    ///
    /// Blocked categories will show the shield overlay when the user tries to open them.
    ///
    /// - Parameter tokens: Set of category tokens to shield.
    /// - Throws: `RestrictionServiceError.authorizationDenied` if not authorized.
    func shieldSpecificActivityCategories(tokens: Set<ActivityCategoryToken>) async throws

    /// Shields specific applications.
    ///
    /// Blocked apps will show the shield overlay when the user tries to open them.
    ///
    /// - Parameter tokens: Set of application tokens to shield.
    /// - Throws: `RestrictionServiceError.authorizationDenied` if not authorized.
    func shieldSpecificApplications(tokens: Set<ApplicationToken>) async throws

    /// Shields both specific applications and categories simultaneously.
    ///
    /// Sets both `shield.applicationCategories` and `shield.applications` in one call,
    /// avoiding the inline nil-clearing that happens when calling the individual methods.
    ///
    /// - Parameters:
    ///   - appTokens: Set of application tokens to shield.
    ///   - categoryTokens: Set of category tokens to shield.
    /// - Throws: `RestrictionServiceError.authorizationDenied` if not authorized.
    func shieldBothAppsAndCategories(appTokens: Set<ApplicationToken>,
                                     categoryTokens: Set<ActivityCategoryToken>) async throws

    /// Removes all shields (apps, categories, and web domains).
    ///
    /// Call this when the student is in an unrestricted period.
    ///
    /// - Throws: `RestrictionServiceError.restrictionRemoveFailed` if removal fails.
    func clearAllShields() async throws

    // MARK: - Lightweight Methods (Minimal Daemon Ops)

    /// Shields a single category token. No read-back verification, no clearing of other shield types.
    /// Exactly 1 daemon write operation.
    func shieldSingleCategory(token: ActivityCategoryToken)

    /// Shields a single application token. No read-back verification, no clearing of other shield types.
    /// Exactly 1 daemon write operation.
    func shieldSingleApplication(token: ApplicationToken)

    /// Clears shields by nil-ing specific properties instead of `clearAllSettings()`.
    /// No read-back verification, no retry loop. Exactly 2 daemon write operations.
    func clearShieldsLightweight()

    /// Clears only category shields. Exactly 1 daemon write.
    func clearCategoryShield()

    /// Clears only application shields. Exactly 1 daemon write.
    func clearApplicationShield()

    // MARK: - Rotating Mapping Stores

    /// Creates a fresh named ManagedSettingsStore for the given mapping cycle.
    /// Each cycle gets its own daemon-side store to avoid state accumulation.
    /// Lightweight shield methods will operate on this store until it is cleared.
    func prepareMappingStore(cycleIndex: Int)

    /// Calls `clearAllSettings()` on the current mapping store (full daemon-side reset).
    func clearCurrentMappingStore()

    /// Clears all mapping stores used during the onboarding flow and resets
    /// lightweight methods back to the production store.
    func cleanupAllMappingStores()

    /// Staggered variant — clears each mapping store with a brief pause between
    /// operations to reduce daemon pressure and LaunchServices rate-limiting.
    func cleanupAllMappingStoresStaggered() async
}
