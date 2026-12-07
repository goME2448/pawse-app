/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DeviceRegistrationInfo.swift
 * @description Device information payload sent during registration.
 * @module Core/Models
 */

import Foundation

// MARK: - DeviceRegistrationInfo

/// Device information sent to the backend during registration.
///
/// This payload is sent to `/api/auth/register` to enroll a new device
/// for a student. It includes device identifiers and push notification
/// token for enabling remote policy updates.
struct DeviceRegistrationInfo: Codable, Equatable {
    /// Database ID of the student's school
    let schoolId: String

    /// School-assigned student ID (e.g., "12345")
    let studentIdSchool: String

    /// Unique device identifier (UIDevice.identifierForVendor)
    let platformDeviceId: String

    /// Platform identifier (always "ios" for this app)
    let platform: String

    /// Device model (e.g., "iPhone", "iPad")
    let deviceModel: String

    /// iOS version (e.g., "17.0")
    let osVersion: String

    /// APNs push notification token for remote notifications
    let pushToken: String?

    /// Whether the device had an active cellular plan at enrollment
    let hasCellularPlan: Bool

    enum CodingKeys: String, CodingKey {
        case schoolId
        case studentIdSchool
        case platformDeviceId
        case platform
        case deviceModel
        case osVersion
        case pushToken
        case hasCellularPlan = "has_cellular_plan"
    }
}
