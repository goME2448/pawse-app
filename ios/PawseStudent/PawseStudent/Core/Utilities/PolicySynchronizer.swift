/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PolicySynchronizer.swift
 * @description Orchestrates policy synchronization between the backend API and local
 *              policy enforcement via PolicyEngine.
 * @module Core/Utilities
 */

import Foundation

// MARK: - PolicySynchronizer

/// Coordinates policy synchronization from the backend.
///
/// PolicySynchronizer is the entry point for fetching and processing daily
/// scheduled policies. It:
/// 1. Fetches the full day's schedule from `/api/policy/scheduled`
/// 2. Delegates processing to PolicyEngine (storage, scheduling, enforcement)
/// 3. Notifies the UI of updates
///
/// Implemented as an `actor` to prevent race conditions: concurrent callers
/// are serialized by actor isolation, so `inFlightTask` and `lastSyncCompletedAt`
/// cannot be read/written simultaneously from multiple contexts.
///
/// ## Usage
/// Can be called from foreground (ViewModels) or background (AppDelegate):
/// ```swift
/// let response = try await PolicySynchronizer.shared.performSync()
/// ```
///
/// ## Background Sync
/// Called automatically via:
/// - Silent push notifications from backend
/// - App foregrounding
actor PolicySynchronizer {

    /// Shared singleton instance.
    static let shared = PolicySynchronizer()

    /// UserDefaults key for persisting `lastSyncCompletedAt` across app launches.
    private static let lastSyncKey = "pawse_last_sync_completed_at"

    /// Timestamp of last successful sync completion.
    /// Persisted to UserDefaults so the deduplication window survives force-quit and cold start.
    private var lastSyncCompletedAt: Date? {
        didSet {
            if let date = lastSyncCompletedAt {
                UserDefaults.standard.set(date.timeIntervalSince1970, forKey: Self.lastSyncKey)
            } else {
                UserDefaults.standard.removeObject(forKey: Self.lastSyncKey)
            }
        }
    }

    /// Minimum interval between periodic (non-forced) syncs.
    /// Prevents duplicate API calls when multiple triggers fire within a short window
    /// (e.g., foreground + silent push both within 2 minutes).
    private let deduplicationInterval: TimeInterval = 120 // 2 minutes

    /// In-flight sync task. Concurrent callers await this instead of starting a new sync.
    private var inFlightTask: Task<ScheduledPolicyResponse, Error>?

    /// Private initializer — use `PolicySynchronizer.shared`.
    private init() {
        let stored = UserDefaults.standard.double(forKey: Self.lastSyncKey)
        if stored > 0 {
            self.lastSyncCompletedAt = Date(timeIntervalSince1970: stored)
        }
    }

    /// Performs a full policy sync using the scheduled policies endpoint.
    ///
    /// This method:
    /// 1. Fetches pre-resolved policies for each period from the backend
    /// 2. Delegates to PolicyEngine to set up DeviceActivityMonitor schedules
    /// 3. Posts `.policyDidUpdate` notification for UI updates
    /// 4. Returns the response for immediate use by the caller
    ///
    /// Because `PolicySynchronizer` is an actor, concurrent callers are serialized.
    /// If a sync is already in-flight, subsequent callers will piggyback on
    /// the existing task rather than starting a duplicate network request.
    ///
    /// - Parameter force: When `true` (default), always performs the sync.
    ///   When `false`, skips the network call if the last sync was within
    ///   `deduplicationInterval` and returns cached data instead.
    ///   Use `force: false` for periodic/background triggers (silent push,
    ///   BGAppRefresh). Use `force: true` (default) for event-driven triggers
    ///   (teacher exception, emergency override, user action).
    /// - Returns: The full day's scheduled policies
    /// - Throws: `APIError` if the network request fails
    func performSync(force: Bool = true) async throws -> ScheduledPolicyResponse {
        // Deduplication: skip if this is a periodic sync and the last one was recent
        if !force,
           let lastSync = lastSyncCompletedAt,
           Date().timeIntervalSince(lastSync) < deduplicationInterval {
            if let cached = PolicyEngine.loadScheduledPolicies() {
                let elapsed = Int(Date().timeIntervalSince(lastSync))
                print("[PolicySynchronizer] Skipping periodic sync — last sync was \(elapsed)s ago. Using cached data.")
                return cached
            }
            // No cache available, fall through to actual sync
        }

        // In-flight coalescing: if a sync is already running, piggyback on it
        if let existingTask = inFlightTask {
            print("[PolicySynchronizer] Sync already in-flight — awaiting existing result.")
            return try await existingTask.value
        }

        let task = Task<ScheduledPolicyResponse, Error> {
            defer { self.inFlightTask = nil }

            print("[PolicySynchronizer] Starting scheduled policy sync...")

            let apiService = APIService.shared

            // Fetch the full day's scheduled policies with pre-resolved rules
            let scheduledPolicies = try await apiService.fetchScheduledPolicies()

            print("[PolicySynchronizer] Received \(scheduledPolicies.scheduledPolicies.count) scheduled policies for \(scheduledPolicies.date)")

            // Delegate all system-level work to PolicyEngine:
            // - Save response to App Group UserDefaults
            // - Clear existing monitoring schedules
            // - Set up new DeviceActivityMonitor schedules for each restricted period
            // - Apply immediate restrictions if currently in a restricted period
            await PolicyEngine.processScheduledPolicies(scheduledPolicies, force: force)

            // Write API base URL to App Group for extensions
            UserDefaults.appGroup?.set(AppGroupConstants.serverBaseURL, forKey: AppGroupConstants.apiBaseUrlKey)

            // Notify UI immediately
            await MainActor.run {
                NotificationCenter.default.post(
                    name: .policyDidUpdate,
                    object: nil,
                    userInfo: ["scheduledPolicies": scheduledPolicies]
                )
            }

            self.lastSyncCompletedAt = Date()
            print("[PolicySynchronizer] Sync complete. Scheduled policies have been processed.")

            return scheduledPolicies
        }

        inFlightTask = task
        return try await task.value
    }

    // MARK: - Setup Prefetch

    /// Lightweight prefetch during setup — fetches and caches data WITHOUT touching daemons.
    ///
    /// Called right after registration, runs in background while the student does mapping.
    /// By the time setup completes, policies, school hours, and geofence boundary
    /// are already in App Group. This eliminates the post-setup network burst.
    ///
    /// Does NOT: schedule DeviceActivity, apply shields, or start monitoring.
    /// Those require finalized mappings and happen in finishSetup().
    func prefetchForSetup() async {
        print("[PolicySynchronizer] Prefetch starting (background, no daemon work)...")

        do {
            // 1. Fetch policies — caches to App Group (policies + school hours + geofence boundary)
            let policies = try await APIService.shared.fetchScheduledPolicies()
            print("[PolicySynchronizer] Prefetch: \(policies.scheduledPolicies.count) policies cached")

            // Save to App Group WITHOUT processing (no DeviceActivity, no shields)
            let encoder = JSONEncoder()
            encoder.dateEncodingStrategy = .iso8601
            if let data = try? encoder.encode(policies) {
                UserDefaults.appGroup?.set(data, forKey: AppGroupConstants.scheduledPoliciesKey)
            }
            if let schoolHoursData = try? encoder.encode(policies.schoolHours) {
                UserDefaults.appGroup?.set(schoolHoursData, forKey: AppGroupConstants.schoolHoursKey)
            }

            // Write API base URL for extensions
            UserDefaults.appGroup?.set(AppGroupConstants.serverBaseURL, forKey: AppGroupConstants.apiBaseUrlKey)

            // Update geofence boundary cache (GeofenceManager will use it when monitoring starts)
            await MainActor.run {
                GeofenceManager.shared.updateGeoBoundary(policies.geoBoundary)
            }
        } catch {
            print("[PolicySynchronizer] Prefetch policies failed (will retry after setup): \(error)")
        }

        // 2. Sync trusted time
        await TimeService.shared.syncTime()

        print("[PolicySynchronizer] Prefetch complete — data cached for post-setup")
    }

}
