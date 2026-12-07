/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file APIService.swift
 * @description Implementation of the API service for backend communication.
 * @module Core/Services/Network
 */

import Foundation
import UIKit

// MARK: - RefreshTokenResponse

/// Response from the token refresh endpoint.
struct RefreshTokenResponse: Decodable {
    /// The new access token.
    let accessToken: String

    /// The refresh token to present from now on.
    ///
    /// The backend rotates on every use, so this is a NEW value and the presented
    /// one is already dead: failing to store it costs the student a QR re-enrollment.
    ///
    /// Optional so a build talking to a server that predates the rotation work
    /// still decodes — see `performTokenRefresh`, which keeps the stored token
    /// when the field is absent.
    let refreshToken: String?
}

// MARK: - TokenRefresher

/// Actor that coordinates token refresh to prevent concurrent refresh attempts.
///
/// When multiple requests receive 401 simultaneously, only one refresh is performed
/// and others wait for it to complete.
actor TokenRefresher {
    private var refreshTask: Task<String, Error>?
    private let apiService: APIService

    init(apiService: APIService) {
        self.apiService = apiService
    }

    /// Refreshes the access token if not already refreshing.
    ///
    /// If a refresh is already in progress, callers await the same Task
    /// to avoid unbounded recursion and redundant refresh calls.
    ///
    /// - Returns: The new access token.
    /// - Throws: `APIError.authenticationError` if refresh fails.
    func refreshAccessTokenIfNeeded() async throws -> String {
        if let existingTask = refreshTask {
            return try await existingTask.value
        }

        let task = Task<String, Error> {
            try await self.apiService.performTokenRefresh()
        }
        refreshTask = task

        do {
            let token = try await task.value
            refreshTask = nil
            return token
        } catch {
            refreshTask = nil
            throw error
        }
    }
}

// MARK: - APIService

/// Implementation of `APIServiceProtocol` for backend communication.
///
/// Handles all HTTP communication with the Pawse backend, including:
/// - Onboarding verification and device registration
/// - Policy and schedule fetching
/// - Compliance heartbeats and violation reporting
/// - Automatic token refresh on 401 responses
///
/// ## Configuration
/// - TODO: The base URL is currently hardcoded for development.
///   This must be made configurable via environment or config file for production.
///
/// ## Thread Safety
/// Uses `TokenRefresher` actor to safely coordinate concurrent token refresh.
///
/// ## Request Signing
/// All requests include `X-Client-Timestamp` header with trusted time
/// from `TimeService` to prevent clock manipulation attacks.
class APIService: APIServiceProtocol {

    // MARK: - Shared Instance

    /// Shared singleton for use by singletons (ComplianceService, etc.) that
    /// need an APIService but aren't wired through AppServices.
    /// Avoids duplicate TokenRefresher actors that could race on token refresh.
    static let shared = APIService()

    // MARK: - Properties

    /// Base URL for all API requests, configured in AppGroupConstants.serverBaseURL
    private let baseURL = URL(string: AppGroupConstants.serverBaseURL)!

    private let session: URLSession
    private let encoder: JSONEncoder
    private let decoder: JSONDecoder
    private let tokenStorage: TokenStorageServiceProtocol
    private lazy var tokenRefresher = TokenRefresher(apiService: self)

    // MARK: - Initialization

    /// Creates a new API service instance.
    ///
    /// - Parameters:
    ///   - session: The URL session to use for requests. Defaults to `.shared`.
    ///   - tokenStorage: The token storage service. Defaults to Keychain storage.
    init(session: URLSession = .shared, tokenStorage: TokenStorageServiceProtocol = KeychainTokenStorageService()) {
        self.session = session
        self.tokenStorage = tokenStorage

        self.encoder = JSONEncoder()

        self.decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601withFractionalSeconds
    }

    // MARK: - Onboarding

    func verifyOnboarding(schoolId: String, studentId: String, onboardingCode: String) async throws -> StudentLookupResponse {
        let endpoint = baseURL.appendingPathComponent("/api/auth/verify-onboarding")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")

        var body: [String: String] = [
            "school_id": schoolId,
            "onboarding_code": onboardingCode
        ]

        // Only include student_id_school if provided
        if !studentId.isEmpty {
            body["student_id_school"] = studentId
        }

        request.httpBody = try encoder.encode(body)

        return try await performRequest(request: request)
    }

    func registerDevice(userId: String, deviceInfo: DeviceRegistrationInfo, onboardingSessionToken: String? = nil) async throws -> AuthResponse {
        let endpoint = baseURL.appendingPathComponent("/api/auth/register")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")

        var body: [String: Any] = [
            "userId": userId,
            "platform_device_id": deviceInfo.platformDeviceId,
            "platform": deviceInfo.platform,
            "device_model": deviceInfo.deviceModel,
            "os_version": deviceInfo.osVersion,
            "has_cellular_plan": deviceInfo.hasCellularPlan
        ]
        if let pushToken = deviceInfo.pushToken {
            body["push_token"] = pushToken
        }
        if let token = onboardingSessionToken {
            body["onboarding_session_token"] = token
        }
        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        return try await performRequest(request: request)
    }

    /// Attempts to reconnect a previously enrolled device by IDFV.
    ///
    /// Called on fresh install when no auth tokens exist. The backend checks
    /// if this IDFV has an active enrollment and returns fresh tokens if so.
    /// No Bearer token required — this endpoint issues tokens.
    ///
    /// - Returns: AuthResponse with fresh tokens and student info.
    /// - Throws: `APIError.serverError(statusCode: 404)` if no active enrollment found.
    /// - Throws: `APIError.serverError(statusCode: 429)` if rate-limited.
    /// - Throws: `APIError.networkError` on network failures.
    func reconnectDevice() async throws -> AuthResponse {
        let idfv = UIDevice.current.identifierForVendor?.uuidString ?? ""

        let body: [String: Any] = [
            "platform_device_id": idfv,
            "platform": "ios",
            "device_model": UIDevice.current.model,
            "os_version": UIDevice.current.systemVersion,
            "push_token": PushNotificationManager.shared.pushToken ?? ""
        ]

        let endpoint = baseURL.appendingPathComponent("/api/auth/reconnect-device")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        return try await performRequest(request: request)
    }

    // MARK: - School Fetching

    func fetchSchools() async throws -> [SchoolInfo] {
        let endpoint = baseURL.appendingPathComponent("/api/schools")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        return try await performRequest(request: request)
    }

    // MARK: - Policy Fetching

    func fetchScheduledPolicies() async throws -> ScheduledPolicyResponse {
        guard let token = tokenStorage.getAccessToken() else {
            print("[APIService] fetchScheduledPolicies: No access token found")
            throw APIError.authenticationError
        }

        let endpoint = baseURL.appendingPathComponent("/api/policy/scheduled")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        print("[APIService] Fetching scheduled policies from \(endpoint.absoluteString)")
        return try await performRequest(request: request)
    }

    // MARK: - Schedule Fetching

    func fetchSchedule(for date: Date) async throws -> DailySchedule {
        print("[APIService] Fetching schedule for \(date)")

        guard let token = tokenStorage.getAccessToken() else {
            throw APIError.authenticationError
        }

        let endpoint = baseURL.appendingPathComponent("/api/schedule/daily")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        return try await performRequest(request: request)
    }

    // MARK: - User Profile

    func fetchUserProfile() async throws -> UserProfile {
        guard let token = tokenStorage.getAccessToken() else {
            print("[APIService] fetchUserProfile: No access token found")
            throw APIError.authenticationError
        }

        let endpoint = baseURL.appendingPathComponent("/api/users/me")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        print("[APIService] Fetching user profile from \(endpoint.absoluteString)")
        return try await performRequest(request: request)
    }

    // MARK: - Announcements

    func fetchAnnouncements() async throws -> AnnouncementsResponse {
        guard let token = tokenStorage.getAccessToken() else {
            throw APIError.authenticationError
        }

        let endpoint = baseURL.appendingPathComponent("/api/announcements")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "GET"
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        return try await performRequest(request: request)
    }

    // MARK: - Device Transfer

    func transferDevice(platformDeviceId: String, platform: String, deviceModel: String, osVersion: String, pushToken: String?) async throws {
        try await performDeviceTransfer(platformDeviceId: platformDeviceId, platform: platform, deviceModel: deviceModel, osVersion: osVersion, pushToken: pushToken, isRetry: false)
    }

    /// Internal implementation with 401-retry support.
    private func performDeviceTransfer(platformDeviceId: String, platform: String, deviceModel: String, osVersion: String, pushToken: String?, isRetry: Bool) async throws {
        guard let token = tokenStorage.getAccessToken() else {
            throw APIError.authenticationError
        }

        let endpoint = baseURL.appendingPathComponent("/api/auth/device-transfer")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        var body: [String: String] = [
            "platform_device_id": platformDeviceId,
            "platform": platform,
            "device_model": deviceModel,
            "os_version": osVersion
        ]
        if let pushToken = pushToken {
            body["push_token"] = pushToken
        }

        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        let (_, response) = try await session.data(for: request)
        guard let httpResponse = response as? HTTPURLResponse else {
            throw APIError.serverError(statusCode: 0, message: "No HTTP response.")
        }

        if httpResponse.statusCode == 401 && !isRetry {
            // Token expired — refresh and retry once
            _ = try await tokenRefresher.refreshAccessTokenIfNeeded()
            return try await performDeviceTransfer(platformDeviceId: platformDeviceId, platform: platform, deviceModel: deviceModel, osVersion: osVersion, pushToken: pushToken, isRetry: true)
        }

        guard (200...299).contains(httpResponse.statusCode) else {
            throw APIError.serverError(statusCode: httpResponse.statusCode, message: "Device transfer failed.")
        }

        print("[APIService] Device transfer successful")
    }

    // MARK: - Compliance

    func logComplianceEvent(eventType: String) async throws {
        let endpoint = baseURL.appendingPathComponent("/api/compliance/log")

        let deviceInfo: [String: String] = [
            "os_version": UIDevice.current.systemVersion,
            "model": UIDevice.current.model
        ]
        let body: [String: Any] = [
            "event_type": eventType,
            "device_info": deviceInfo
        ]
        let bodyData = try JSONSerialization.data(withJSONObject: body)

        let (_, httpResponse) = try await sendAuthorized { accessToken in
            Self.jsonPost(endpoint, accessToken: accessToken, body: bodyData)
        }

        guard (200...299).contains(httpResponse.statusCode) else {
            print("[APIService] Failed to log compliance event. Status: \(httpResponse.statusCode)")
            throw APIError.serverError(statusCode: httpResponse.statusCode)
        }

        print("[APIService] Successfully logged compliance event: \(eventType)")
    }

    /// Sends a compliance heartbeat, signed with an App Attest assertion when the
    /// device is attested.
    ///
    /// Goes through `sendAuthorized`, so an expired access token is refreshed and
    /// the heartbeat resent once. Each send carries its own freshly minted
    /// assertion: the backend's replay counter must see a new one.
    func sendHeartbeat(payload: HeartbeatPayload) async throws {
        let endpoint = baseURL.appendingPathComponent("/api/compliance/heartbeat")
        let bodyData = try encoder.encode(payload)

        let (_, httpResponse) = try await sendAuthorized { accessToken in
            var request = Self.jsonPost(endpoint, accessToken: accessToken, body: bodyData)
            for (header, value) in await self.appAttestHeaders(for: bodyData) {
                request.setValue(value, forHTTPHeaderField: header)
            }
            return request
        }

        guard (200...299).contains(httpResponse.statusCode) else {
            throw APIError.serverError(statusCode: httpResponse.statusCode, message: "Failed to send heartbeat.")
        }
    }

    /// App Attest assertion headers for a request body, or none if the device is
    /// not attested or the assertion could not be generated (the backend degrades
    /// gracefully when they are absent).
    private func appAttestHeaders(for bodyData: Data) async -> [String: String] {
        let attestService = AppAttestService.shared
        guard attestService.isAttested, let keyId = attestService.keyId else { return [:] }
        do {
            guard let assertion = try await attestService.generateAssertion(for: bodyData) else { return [:] }
            return ["X-App-Attest-Assertion": assertion, "X-App-Attest-KeyId": keyId]
        } catch {
            print("[APIService] Failed to generate App Attest assertion: \(error.localizedDescription)")
            return [:]
        }
    }

    func reportViolation(violationType: String, reason: String? = nil) async throws {
        let endpoint = baseURL.appendingPathComponent("/api/compliance/report-violation")

        var body: [String: String] = ["violationType": violationType]
        if let reason = reason {
            body["reason"] = reason
        }
        let bodyData = try JSONSerialization.data(withJSONObject: body)

        let (_, httpResponse) = try await sendAuthorized { accessToken in
            Self.jsonPost(endpoint, accessToken: accessToken, body: bodyData)
        }

        guard (200...299).contains(httpResponse.statusCode) else {
            throw APIError.serverError(statusCode: httpResponse.statusCode, message: "Failed to report violation.")
        }

        print("[APIService] Successfully reported violation: \(violationType)")
    }

    /// Notifies the backend that device setup is complete.
    ///
    /// Called when the iOS setup flow finishes (all permissions granted, mappings done).
    /// Sets the device's compliance status to Compliant so the teacher dashboard
    /// shows the student as green immediately.
    ///
    /// - Throws: `APIError.authenticationError` if not authenticated
    /// - Throws: `APIError.serverError` if the request fails
    func reportSetupComplete() async throws {
        let endpoint = baseURL.appendingPathComponent("/api/compliance/setup-complete")

        // Empty body - the endpoint just needs authentication
        let bodyData = try JSONSerialization.data(withJSONObject: [:])

        let (_, httpResponse) = try await sendAuthorized { accessToken in
            Self.jsonPost(endpoint, accessToken: accessToken, body: bodyData)
        }

        guard (200...299).contains(httpResponse.statusCode) else {
            throw APIError.serverError(statusCode: httpResponse.statusCode, message: "Failed to report setup complete.")
        }

        print("[APIService] Successfully reported setup completion - device now Compliant")
    }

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
    func fetchDomainMap(cachedVersion: String?) async throws -> (Data?, URLResponse) {
        guard tokenStorage.getAccessToken() != nil else {
            print("[APIService] fetchDomainMap: No access token found")
            throw APIError.authenticationError
        }

        let endpoint = baseURL.appendingPathComponent("/api/policy/domain-map")
        print("[APIService] Fetching domain map from \(endpoint.absoluteString)")

        do {
            let (data, httpResponse) = try await sendAuthorized { accessToken in
                var request = URLRequest(url: endpoint)
                request.httpMethod = "GET"
                request.setValue("application/json", forHTTPHeaderField: "Accept")
                request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")

                if let version = cachedVersion {
                    // ETag values must be quoted per HTTP spec; server compares with surrounding quotes
                    request.setValue("\"\(version)\"", forHTTPHeaderField: "If-None-Match")
                }

                let trustedTimestamp = String(Int(TimeService.shared.now.timeIntervalSince1970))
                request.setValue(trustedTimestamp, forHTTPHeaderField: "X-Client-Timestamp")
                return request
            }
            let response: URLResponse = httpResponse

            print("[APIService] Domain map response status: \(httpResponse.statusCode)")

            // 304 Not Modified — cached version is still current
            if httpResponse.statusCode == 304 {
                return (nil, response)
            }

            guard (200...299).contains(httpResponse.statusCode) else {
                throw APIError.serverError(statusCode: httpResponse.statusCode, message: "Failed to fetch domain map.")
            }

            return (data, response)

        } catch let error as APIError {
            throw error
        } catch let error as URLError {
            print("[APIService] fetchDomainMap URL error: \(error.localizedDescription)")
            throw APIError.networkError(error)
        } catch {
            print("[APIService] fetchDomainMap unknown error: \(error)")
            throw APIError.unknown(error)
        }
    }

    // MARK: - App Attest

    /// Requests a challenge nonce from the backend for App Attest key attestation.
    ///
    /// - Returns: The base64-encoded challenge string.
    /// - Throws: `APIError.authenticationError` if not authenticated.
    func attestChallenge() async throws -> String {
        guard let token = tokenStorage.getAccessToken() else {
            throw APIError.authenticationError
        }

        let endpoint = baseURL.appendingPathComponent("/api/attest/challenge")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.httpBody = try JSONSerialization.data(withJSONObject: [:])

        let response: AttestChallengeResponse = try await performRequest(request: request)
        return response.data.challenge
    }

    /// Submits the attestation object to the backend for verification.
    ///
    /// - Parameters:
    ///   - keyId: The App Attest key identifier.
    ///   - attestation: Base64-encoded CBOR attestation object from Apple.
    /// - Throws: `APIError` if verification fails.
    func submitAttestation(keyId: String, attestation: String) async throws {
        guard let token = tokenStorage.getAccessToken() else {
            throw APIError.authenticationError
        }

        let endpoint = baseURL.appendingPathComponent("/api/attest/verify")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        let body: [String: String] = [
            "keyId": keyId,
            "attestation": attestation
        ]
        request.httpBody = try JSONSerialization.data(withJSONObject: body)

        let _: AttestVerifyResponse = try await performRequest(request: request)
        print("[APIService] Attestation verified successfully")
    }

    // MARK: - Push Tokens

    func registerPushTokens(pushToken: String?, liveActivityPushToken: String?) async throws {
        guard tokenStorage.getAccessToken() != nil else {
            throw APIError.authenticationError
        }

        // At least one token must be provided
        guard pushToken != nil || liveActivityPushToken != nil else {
            throw APIError.badRequest("At least one token must be provided")
        }

        let endpoint = baseURL.appendingPathComponent("/api/devices/push-tokens")

        var body: [String: String] = [:]
        if let pushToken = pushToken {
            body["push_token"] = pushToken
        }
        if let liveActivityPushToken = liveActivityPushToken {
            body["live_activity_push_token"] = liveActivityPushToken
        }
        let bodyData = try JSONSerialization.data(withJSONObject: body)

        let (_, httpResponse) = try await sendAuthorized { accessToken in
            Self.jsonPost(endpoint, accessToken: accessToken, body: bodyData)
        }

        guard (200...299).contains(httpResponse.statusCode) else {
            print("[APIService] Failed to register push tokens. Status: \(httpResponse.statusCode)")
            throw APIError.serverError(statusCode: httpResponse.statusCode, message: "Failed to register push tokens.")
        }

        print("[APIService] Successfully registered push tokens:",
              pushToken != nil ? "APNs" : "",
              liveActivityPushToken != nil ? "LiveActivity" : "")
    }

    // MARK: - Token Refresh

    /// Performs a token refresh using the stored refresh token.
    ///
    /// If refresh fails, clears all auth state and triggers logout.
    ///
    /// - Returns: The new access token.
    /// - Throws: `APIError.authenticationError` if refresh fails.
    func performTokenRefresh() async throws -> String {
        guard let refreshToken = tokenStorage.getRefreshToken() else {
            print("[APIService] No refresh token found. Clearing tokens and triggering logout.")
            await clearTokensAndTriggerLogout()
            throw APIError.authenticationError
        }

        let endpoint = baseURL.appendingPathComponent("/api/auth/refresh-student-token")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")

        let body = ["refreshToken": refreshToken]
        request.httpBody = try JSONEncoder().encode(body)

        // Retry on transient server errors (5xx, network) before giving up.
        // Only auth failures (4xx) should trigger logout.
        let maxRetries = 3
        var lastStatusCode = 0

        for attempt in 1...maxRetries {
            do {
                let (data, response) = try await session.data(for: request)
                let httpResponse = response as? HTTPURLResponse
                lastStatusCode = httpResponse?.statusCode ?? 0

                if lastStatusCode == 200 {
                    let refreshResponse = try decoder.decode(RefreshTokenResponse.self, from: data)
                    // Refresh token first: a lost access token costs one more refresh,
                    // a lost refresh token costs the student a QR re-enrollment.
                    if let rotatedRefreshToken = refreshResponse.refreshToken {
                        tokenStorage.saveRefreshToken(token: rotatedRefreshToken)
                    }
                    tokenStorage.saveAccessToken(token: refreshResponse.accessToken)
                    print("[APIService] Token successfully refreshed")
                    return refreshResponse.accessToken
                }

                // 4xx = auth failure, don't retry
                if lastStatusCode >= 400 && lastStatusCode < 500 {
                    print("[APIService] Token refresh rejected (status: \(lastStatusCode)). Clearing tokens.")
                    await clearTokensAndTriggerLogout()
                    throw APIError.authenticationError
                }

                // 5xx = server error, retry
                print("[APIService] Token refresh server error (status: \(lastStatusCode)), attempt \(attempt)/\(maxRetries)")
            } catch let error as APIError {
                throw error // Re-throw auth errors immediately
            } catch {
                // Network error, retry
                print("[APIService] Token refresh network error, attempt \(attempt)/\(maxRetries): \(error.localizedDescription)")
            }

            if attempt < maxRetries {
                try await Task.sleep(nanoseconds: UInt64(attempt) * 2_000_000_000) // 2s, 4s backoff
            }
        }

        // Exhausted retries on transient errors — don't logout, throw a transient error
        // so the caller can handle it without losing the student's session
        print("[APIService] Token refresh failed after \(maxRetries) attempts (last status: \(lastStatusCode)). NOT clearing session — transient failure.")
        throw APIError.serverError(statusCode: lastStatusCode, message: "Token refresh failed after \(maxRetries) attempts")
    }

    /// Clears all authentication state when tokens are permanently invalid.
    ///
    /// Guards against redundant cleanup: if tokens are already gone (e.g., an
    /// earlier ENROLLMENT_RESET already cleared them), this is a no-op.
    private func clearTokensAndTriggerLogout() async {
        guard tokenStorage.getAccessToken() != nil else {
            print("[APIService] Tokens already cleared — skipping redundant logout.")
            return
        }

        tokenStorage.deleteTokens()
        UserDefaults.standard.set(false, forKey: AppGroupConstants.setupCompletedKey)

        await MainActor.run {
            NotificationCenter.default.post(name: .userSessionInvalidated, object: nil)
        }

        print("[APIService] All auth state cleared. Session invalidated.")
    }

    // MARK: - Hand-built Authorized Requests

    /// Sends a hand-built authenticated request, refreshing the access token once
    /// and resending on a 401, the way `performRequest` already does for decoded
    /// calls. The retry rule itself lives in `AuthorizedRequestRetry`, which is
    /// covered by `ios/tools/api-auth-retry-tests/run.sh`.
    ///
    /// - Parameter build: Builds the request for a given access token. Called once
    ///   per attempt, so anything signed per request is minted fresh for a resend.
    /// - Returns: The body and HTTP response of the final attempt.
    /// - Throws: `APIError.authenticationError` if no access token is stored or the
    ///   refresh fails; transport errors propagate unchanged.
    private func sendAuthorized(
        _ build: (String) async throws -> URLRequest
    ) async throws -> (Data, HTTPURLResponse) {
        guard let accessToken = tokenStorage.getAccessToken() else {
            throw APIError.authenticationError
        }
        return try await AuthorizedRequestRetry.send(
            accessToken: accessToken,
            refresh: {
                do {
                    return try await tokenRefresher.refreshAccessTokenIfNeeded()
                } catch {
                    print("[APIService] Token refresh failed")
                    throw APIError.authenticationError
                }
            },
            build: build,
            send: { request in try await session.data(for: request) }
        )
    }

    /// A JSON POST carrying a bearer token.
    private static func jsonPost(_ url: URL, accessToken: String, body: Data) -> URLRequest {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")
        request.httpBody = body
        return request
    }

    // MARK: - Request Helper

    /// Performs an HTTP request with automatic token refresh on 401.
    ///
    /// All requests are signed with trusted time from `TimeService`.
    ///
    /// - Parameters:
    ///   - request: The URL request to perform.
    ///   - isRetry: Whether this is a retry after token refresh.
    /// - Returns: The decoded response.
    /// - Throws: `APIError` for various failure conditions.
    private func performRequest<T: Decodable>(request: URLRequest, isRetry: Bool = false) async throws -> T {
        var mutableRequest = request
        let trustedTimestamp = String(Int(TimeService.shared.now.timeIntervalSince1970))
        mutableRequest.setValue(trustedTimestamp, forHTTPHeaderField: "X-Client-Timestamp")

        print("[APIService] Request: \(mutableRequest.url?.absoluteString ?? "Invalid URL")")

        do {
            let (data, response) = try await session.data(for: mutableRequest)

            guard let httpResponse = response as? HTTPURLResponse else {
                print("[APIService] Invalid response type")
                throw APIError.networkError(URLError(.badServerResponse))
            }

            // Handle 401 with token refresh
            if httpResponse.statusCode == 401 && !isRetry {
                print("[APIService] Received 401. Attempting token refresh...")
                do {
                    let newAccessToken = try await tokenRefresher.refreshAccessTokenIfNeeded()
                    var newRequest = request
                    newRequest.setValue("Bearer \(newAccessToken)", forHTTPHeaderField: "Authorization")
                    print("[APIService] Retrying with new token")
                    return try await performRequest(request: newRequest, isRetry: true)
                } catch {
                    print("[APIService] Token refresh failed")
                    throw APIError.authenticationError
                }
            }

            print("[APIService] Response status: \(httpResponse.statusCode)")

            guard (200...299).contains(httpResponse.statusCode) else {
                let errorPayload = try? decoder.decode(BackendErrorResponse.self, from: data)
                let errorMessage = errorPayload?.message ?? "No specific error message."
                let errorCode = errorPayload?.code
                print("[APIService] Server error (\(httpResponse.statusCode)): \(errorMessage) [code: \(errorCode ?? "none")]")

                switch httpResponse.statusCode {
                case 400: throw APIError.badRequest(errorMessage)
                case 401: throw APIError.authenticationError
                case 403:
                    // Check for enrollment reset (teacher/admin reset the student's onboarding)
                    if errorCode == "ENROLLMENT_RESET" {
                        print("[APIService] Enrollment was reset - clearing session and triggering re-enrollment")
                        await clearTokensAndTriggerLogout()
                        throw APIError.enrollmentReset
                    }
                    throw APIError.authenticationError
                case 404: throw APIError.serverError(statusCode: 404, message: "Resource not found.")
                case 409: throw APIError.registrationConflict
                default: throw APIError.serverError(statusCode: httpResponse.statusCode, message: errorMessage)
                }
            }

            do {
                return try decoder.decode(T.self, from: data)
            } catch let decodingError as DecodingError {
                print("[APIService] Decoding error: \(decodingError)")
                logDecodingError(decodingError)
                throw APIError.decodingError(decodingError)
            } catch {
                print("[APIService] Generic decoding error: \(error)")
                throw APIError.decodingError(error)
            }

        } catch let error as APIError {
            throw error
        } catch let error as URLError {
            print("[APIService] URL error: \(error.code) - \(error.localizedDescription)")
            throw APIError.networkError(error)
        } catch {
            print("[APIService] Unknown error: \(error)")
            throw APIError.unknown(error)
        }
    }

    /// Logs detailed information about a decoding error for debugging.
    private func logDecodingError(_ error: DecodingError) {
        switch error {
        case .keyNotFound(let key, let context):
            print("[APIService] Key '\(key)' not found: \(context.debugDescription)")
            print("[APIService] codingPath: \(context.codingPath)")
        case .valueNotFound(let value, let context):
            print("[APIService] Value '\(value)' not found: \(context.debugDescription)")
            print("[APIService] codingPath: \(context.codingPath)")
        case .typeMismatch(let type, let context):
            print("[APIService] Type '\(type)' mismatch: \(context.debugDescription)")
            print("[APIService] codingPath: \(context.codingPath)")
        case .dataCorrupted(let context):
            print("[APIService] Data corrupted: \(context.debugDescription)")
            print("[APIService] codingPath: \(context.codingPath)")
        @unknown default:
            print("[APIService] Unknown decoding error")
        }
    }

    /// Response structure for backend errors.
    private struct BackendErrorResponse: Decodable {
        let message: String?
        let error: String?
        let details: String?
        let code: String?  // Error code like "ENROLLMENT_RESET"
    }

    // MARK: - App Attest Response Types

    /// Response from `POST /api/attest/challenge`.
    struct AttestChallengeResponse: Decodable {
        let success: Bool
        let data: ChallengeData

        struct ChallengeData: Decodable {
            let challenge: String
        }
    }

    /// Response from `POST /api/attest/verify`.
    struct AttestVerifyResponse: Decodable {
        let success: Bool
        let message: String?
    }
}
