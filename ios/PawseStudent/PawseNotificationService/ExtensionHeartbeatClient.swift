/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ExtensionHeartbeatClient.swift
 * @description Networking for the notification service extension: posting a
 *              compliance heartbeat and refreshing the access token it needs.
 * @module PawseNotificationService
 *
 * @note Foundation only, deliberately. `ios/tools/extension-auth-tests/run.sh`
 *       compiles this exact file for macOS and drives it through a stubbed
 *       URLProtocol, which is the only coverage the extension's code can get —
 *       each Xcode target syncs exactly one folder, so no test target sees it.
 */

import Foundation

// MARK: - App Group Constants

/// Constants for App Group communication between main app and extensions.
///
/// @note Duplicated from the main app because extensions compile separately.
///       Changes to the main app's AppGroupConstants must be mirrored here.
struct AppGroupConstants {
    /// The App Group identifier shared by all Pawse components.
    static let appGroupIdentifier = "group.com.LockInApp.DeviceActivityMonitor"

    /// JWT access token, written by the main app's token storage.
    static let accessTokenKey = "Pawse_AccessToken"

    /// Opaque refresh token, written by the main app's token storage.
    static let refreshTokenKey = "Pawse_RefreshToken"

    /// Backend base URL, written by the main app on launch and on policy sync.
    static let apiBaseUrlKey = "Pawse_ApiBaseUrl"

    /// Timestamp of the last DeviceActivity compliance checkpoint.
    static let lastComplianceCheckAtKey = "Pawse_LastComplianceCheckAt"

    /// Cached Screen Time authorization status.
    static let cachedScreenTimeStatusKey = "Pawse_CachedScreenTimeStatus"

    /// Cached notification permission status.
    static let cachedNotificationStatusKey = "Pawse_CachedNotificationStatus"

    /// Cached location permission status.
    static let cachedLocationStatusKey = "Pawse_CachedLocationStatus"

    /// Current on-campus status from the geofence.
    static let isOnCampusKey = "Pawse_IsOnCampus"
}

// MARK: - Time Budget

/// How long any one network leg inside the extension may take.
///
/// iOS gives a UNNotificationServiceExtension roughly 30 seconds before it calls
/// `serviceExtensionTimeWillExpire` and reclaims the process. The longest path
/// here is heartbeat → refresh → retry, so each leg gets a third of that budget
/// and the whole sequence still lands inside the window.
private let extensionRequestTimeout: TimeInterval = 8

// MARK: - ExtensionTokenRefresher

/// Exchanges the App Group's refresh token for a fresh access token.
///
/// The extension holds no session state of its own: the main app leaves both
/// tokens in the App Group, and whatever this writes back is what the main app
/// and the next extension wake-up will read.
///
/// ## What this deliberately does not do
/// It never clears stored tokens. A rejected refresh inside the extension is not
/// proof that the session is dead — with refresh-token rotation enabled it can
/// simply mean the main app rotated the token moments earlier. Only the main app
/// can put the QR re-enrollment flow on screen, so only the main app ends a
/// session (`APIService.clearTokensAndTriggerLogout`).
struct ExtensionTokenRefresher {

    /// App Group defaults holding the tokens.
    let store: UserDefaults

    /// Session used for the refresh call.
    let session: URLSession

    /// Backend base URL, e.g. `https://api.pawseapp.com`.
    let baseURL: String

    /// Response from `POST /api/auth/refresh-student-token`.
    private struct RefreshResponse: Decodable {
        let accessToken: String
        /// The token to present from now on. A new value on every
        /// refresh: the backend rotates the token it was shown.
        let refreshToken: String?
    }

    /// Presents the stored refresh token and persists what comes back.
    ///
    /// - Returns: The new access token, or `nil` if there was nothing to present
    ///   or the backend refused.
    func refreshAccessToken() async -> String? {
        guard let refreshToken = store.string(forKey: AppGroupConstants.refreshTokenKey),
              let url = URL(string: "\(baseURL)/api/auth/refresh-student-token"),
              let httpBody = try? JSONSerialization.data(withJSONObject: ["refreshToken": refreshToken]) else {
            print("[PawseNotificationService] No refresh token in App Group — cannot refresh")
            return nil
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = httpBody
        request.timeoutInterval = extensionRequestTimeout

        guard let (data, response) = try? await session.data(for: request) else {
            print("[PawseNotificationService] Token refresh failed: network error")
            return nil
        }

        let statusCode = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard statusCode == 200,
              let decoded = try? JSONDecoder().decode(RefreshResponse.self, from: data) else {
            print("[PawseNotificationService] Token refresh rejected (status: \(statusCode))")
            return nil
        }

        // Refresh token first: a lost access token costs one more refresh, a lost
        // refresh token costs the student a QR re-enrollment.
        if let rotatedRefreshToken = decoded.refreshToken {
            store.set(rotatedRefreshToken, forKey: AppGroupConstants.refreshTokenKey)
        }
        store.set(decoded.accessToken, forKey: AppGroupConstants.accessTokenKey)

        print("[PawseNotificationService] Access token refreshed")
        return decoded.accessToken
    }
}

// MARK: - ExtensionHeartbeatClient

/// Posts the compliance heartbeat that proves a force-quit device is alive.
///
/// The access token in the App Group is only as fresh as the last time the main
/// app ran. Once `STUDENT_ACCESS_TOKEN_TTL` is short, a force-quit student's
/// cached token is routinely expired by the time the push arrives — which is
/// precisely the case this heartbeat exists to catch. So a 401 is an expected
/// steady state here, not an error, and it is recovered in-process.
struct ExtensionHeartbeatClient {

    /// App Group defaults holding the tokens.
    let store: UserDefaults

    /// Session used for the heartbeat and any refresh.
    let session: URLSession

    /// Backend base URL, e.g. `https://api.pawseapp.com`.
    let baseURL: String

    /// Posts the compliance payload, refreshing the access token once if needed.
    ///
    /// - Parameter payload: Compliance state read from the App Group.
    /// - Returns: The HTTP status of the delivered heartbeat, or `nil` if nothing
    ///   could be sent (no credentials, bad payload, network failure).
    func sendHeartbeat(payload: [String: Any]) async -> Int? {
        guard let httpBody = try? JSONSerialization.data(withJSONObject: payload),
              let url = URL(string: "\(baseURL)/api/compliance/extension-heartbeat") else {
            print("[PawseNotificationService] Could not build heartbeat request")
            return nil
        }

        let refresher = ExtensionTokenRefresher(store: store, session: session, baseURL: baseURL)

        guard let cachedToken = store.string(forKey: AppGroupConstants.accessTokenKey) else {
            // Nothing cached at all — go straight to refresh rather than spend a
            // leg of the time budget on a request that cannot succeed.
            guard let refreshedToken = await refresher.refreshAccessToken() else { return nil }
            return await post(to: url, body: httpBody, token: refreshedToken)
        }

        let status = await post(to: url, body: httpBody, token: cachedToken)
        guard status == 401 else { return status }

        guard let refreshedToken = await refresher.refreshAccessToken() else {
            // Refresh refused or unreachable. Report the rejection; the backend
            // counts the absent heartbeat as a missed ping and escalates.
            return status
        }
        return await post(to: url, body: httpBody, token: refreshedToken)
    }

    /// Performs one authenticated heartbeat POST.
    ///
    /// - Returns: The HTTP status, or `nil` on a network-level failure.
    private func post(to url: URL, body: Data, token: String) async -> Int? {
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = body
        request.timeoutInterval = extensionRequestTimeout

        guard let (_, response) = try? await session.data(for: request) else {
            print("[PawseNotificationService] Heartbeat failed: network error")
            return nil
        }
        return (response as? HTTPURLResponse)?.statusCode
    }
}
