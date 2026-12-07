/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ShieldActionExtension.swift
 * @description Minimal shield button handler. Writes verification outcome to
 *              UserDefaults, posts a Darwin notification, and immediately calls
 *              completionHandler(.none). No notification scheduling, no token
 *              encoding, no image loading — absolute minimum work to prevent
 *              the device hangs caused by heavy extension work on button press.
 * @module PawseShieldAction
 */

import Foundation
import ManagedSettings
import os.log

/// Logger for shield action events.
private let logger = Logger(subsystem: "com.PawseApp.PawseStudent.PawseShieldAction", category: "VerificationAction")

// MARK: - ShieldActionExtension

/// Minimal shield action handler — writes outcome and exits immediately.
///
/// ## What this does (3 operations):
/// 1. Write outcome string to UserDefaults ("confirmed_match" or "mismatch_retry")
/// 2. Post Darwin notification (instant cross-process signal to main app)
/// 3. Call completionHandler(.none) — shield stays visible, no daemon reconciliation
///
/// ## What this does NOT do (removed to prevent hangs):
/// - No notification scheduling (was keeping extension alive during async UNNotificationCenter call)
/// - No token encoding (main app uses pickedTokenData from the picker instead)
/// - No image loading (ShieldConfigurationExtension handles UI)
class ShieldActionExtension: ShieldActionDelegate {

    // MARK: - Application Actions

    override func handle(action: ShieldAction,
                         for application: ApplicationToken,
                         completionHandler: @escaping (ShieldActionResponse) -> Void) {
        handleAction(action: action, completionHandler: completionHandler)
    }

    // MARK: - Category Actions

    override func handle(action: ShieldAction,
                         for category: ActivityCategoryToken,
                         completionHandler: @escaping (ShieldActionResponse) -> Void) {
        handleAction(action: action, completionHandler: completionHandler)
    }

    // MARK: - Web Domain Actions

    override func handle(action: ShieldAction,
                         for webDomain: WebDomainToken,
                         completionHandler: @escaping (ShieldActionResponse) -> Void) {
        completionHandler(.close)
    }

    // MARK: - Generic Handler

    /// Writes outcome to UserDefaults, posts Darwin signal, dismisses shield via `.close`.
    /// No async work — everything is synchronous and immediate.
    private func handleAction(action: ShieldAction,
                              completionHandler: @escaping (ShieldActionResponse) -> Void) {

        guard let userDefaults = UserDefaults.appGroup,
              let targetInternalKey = userDefaults.string(forKey: AppGroupConstants.verificationTargetInternalKey) else {
            // No verification in progress — normal school hours blocking. Close the app.
            logger.log("handleAction: No verification target — policy enforcement shield. Closing.")
            completionHandler(.close)
            return
        }
        logger.log("handleAction: Verification in progress for '\(targetInternalKey)', action: \(String(describing: action))")

        switch action {
        case .primaryButtonPressed:
            userDefaults.set("confirmed_match", forKey: AppGroupConstants.verificationOutcomeKey)
            userDefaults.set(targetInternalKey, forKey: AppGroupConstants.verificationOutcomeForInternalKeyKey)
            userDefaults.synchronize()
            postDarwinSignal()
            logger.log("Primary: confirmed_match for '\(targetInternalKey)' → .close")

        case .secondaryButtonPressed:
            userDefaults.set("mismatch_retry", forKey: AppGroupConstants.verificationOutcomeKey)
            userDefaults.set(targetInternalKey, forKey: AppGroupConstants.verificationOutcomeForInternalKeyKey)
            userDefaults.synchronize()
            postDarwinSignal()
            logger.log("Secondary: mismatch_retry for '\(targetInternalKey)' → .close")

        @unknown default:
            completionHandler(.close)
            return
        }

        completionHandler(.close)
    }

    // MARK: - Darwin Notification

    /// Posts a Darwin notification — instant cross-process kernel signal.
    private func postDarwinSignal() {
        CFNotificationCenterPostNotification(
            CFNotificationCenterGetDarwinNotifyCenter(),
            CFNotificationName("com.pawse.shield.outcomeReady" as CFString),
            nil, nil, true
        )
    }
}
