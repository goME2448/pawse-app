/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PreviewHelpers.swift
 * @description Helper functions for SwiftUI previews.
 *              Creates service instances for preview providers.
 * @module Preview Content
 */

import Foundation

#if DEBUG
// MARK: - Preview Helpers

/// Creates a tuple of service instances for use in SwiftUI previews.
///
/// - Returns: Tuple containing API service, restriction service, and token storage
func createPreviewServices() -> (
    apiService: APIServiceProtocol,
    restrictionService: RestrictionServiceProtocol,
    tokenStorageService: TokenStorageServiceProtocol
) {

    let tokenStorage = KeychainTokenStorageService()
    let apiService = APIService(tokenStorage: tokenStorage)
    let restrictionService = RestrictionService()

    return (apiService, restrictionService, tokenStorage)
}
#endif
