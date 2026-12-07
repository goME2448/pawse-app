/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AppServices.swift
 * @description Dependency injection container for core application services.
 * @module Core/Utilities
 */

import Foundation

// MARK: - AppServices

/// Dependency injection container providing access to core services.
///
/// AppServices creates and holds references to all service dependencies,
/// enabling:
/// - Consistent service instances across the app
/// - Easy testing through protocol-based injection
/// - Centralized initialization logging
///
/// Usage:
/// ```swift
/// let services = await AppServices()
/// let policy = try await services.apiService.fetchScheduledPolicies()
/// ```
@MainActor
class AppServices: ObservableObject {
    /// Service for secure token storage in Keychain
    let tokenStorageService: TokenStorageServiceProtocol

    /// Service for all backend API communication
    let apiService: APIServiceProtocol

    /// Service for Screen Time restrictions
    let restrictionService: RestrictionServiceProtocol

    /// Initializes all services with default implementations.
    init() {
        self.tokenStorageService = KeychainTokenStorageService()
        self.apiService = APIService.shared
        self.restrictionService = RestrictionService()
        print("AppServices: All services initialized.")
    }
}
