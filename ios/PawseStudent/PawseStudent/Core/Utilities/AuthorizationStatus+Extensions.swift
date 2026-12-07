/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AuthorizationStatus+Extensions.swift
 * @description Extension providing string representation for FamilyControls AuthorizationStatus.
 * @module Core/Utilities
 */

import FamilyControls

// MARK: - AuthorizationStatus Extension

extension AuthorizationStatus {

    /// Human-readable string representation of the authorization status.
    ///
    /// Used for logging, debugging, and compliance reporting.
    var description: String {
        switch self {
        case .notDetermined: return "notDetermined"
        case .denied: return "denied"
        case .approved: return "approved"
        @unknown default: return "unknown"
        }
    }
}
