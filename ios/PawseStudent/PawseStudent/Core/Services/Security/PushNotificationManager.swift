/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PushNotificationManager.swift
 * @description Manages the device push notification token for APNs.
 * @module Core/Services/Security
 */

import Foundation
import Combine

// MARK: - PushNotificationManager

/// Singleton that holds the device's APNs push notification token.
///
/// The push token is needed for:
/// - Device registration with the backend
/// - Receiving silent push notifications for policy sync
/// - Receiving heartbeat pings from the compliance system
///
/// ## Token Flow
/// 1. AppDelegate receives token from `didRegisterForRemoteNotificationsWithDeviceToken`
/// 2. Token is converted to hex string and stored here
/// 3. Token is sent to backend during device registration
/// 4. Backend uses token for APNs communication
///
/// ## Usage
/// ```swift
/// // In AppDelegate
/// func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
///     let tokenString = deviceToken.map { String(format: "%02.2hhx", $0) }.joined()
///     PushNotificationManager.shared.updatePushToken(tokenString)
/// }
///
/// // During registration
/// let token = PushNotificationManager.shared.pushToken
/// ```
class PushNotificationManager {

    /// Shared singleton instance.
    static let shared = PushNotificationManager()

    // MARK: - Properties

    /// The current APNs device token as a hex string.
    ///
    /// Published for reactive UI updates if needed.
    /// Will be `nil` until the app successfully registers for push notifications.
    @Published var pushToken: String?

    // MARK: - Initialization

    private init() {}

    // MARK: - Public Methods

    /// Updates the stored push token.
    ///
    /// Call this from `AppDelegate.didRegisterForRemoteNotificationsWithDeviceToken`.
    ///
    /// - Parameter token: The APNs device token as a hex string.
    func updatePushToken(_ token: String) {
        self.pushToken = token
    }
}
