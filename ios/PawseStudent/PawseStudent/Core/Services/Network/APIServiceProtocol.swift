/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file APIServiceProtocol.swift
 * @description Defines the API service protocol and error types for backend communication.
 * @module Core/Services/Network
 */

import Foundation

// MARK: - APIError

/// Errors that can occur during API operations.
///
/// Each case provides a localized description suitable for user display.
enum APIError: Error, LocalizedError {

    /// The URL for the API endpoint could not be constructed.
    case invalidURL

    /// A network-level error occurred (timeout, no connection, etc.).
    case networkError(Error)

    /// The response could not be decoded into the expected type.
    case decodingError(Error)

    /// The server returned an error status code.
    case serverError(statusCode: Int, message: String? = nil)

    /// Authentication failed (401) or credentials are invalid.
    case authenticationError

    /// Device enrollment was reset by teacher/admin - needs to re-enroll.
    case enrollmentReset

    /// The device is already registered (409 Conflict).
    case registrationConflict

    /// The request was malformed (400 Bad Request).
    case badRequest(String?)

    /// An unknown error occurred.
    case unknown(Error? = nil)

    /// The requested user profile was not found.
    case profileNotFound

    var errorDescription: String? {
        switch self {
        case .invalidURL:
            return "Invalid server configuration URL."
        case .networkError(let err):
            return "Network connection failed: \(err.localizedDescription)"
        case .decodingError(let err):
            return "Failed to understand server response: \(err.localizedDescription)"
        case .serverError(let code, let msg):
            return "Server error (\(code)): \(msg ?? "An issue occurred on the server.")"
        case .authenticationError:
            return "Authentication failed. Please check credentials or log in again."
        case .enrollmentReset:
            return "Your device enrollment has been reset. Please complete setup again."
        case .registrationConflict:
            return "Registration conflict (e.g., already registered)."
        case .badRequest(let msg):
            return "Invalid request: \(msg ?? "Check input data.")"
        case .unknown(let err):
            return "An unknown error occurred: \(err?.localizedDescription ?? "No details.")"
        case .profileNotFound:
            return "Profile not found. Please try again."
        }
    }
}

// MARK: - StudentLookupResponse

/// Response from the onboarding verification endpoint.
///
/// Contains student information after successfully verifying an onboarding code.
struct StudentLookupResponse: Codable {
    /// The unique identifier for the student user.
    let userId: String

    /// The student's first name.
    let firstName: String

    /// The student's last name.
    let lastName: String

    /// The student's grade level (e.g., "9", "10", "11", "12").
    let gradeLevel: String

    /// Signed session token required for device registration.
    /// Must be passed to `/api/auth/register` to prove onboarding was verified.
    let onboardingSessionToken: String?

    enum CodingKeys: String, CodingKey {
        case userId, firstName, lastName, gradeLevel
        case onboardingSessionToken = "onboarding_session_token"
    }
}

// MARK: - AnnouncementsResponse

/// Response from the GET /api/announcements endpoint.
struct AnnouncementsResponse: Codable {
    let announcements: [AnnouncementItem]
}

/// A single announcement from a teacher or admin.
struct AnnouncementItem: Codable, Identifiable {
    let id: String
    let senderName: String
    let senderType: String
    let body: String
    let targetType: String
    let targetLabel: String?
    let expiresAt: String?
    let createdAt: String

    enum CodingKeys: String, CodingKey {
        case id = "_id"
        case senderName = "sender_name"
        case senderType = "sender_type"
        case body
        case targetType = "target_type"
        case targetLabel = "target_label"
        case expiresAt = "expires_at"
        case createdAt
    }
}

// MARK: - APIServiceProtocol

/// Protocol defining the interface for backend API communication.
///
/// The API service handles all network communication with the Pawse backend,
/// including authentication, policy fetching, and compliance reporting.
///
/// ## Endpoints
/// - Onboarding: Verify codes and register devices
/// - Policies: Fetch scheduled policies for DeviceActivityMonitor
/// - Compliance: Send heartbeats and report violations
/// - User: Fetch profile and school information
///
/// ## Authentication
/// Most endpoints require a JWT access token stored in the keychain.
/// The service automatically handles token refresh on 401 responses.
protocol APIServiceProtocol {

    // MARK: - Onboarding

    /// Verifies an onboarding code and returns student information.
    ///
    /// - Parameters:
    ///   - schoolId: The school's MongoDB ObjectId.
    ///   - studentId: The student's school-issued ID (optional).
    ///   - onboardingCode: The 6-character hex code from the portal.
    /// - Returns: Student information if the code is valid.
    /// - Throws: `APIError.badRequest` if the code is invalid.
    func verifyOnboarding(schoolId: String, studentId: String, onboardingCode: String) async throws -> StudentLookupResponse

    /// Registers this device for a student and returns authentication tokens.
    ///
    /// - Parameters:
    ///   - userId: The student's user ID from verification.
    ///   - deviceInfo: Device metadata including push token.
    /// - Returns: Authentication response with access and refresh tokens.
    /// - Throws: `APIError.registrationConflict` if the device is already registered.
    func registerDevice(userId: String, deviceInfo: DeviceRegistrationInfo, onboardingSessionToken: String?) async throws -> AuthResponse

    /// Attempts to reconnect a previously enrolled device by IDFV.
    ///
    /// Called on fresh install when no auth tokens exist. The backend checks
    /// if this IDFV has an active enrollment and returns fresh tokens if so.
    /// No Bearer token required — this endpoint issues tokens.
    ///
    /// - Returns: AuthResponse with fresh tokens and student info.
    /// - Throws: `APIError.serverError(statusCode: 404)` if no active enrollment found.
    /// - Throws: `APIError.serverError(statusCode: 429)` if rate-limited.
    func reconnectDevice() async throws -> AuthResponse

    // MARK: - Data Fetching

    /// Fetches the full day's scheduled policies with pre-resolved rules.
    ///
    /// This is the primary endpoint for setting up DeviceActivityMonitor schedules.
    /// The backend returns policies already resolved based on the student's enrollments,
    /// accommodations, and exceptions.
    ///
    /// - Returns: The scheduled policies for the current day.
    /// - Throws: `APIError.authenticationError` if not authenticated.
    func fetchScheduledPolicies() async throws -> ScheduledPolicyResponse

    /// Fetches all available schools for the school selection dropdown.
    ///
    /// - Returns: Array of school information.
    func fetchSchools() async throws -> [SchoolInfo]

    /// Fetches the daily schedule for display in the UI.
    ///
    /// - Parameter date: The date to fetch the schedule for.
    /// - Returns: The daily schedule with period information.
    /// - Throws: `APIError.authenticationError` if not authenticated.
    func fetchSchedule(for date: Date) async throws -> DailySchedule

    /// Fetches the authenticated user's profile.
    ///
    /// - Returns: The user's profile information.
    /// - Throws: `APIError.profileNotFound` if the profile doesn't exist.
    func fetchUserProfile() async throws -> UserProfile

    // MARK: - Compliance

    /// Logs a compliance event to the backend.
    ///
    /// Used for tracking permission changes, app launches, and other events.
    ///
    /// - Parameter eventType: The type of event (e.g., "permissions_disabled_detected").
    /// - Throws: `APIError.authenticationError` if not authenticated.
    func logComplianceEvent(eventType: String) async throws

    /// Sends a compliance heartbeat with device status.
    ///
    /// Heartbeats include Screen Time status, location, WiFi SSID, and battery info.
    /// The backend uses this to verify device compliance and responsiveness.
    ///
    /// - Parameter payload: The heartbeat payload with device status.
    /// - Throws: `APIError.authenticationError` if not authenticated.
    func sendHeartbeat(payload: HeartbeatPayload) async throws

    /// Reports a compliance violation to trigger teacher notification.
    ///
    /// Called when escalation reaches Level 3 (teacher notification threshold).
    ///
    /// - Parameters:
    ///   - violationType: The type of violation (e.g., "screen_time_disabled").
    ///   - reason: Optional detailed reason for the violation.
    /// - Throws: `APIError.authenticationError` if not authenticated.
    func reportViolation(violationType: String, reason: String?) async throws

    /// Notifies the backend that device setup is complete.
    ///
    /// Called when the iOS setup flow finishes (all permissions granted, mappings done).
    /// Sets the device's compliance status to Compliant so the teacher dashboard
    /// shows the student as green immediately.
    ///
    /// - Throws: `APIError.authenticationError` if not authenticated.
    func reportSetupComplete() async throws

    // MARK: - App Attest

    /// Requests a one-time challenge nonce from the backend for App Attest.
    ///
    /// - Returns: The base64-encoded challenge string.
    /// - Throws: `APIError.authenticationError` if not authenticated.
    func attestChallenge() async throws -> String

    /// Submits the attestation object to the backend for verification.
    ///
    /// - Parameters:
    ///   - keyId: The App Attest key identifier.
    ///   - attestation: Base64-encoded CBOR attestation object from Apple.
    /// - Throws: `APIError` if verification fails.
    func submitAttestation(keyId: String, attestation: String) async throws

    // MARK: - Push Tokens

    /// Registers or updates push tokens with the backend.
    ///
    /// Call this when:
    /// - A new APNs token is received after registration
    /// - A new Live Activity push token is generated when starting a Live Activity
    /// - Either token changes (iOS may rotate tokens)
    ///
    /// Live Activity tokens enable remote updates to the lock screen widget,
    /// allowing the backend to push period changes and exception notifications
    /// even when the app isn't running.
    ///
    /// - Parameters:
    ///   - pushToken: The standard APNs push token (optional).
    ///   - liveActivityPushToken: The Live Activity-specific push token (optional).
    /// - Throws: `APIError.authenticationError` if not authenticated.
    /// - Throws: `APIError.badRequest` if neither token is provided.
    func registerPushTokens(pushToken: String?, liveActivityPushToken: String?) async throws

    // MARK: - Domain Map

    /// Fetches the domain-to-category mapping from the backend.
    ///
    /// Supports ETag caching — returns `(nil, response)` with HTTP 304 if the
    /// cached version is still current. The caller is responsible for interpreting
    /// the status code and using the cached data when 304 is received.
    ///
    /// - Parameter cachedVersion: The currently cached version string sent as
    ///   `If-None-Match` header. Pass `nil` to always fetch the full payload.
    /// - Returns: A tuple of `(data, response)`. `data` is `nil` on 304 Not Modified.
    /// - Throws: `APIError.authenticationError` if no access token is available.
    /// - Throws: `APIError.networkError` on network-level failures.
    func fetchDomainMap(cachedVersion: String?) async throws -> (Data?, URLResponse)

    // MARK: - Announcements

    /// Fetches active announcements for the current student.
    ///
    /// Returns non-expired announcements matching the student's school, classes, or grade.
    ///
    /// - Returns: The announcements response containing an array of announcements.
    /// - Throws: `APIError.authenticationError` if not authenticated.
    func fetchAnnouncements() async throws -> AnnouncementsResponse

    // MARK: - Device Transfer

    /// Transfers the student's enrollment to a new device.
    ///
    /// Used when a student gets a new phone (clone or fresh setup with iCloud recovery).
    /// The student is already authenticated via their existing tokens.
    ///
    /// - Parameters:
    ///   - platformDeviceId: The new device's identifierForVendor.
    ///   - platform: The platform ("ios").
    ///   - deviceModel: The device model name.
    ///   - osVersion: The OS version.
    ///   - pushToken: The new device's APNs push token (optional).
    /// - Throws: `APIError.authenticationError` if not authenticated.
    func transferDevice(platformDeviceId: String, platform: String, deviceModel: String, osVersion: String, pushToken: String?) async throws
}
