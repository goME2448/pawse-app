/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file RestrictionService.swift
 * @description Implementation of Screen Time restriction management using Apple's APIs.
 * @module Core/Services/FamilyControls
 */

import Foundation
import FamilyControls
import ManagedSettings

// MARK: - RestrictionService

/// Implementation of `RestrictionServiceProtocol` using Apple's Screen Time APIs.
///
/// Uses `AuthorizationCenter` for permission management and `ManagedSettingsStore`
/// for applying/removing app shields.
///
/// ## ManagedSettingsStore
/// The store is named "PawseIndividualStore" to identify our app's restrictions.
/// Multiple apps can have their own stores - ours won't conflict with others.
///
/// ## Shield Behavior
/// When a shield is applied:
/// 1. The app icon appears dimmed on the home screen
/// 2. Opening the app shows a full-screen "Time Limit" overlay
/// 3. The user cannot bypass without Screen Time passcode (which they don't have)
class RestrictionService: RestrictionServiceProtocol {

    // MARK: - Properties

    /// System authorization center for Family Controls.
    private let authorizationCenter = AuthorizationCenter.shared

    /// The managed settings store for applying shields.
    private let store = ManagedSettingsStore(named: .individual)

    // MARK: - Authorization

    var currentAuthorizationStatus: AuthorizationStatus {
        return authorizationCenter.authorizationStatus
    }

    func requestAuthorization(for member: FamilyControlsMember) async throws {
        print("[RestrictionService] Requesting authorization...")
        do {
            try await authorizationCenter.requestAuthorization(for: member)
            print("[RestrictionService] Authorization request completed")
        } catch {
            print("[RestrictionService] Authorization failed: \(error)")
            throw RestrictionServiceError.authorizationFailed(error)
        }
    }

    // MARK: - Shield Management

    func shieldSpecificActivityCategories(tokens: Set<ActivityCategoryToken>) async throws {
        print("[RestrictionService] Shielding \(tokens.count) categories")
        guard authorizationCenter.authorizationStatus == .approved else {
            throw RestrictionServiceError.authorizationDenied
        }

        // Clear app shields inline to minimize total store mutations
        store.shield.applications = nil
        store.shield.applicationCategories = .specific(tokens)

        // Verify the shield was actually applied
        if case .specific(let applied, _) = store.shield.applicationCategories, !applied.isEmpty {
            print("[RestrictionService] Category shields verified (\(applied.count) applied)")
        } else {
            print("[RestrictionService] Category shields failed to apply")
            throw RestrictionServiceError.shieldApplicationFailed
        }
    }

    func shieldSpecificApplications(tokens: Set<ApplicationToken>) async throws {
        print("[RestrictionService] Shielding \(tokens.count) applications")
        guard authorizationCenter.authorizationStatus == .approved else {
            throw RestrictionServiceError.authorizationDenied
        }

        // Clear category shields inline to minimize total store mutations
        store.shield.applicationCategories = nil
        store.shield.applications = tokens

        // Verify the shield was actually applied
        if let applied = store.shield.applications, !applied.isEmpty {
            print("[RestrictionService] Application shields verified (\(applied.count) applied)")
        } else {
            print("[RestrictionService] Application shields failed to apply")
            throw RestrictionServiceError.shieldApplicationFailed
        }
    }

    func shieldBothAppsAndCategories(appTokens: Set<ApplicationToken>,
                                     categoryTokens: Set<ActivityCategoryToken>) async throws {
        print("[RestrictionService] Shielding \(categoryTokens.count) categories + \(appTokens.count) applications simultaneously")
        guard authorizationCenter.authorizationStatus == .approved else {
            throw RestrictionServiceError.authorizationDenied
        }

        store.shield.applicationCategories = .specific(categoryTokens)
        store.shield.applications = appTokens

        // Verify categories applied
        if case .specific(let appliedCats, _) = store.shield.applicationCategories, !appliedCats.isEmpty {
            print("[RestrictionService] Category shields verified (\(appliedCats.count) applied)")
        } else if !categoryTokens.isEmpty {
            print("[RestrictionService] Category shields failed to apply")
            throw RestrictionServiceError.shieldApplicationFailed
        }

        // Verify apps applied
        if let appliedApps = store.shield.applications, !appliedApps.isEmpty {
            print("[RestrictionService] Application shields verified (\(appliedApps.count) applied)")
        } else if !appTokens.isEmpty {
            print("[RestrictionService] Application shields failed to apply")
            throw RestrictionServiceError.shieldApplicationFailed
        }
    }

    func clearAllShields() async throws {
        print("[RestrictionService] Clearing all settings (atomic reset)...")
        store.clearAllSettings()

        // Verify shields were actually cleared
        if hasActiveShields {
            print("[RestrictionService] Shields still active after clearAllSettings, retrying...")
            store.clearAllSettings()

            if hasActiveShields {
                print("[RestrictionService] Shields still active after retry")
                throw RestrictionServiceError.shieldClearFailed
            }
        }
        print("[RestrictionService] All shields cleared")
    }

    // MARK: - Shield State

    var hasActiveShields: Bool {
        let hasAppShields = store.shield.applications != nil && !store.shield.applications!.isEmpty
        let hasCategoryShields: Bool

        if case .specific(let categories, _) = store.shield.applicationCategories {
            hasCategoryShields = !categories.isEmpty
        } else {
            hasCategoryShields = false
        }

        return hasAppShields || hasCategoryShields
    }

    var shieldStateDescription: String {
        let appCount = store.shield.applications?.count ?? 0
        let categoryCount: Int
        if case .specific(let categories, _) = store.shield.applicationCategories {
            categoryCount = categories.count
        } else {
            categoryCount = 0
        }
        return "Apps: \(appCount), Categories: \(categoryCount)"
    }

    // MARK: - Verification

    /// Verifies Screen Time Restrictions are actually enforced by checking authorization status.
    func verifyScreenTimeRestrictionsEnabled() -> Bool {
        let isEnabled = authorizationCenter.authorizationStatus == .approved
        print("[RestrictionService] Screen Time verification: enabled=\(isEnabled)")
        return isEnabled
    }

    // MARK: - Lightweight Methods (Minimal Daemon Ops)

    /// Current mapping store — when set, lightweight methods operate on this store
    /// instead of the production store. Each mapping cycle gets a fresh store.
    private var mappingStore: ManagedSettingsStore?

    /// Tracks all store names used during mapping so they can all be cleaned up.
    private var usedMappingStoreNames: [ManagedSettingsStore.Name] = []

    /// The store to use for lightweight shield operations.
    /// Returns the mapping store if one is active, otherwise the production store.
    private var activeStore: ManagedSettingsStore {
        mappingStore ?? store
    }

    func shieldSingleCategory(token: ActivityCategoryToken) {
        print("[RestrictionService] Lightweight: shielding 1 category (store: \(mappingStore != nil ? "mapping" : "production"))")
        activeStore.shield.applicationCategories = .specific([token])
    }

    func shieldSingleApplication(token: ApplicationToken) {
        print("[RestrictionService] Lightweight: shielding 1 application (store: \(mappingStore != nil ? "mapping" : "production"))")
        activeStore.shield.applications = [token]
    }

    func clearShieldsLightweight() {
        print("[RestrictionService] Lightweight: clearing shields")
        activeStore.shield.applicationCategories = nil
        activeStore.shield.applications = nil
    }

    func clearCategoryShield() {
        print("[RestrictionService] Lightweight: clearing category shield")
        activeStore.shield.applicationCategories = nil
    }

    func clearApplicationShield() {
        print("[RestrictionService] Lightweight: clearing application shield")
        activeStore.shield.applications = nil
    }

    // MARK: - Rotating Mapping Stores

    func prepareMappingStore(cycleIndex: Int) {
        let name = ManagedSettingsStore.Name("PawseMapping\(cycleIndex)")
        mappingStore = ManagedSettingsStore(named: name)
        usedMappingStoreNames.append(name)
        print("[RestrictionService] Prepared mapping store: PawseMapping\(cycleIndex)")
    }

    func clearCurrentMappingStore() {
        guard let current = mappingStore else { return }
        current.clearAllSettings()
        mappingStore = nil
        print("[RestrictionService] Cleared current mapping store (clearAllSettings)")
    }

    func cleanupAllMappingStores() {
        print("[RestrictionService] Cleaning up \(usedMappingStoreNames.count) mapping stores")
        for name in usedMappingStoreNames {
            ManagedSettingsStore(named: name).clearAllSettings()
        }
        usedMappingStoreNames.removeAll()
        mappingStore = nil
        print("[RestrictionService] All mapping stores cleaned up")
    }

    /// Staggered cleanup — clears each mapping store with a brief pause between operations
    /// to reduce daemon pressure and LaunchServices rate-limiting.
    func cleanupAllMappingStoresStaggered() async {
        let count = usedMappingStoreNames.count
        print("[RestrictionService] Staggered cleanup of \(count) mapping stores")
        for name in usedMappingStoreNames {
            ManagedSettingsStore(named: name).clearAllSettings()
            try? await Task.sleep(nanoseconds: 100_000_000) // 100ms between clears
        }
        usedMappingStoreNames.removeAll()
        mappingStore = nil
        print("[RestrictionService] Staggered cleanup complete")
    }

    var isScreenTimeRestrictionsEnabled: Bool {
        guard authorizationCenter.authorizationStatus == .approved else {
            return false
        }
        return verifyScreenTimeRestrictionsEnabled()
    }
}

// MARK: - ManagedSettingsStore.Name Extension

extension ManagedSettingsStore.Name {
    /// The store name used by Pawse for individual (student) restrictions.
    static let individual = Self("PawseIndividualStore")
}
