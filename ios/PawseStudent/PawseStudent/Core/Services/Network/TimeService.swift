/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TimeService.swift
 * @description Provides trusted time synchronization to prevent device clock manipulation.
 * @module Core/Services/Network
 */

import Foundation

// MARK: - TimeService

/// Service providing trusted time from server sources.
///
/// Students may attempt to manipulate their device clock to bypass restrictions.
/// This service syncs with trusted server sources to detect clock tampering
/// and provide accurate timestamps for API requests.
///
/// ## Time Sources
/// 1. **Primary**: Pawse backend `/api/time` endpoint
/// 2. **Fallback**: worldtimeapi.org public API
///
/// ## Usage
/// ```swift
/// // Sync time on app launch
/// await TimeService.shared.syncTime()
///
/// // Get trusted current time
/// let now = TimeService.shared.now
///
/// // Check for clock manipulation
/// if TimeService.shared.isClockManipulated {
///     // Handle tampering...
/// }
/// ```
///
/// ## Configuration
/// - TODO: The backend URL is currently hardcoded for development.
///   This should be made configurable for production.
class TimeService {

    /// Shared singleton instance.
    static let shared = TimeService()

    // MARK: - Properties

    /// Offset between device clock and trusted server time (in seconds).
    /// Positive = device is ahead, Negative = device is behind.
    private var timeOffset: TimeInterval = 0

    /// Whether time has been successfully synced with a trusted source.
    private(set) var isSynced: Bool = false

    /// Timestamp of the last sync attempt (in device time).
    private(set) var lastSyncAttempt: Date?

    /// Timestamp of the last successful sync (in device time).
    private(set) var lastSuccessfulSync: Date?

    // MARK: - Initialization

    private init() {}

    // MARK: - Sync Methods

    /// Syncs time with trusted server sources.
    ///
    /// Tries the backend first, falls back to worldtimeapi.org.
    /// If both fail, the previous offset is retained but marked as potentially stale.
    func syncTime() async {
        lastSyncAttempt = Date()

        // Try backend first (primary trusted source)
        if await syncWithBackend() {
            return
        }

        // Fallback to worldtimeapi.org
        if await syncWithWorldTimeAPI() {
            return
        }

        print("[TimeService] WARNING - Could not sync with any trusted time source")
    }

    /// Syncs with the Pawse backend.
    ///
    /// - Returns: `true` if sync succeeded, `false` otherwise.
    private func syncWithBackend() async -> Bool {
        guard let url = URL(string: AppGroupConstants.serverBaseURL + "/api/time") else {
            print("[TimeService] Backend URL not configured")
            return false
        }

        do {
            var request = URLRequest(url: url)
            request.timeoutInterval = 3.0  // Reduced from 5s for faster loading

            let (data, response) = try await URLSession.shared.data(for: request)

            guard let httpResponse = response as? HTTPURLResponse,
                  httpResponse.statusCode == 200 else {
                print("[TimeService] Backend returned non-200 status")
                return false
            }

            let serverTime = try JSONDecoder().decode(ServerTime.self, from: data)
            let serverDate = Date(timeIntervalSince1970: TimeInterval(serverTime.unixtime))
            let deviceTime = Date()

            self.timeOffset = serverDate.timeIntervalSince(deviceTime)
            self.isSynced = true
            self.lastSuccessfulSync = Date()

            print("[TimeService] Synced with backend. Device offset: \(self.timeOffset.rounded()) seconds")
            return true
        } catch {
            print("[TimeService] Backend sync failed: \(error.localizedDescription)")
            return false
        }
    }

    /// Syncs with worldtimeapi.org as fallback.
    ///
    /// - Returns: `true` if sync succeeded, `false` otherwise.
    private func syncWithWorldTimeAPI() async -> Bool {
        guard let url = URL(string: "https://worldtimeapi.org/api/ip") else {
            return false
        }

        do {
            var request = URLRequest(url: url)
            request.timeoutInterval = 3.0  // Reduced from 5s for faster loading

            let (data, _) = try await URLSession.shared.data(for: request)
            let worldTime = try JSONDecoder().decode(WorldTime.self, from: data)

            let serverTime = Date(timeIntervalSince1970: TimeInterval(worldTime.unixtime))
            let deviceTime = Date()

            self.timeOffset = serverTime.timeIntervalSince(deviceTime)
            self.isSynced = true
            self.lastSuccessfulSync = Date()

            print("[TimeService] Synced with worldtimeapi.org (fallback). Device offset: \(self.timeOffset.rounded()) seconds")
            return true
        } catch {
            print("[TimeService] worldtimeapi.org sync failed: \(error.localizedDescription)")
            return false
        }
    }

    // MARK: - Computed Properties

    /// Returns the current trusted UTC time, adjusted by the server offset.
    var now: Date {
        return Date().addingTimeInterval(timeOffset)
    }

    /// Returns `true` if the device clock appears to be significantly manipulated.
    ///
    /// A large offset (> 5 minutes) suggests tampering.
    var isClockManipulated: Bool {
        return abs(timeOffset) > 300
    }

    /// Returns `true` if time was recently synced (within last 30 minutes).
    var isTimeRecent: Bool {
        guard let lastSync = lastSuccessfulSync else { return false }
        return Date().timeIntervalSince(lastSync) < 1800
    }

    // MARK: - Response Types

    /// Response from the Pawse backend `/api/time` endpoint.
    private struct ServerTime: Codable {
        let unixtime: Int
    }

    /// Response from worldtimeapi.org.
    private struct WorldTime: Codable {
        let unixtime: Int
    }
}
