/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file LocationManager.swift
 * @description Handles location permission requests during onboarding setup.
 * @module Core/Services/Compliance
 */

import Foundation
import CoreLocation

// MARK: - LocationManager

/// Permission-only location service wrapper.
///
/// Wraps `CLLocationManager` to request location authorization during onboarding.
/// Location reads are handled by `GeofenceManager`; this class only manages
/// the permission grant flow.
///
/// ## Usage
/// ```swift
/// let status = await LocationManager.shared.requestLocationPermissionAsync()
/// ```
@MainActor
class LocationManager: NSObject, CLLocationManagerDelegate, ObservableObject {

    /// Shared singleton instance.
    static let shared = LocationManager()

    // MARK: - Properties

    private let manager = CLLocationManager()

    /// Continuation for async authorization request.
    private var authorizationContinuation: CheckedContinuation<CLAuthorizationStatus, Never>?

    /// Current authorization status.
    @Published private(set) var authorizationStatus: CLAuthorizationStatus = .notDetermined

    // MARK: - Initialization

    override private init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
        authorizationStatus = manager.authorizationStatus
    }

    // MARK: - Public Methods

    /// Requests "When In Use" location permission and waits for the user's response.
    ///
    /// On iOS 13+, calling `requestAlwaysAuthorization()` from `.notDetermined`
    /// grants **provisional** Always access when the user picks "Allow While Using App",
    /// reporting `.authorizedAlways` even though it's not permanent. To avoid this
    /// false positive, we request "When In Use" first, then direct the user to
    /// Settings to explicitly enable "Always".
    ///
    /// Includes a timeout watchdog: if the system prompt never appears (e.g., daemon
    /// overload after mapping), the continuation resumes with the current status so
    /// the UI never hangs on an infinite spinner.
    ///
    /// - Parameter timeout: Seconds to wait before giving up. Defaults to 8.
    /// - Returns: The authorization status after the user responds (or on timeout).
    func requestLocationPermissionAsync(timeout: TimeInterval = 8) async -> CLAuthorizationStatus {
        let currentStatus = manager.authorizationStatus

        // If already authorized (Always) or denied, return current status
        if currentStatus == .authorizedAlways || currentStatus == .denied || currentStatus == .restricted {
            return currentStatus
        }

        // If "When In Use" already granted, return it — caller will direct to Settings
        if currentStatus == .authorizedWhenInUse {
            return currentStatus
        }

        // First time — request "When In Use" only (not Always)
        // User will be directed to Settings for "Always" after this
        return await withCheckedContinuation { continuation in
            self.authorizationContinuation = continuation
            manager.requestWhenInUseAuthorization()

            // Watchdog: if the system prompt never appears (daemon overload, etc.),
            // resume with current status so the caller can show a retry state.
            // Safe because both this and the delegate run on @MainActor —
            // only one will find authorizationContinuation non-nil.
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: UInt64(timeout * 1_000_000_000))
                if let pending = self.authorizationContinuation {
                    print("[LocationManager] Timeout after \(Int(timeout))s — system prompt may not have appeared.")
                    pending.resume(returning: self.manager.authorizationStatus)
                    self.authorizationContinuation = nil
                }
            }
        }
    }

    // MARK: - CLLocationManagerDelegate

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus
        Task { @MainActor in
            self.authorizationStatus = status

            // Resume continuation when user has made a choice
            if status != .notDetermined, let continuation = self.authorizationContinuation {
                continuation.resume(returning: status)
                self.authorizationContinuation = nil
            }
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        // No-op: LocationManager no longer reads locations.
        // Location updates are handled by GeofenceManager.
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        print("[LocationManager] Location error: \(error.localizedDescription)")
    }
}
