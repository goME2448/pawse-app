/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file QROnboardingData.swift
 * @description QR code payload model for student onboarding.
 * @module Core/Models
 */

import Foundation

// MARK: - QROnboardingData

/// Data structure for QR code onboarding payload.
///
/// Matches the JSON structure from the backend's PrintableRoster QR code generation.
/// QR codes contain base64-encoded JSON with all information needed to identify
/// a student and begin the onboarding process.
///
/// ## QR Code Flow
/// 1. Admin prints roster with QR codes from the portal
/// 2. Student scans QR code with camera or in-app scanner
/// 3. App decodes base64 → JSON → QROnboardingData
/// 4. App uses data to pre-fill onboarding form and verify student
struct QROnboardingData: Codable {
    /// QR code format version (for future compatibility)
    let version: Int

    /// Type identifier (must be "student_onboard")
    let type: String

    /// Database ID of the school
    let schoolId: String

    /// Display name of the school
    let schoolName: String

    /// Student information from the QR code
    let student: StudentInfo

    // MARK: - StudentInfo

    /// Student information embedded in the QR code.
    struct StudentInfo: Codable {
        /// Student's first name
        let firstName: String

        /// Student's middle name (optional)
        let middleName: String?

        /// Student's last name
        let lastName: String

        /// School-assigned student ID (optional for backward compatibility)
        let studentId: String?

        /// Student's grade level (e.g., "9", "10")
        let gradeLevel: String

        /// One-time onboarding code for verification
        let onboardingCode: String

        enum CodingKeys: String, CodingKey {
            case firstName = "first_name"
            case middleName = "middle_name"
            case lastName = "last_name"
            case studentId = "student_id"
            case gradeLevel = "grade_level"
            case onboardingCode = "onboarding_code"
        }
    }

    enum CodingKeys: String, CodingKey {
        case version
        case type
        case schoolId = "school_id"
        case schoolName = "school_name"
        case student
    }

    // MARK: - Decoding Methods

    /// Decodes QR data from a base64-encoded JSON string.
    /// - Parameter base64String: The base64-encoded payload from the QR code
    /// - Returns: Decoded QROnboardingData, or nil if decoding fails
    static func decode(from base64String: String) -> QROnboardingData? {
        // Remove URL encoding if present
        let cleanedString = base64String.removingPercentEncoding ?? base64String

        guard let data = Data(base64Encoded: cleanedString) else {
            print("QROnboardingData: Failed to decode base64")
            return nil
        }

        do {
            let qrData = try JSONDecoder().decode(QROnboardingData.self, from: data)

            // Validate QR code type
            guard qrData.type == "student_onboard" else {
                print("QROnboardingData: Invalid QR code type: \(qrData.type)")
                return nil
            }

            return qrData
        } catch {
            print("QROnboardingData: Failed to parse JSON: \(error)")
            return nil
        }
    }

    /// Extracts QR data from a universal link URL.
    ///
    /// Expected format: `https://www.pawseapp.com/onboard?data=<base64>`
    ///
    /// - Parameter url: The universal link URL
    /// - Returns: Decoded QROnboardingData, or nil if extraction fails
    static func extractFromURL(_ url: URL) -> QROnboardingData? {
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: true),
              let queryItems = components.queryItems,
              let dataParam = queryItems.first(where: { $0.name == "data" })?.value else {
            print("QROnboardingData: No data parameter found in URL")
            return nil
        }

        return decode(from: dataParam)
    }
}
