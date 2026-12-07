/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DomainMapResponse.swift
 * @description Response model for the GET /api/policy/domain-map endpoint.
 * @module Core/Models
 */

import Foundation

/// Response from the domain map endpoint.
/// Used to determine the version for ETag cache invalidation.
struct DomainMapResponse: Codable {
    let version: String
}
