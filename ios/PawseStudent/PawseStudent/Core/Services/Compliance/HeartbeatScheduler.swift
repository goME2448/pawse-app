/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file HeartbeatScheduler.swift
 * @description Coordinates heartbeat sending across app states (foreground, background, push).
 * @module Core/Services/Compliance
 */

import Foundation
import Combine
import UIKit
import UserNotifications

// MARK: - HeartbeatScheduler

/// Schedules and coordinates compliance heartbeat sending.
///
/// Event-driven heartbeat coordinator. The backend drives compliance detection via
/// alert pushes. This class handles heartbeats triggered by:
/// - **App foreground / background transitions**
/// - **Push notifications** received in the foreground
/// - **Compliance check anomalies** detected by ComplianceEscalationManager
///
/// ## Rate Limiting
/// Heartbeats are rate-limited to prevent duplicate sends (minimum 2 minutes between).
@MainActor
class HeartbeatScheduler: ObservableObject {

    /// Shared singleton instance.
    static let shared = HeartbeatScheduler()

    // MARK: - Configuration

    /// Minimum time between heartbeats to avoid duplicates (2 minutes).
    private let minimumHeartbeatInterval: TimeInterval = 2 * 60

    // MARK: - Published State

    /// Timestamp of the last heartbeat attempt.
    @Published private(set) var lastHeartbeatTime: Date?

    /// Whether the last heartbeat succeeded.
    @Published private(set) var lastHeartbeatSuccess: Bool = true

    /// Whether the scheduler is currently active.
    @Published private(set) var isSchedulerActive: Bool = false

    // MARK: - Private State

    private var cancellables = Set<AnyCancellable>()

    // MARK: - Initialization

    private init() {
        setupAppStateObservers()
    }

    // MARK: - App State Observers

    private func setupAppStateObservers() {
        // App became active
        NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)
            .sink { [weak self] _ in
                Task { @MainActor in
                    self?.handleAppBecameActive()
                }
            }
            .store(in: &cancellables)

        // App will resign active
        NotificationCenter.default.publisher(for: UIApplication.willResignActiveNotification)
            .sink { [weak self] _ in
                Task { @MainActor in
                    self?.handleAppWillResignActive()
                }
            }
            .store(in: &cancellables)

        // Significant time change (user changed system time)
        NotificationCenter.default.publisher(for: UIApplication.significantTimeChangeNotification)
            .sink { [weak self] _ in
                Task { @MainActor in
                    await self?.sendHeartbeatIfNeeded(reason: "significant_time_change")
                }
            }
            .store(in: &cancellables)
    }

    // MARK: - Public Interface

    /// Starts the heartbeat scheduler.
    ///
    /// Call this on app launch after authentication is complete.
    /// The scheduler is event-driven; no timer is started here.
    func start() {
        isSchedulerActive = true
        cancelDeadManSwitchNotifications()
        Task {
            await sendHeartbeatIfNeeded(reason: "scheduler_started")
        }
    }

    /// Stops the heartbeat scheduler.
    func stop() {
        isSchedulerActive = false
    }

    /// Forces an immediate heartbeat (bypasses rate limiting).
    ///
    /// - Parameter reason: The reason for the heartbeat (for logging).
    func sendHeartbeatNow(reason: String = "manual") async {
        guard isSchedulerActive else { return }

        do {
            try await ComplianceService.shared.gatherPayloadAndSend()
            lastHeartbeatTime = Date()
            lastHeartbeatSuccess = true
            cancelDeadManSwitchNotifications()
            print("[HeartbeatScheduler] Heartbeat sent (reason: \(reason))")
        } catch {
            lastHeartbeatSuccess = false
            print("[HeartbeatScheduler] Heartbeat failed (reason: \(reason)): \(error)")
        }
    }

    /// Sends a heartbeat if enough time has passed since the last one.
    ///
    /// - Parameter reason: The reason for the heartbeat (for logging).
    func sendHeartbeatIfNeeded(reason: String) async {
        guard isSchedulerActive else { return }

        // Rate limit: 2-minute minimum between sends
        if let lastTime = lastHeartbeatTime,
           Date().timeIntervalSince(lastTime) < minimumHeartbeatInterval {
            return
        }

        do {
            try await ComplianceService.shared.gatherPayloadAndSend()
            lastHeartbeatTime = Date()
            lastHeartbeatSuccess = true
            cancelDeadManSwitchNotifications()
            print("[HeartbeatScheduler] Heartbeat sent (reason: \(reason))")
        } catch {
            lastHeartbeatSuccess = false
            print("[HeartbeatScheduler] Heartbeat failed (reason: \(reason)): \(error)")
        }
    }

    // MARK: - Private Methods

    private func handleAppBecameActive() {
        print("[HeartbeatScheduler] App became active")

        // Immediately cancel dead-man's switch — the app is provably alive.
        // Don't wait for the heartbeat API round-trip to complete.
        cancelDeadManSwitchNotifications()

        Task {
            await sendHeartbeatIfNeeded(reason: "app_foreground")
        }
    }

    private func handleAppWillResignActive() {
        print("[HeartbeatScheduler] App will resign active")
    }

    // MARK: - Dead-Man's-Switch Cancellation

    /// Cancels all pending dead-man's-switch notifications.
    ///
    /// Called after each successful heartbeat to prove the app is alive.
    /// The dead-man's switch detects "is the app running", not "is Screen Time approved" —
    /// Screen Time revocation is handled separately by ComplianceEscalationManager.
    /// Removing the auth guard prevents false-positive notifications when Screen Time
    /// is in a transient state during PolicyEngine schedule re-registration.
    func cancelDeadManSwitchNotifications() {
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { requests in
            let deadManIds = requests
                .filter { $0.identifier.hasPrefix(AppGroupConstants.deadManSwitchPrefix) }
                .map { $0.identifier }

            if !deadManIds.isEmpty {
                center.removePendingNotificationRequests(withIdentifiers: deadManIds)
                print("[HeartbeatScheduler] Cancelled \(deadManIds.count) dead-man's-switch notification(s)")
            }
        }
    }

}
