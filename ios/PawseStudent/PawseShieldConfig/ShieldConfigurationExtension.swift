/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ShieldConfigurationExtension.swift
 * @description Pure UI configuration for shield overlays during policy enforcement
 *              and onboarding verification. Shows match (green/checkmark) or
 *              mismatch (red/X) with a single button. ShieldActionExtension writes
 *              the outcome on button press and dismisses the shield via `.close`.
 * @module PawseShieldConfig
 */

import ManagedSettings
import ManagedSettingsUI
import UIKit
import OSLog
import FamilyControls

/// Logger for shield configuration events.
private let logger = Logger(subsystem: "com.PawseApp.PawseStudent.PawseShieldConfig", category: "VerificationShield")

// MARK: - ShieldConfigurationExtension

/// Provides custom shield overlay configurations for blocked apps and categories.
///
/// ## Verification Shields
/// - Match: Green background, checkmark icon, "Confirm" button
/// - Mismatch: Red background, X icon, "Try Again" button
/// - User taps button → ShieldActionExtension writes outcome + `.close` dismisses shield
/// - User returns to Pawse → main app reads outcome → advances or retries
///
/// ## Policy Enforcement Shields
/// - Blue background with Goldie mascot — shown during class restrictions
class ShieldConfigurationExtension: ShieldConfigurationDataSource {

    // MARK: - Icons

    /// Checkmark icon for successful match verification shields.
    private static let checkmarkIcon: UIImage? = {
        let config = UIImage.SymbolConfiguration(pointSize: 64, weight: .bold)
        return UIImage(systemName: "checkmark.circle.fill", withConfiguration: config)?
            .withTintColor(.white, renderingMode: .alwaysOriginal)
    }()

    /// X icon for mismatch verification shields.
    private static let xmarkIcon: UIImage? = {
        let config = UIImage.SymbolConfiguration(pointSize: 64, weight: .bold)
        return UIImage(systemName: "xmark.circle.fill", withConfiguration: config)?
            .withTintColor(.white, renderingMode: .alwaysOriginal)
    }()

    /// Goldie serious expression for policy enforcement shields.
    /// Lazy so it's never loaded during verification, reducing memory pressure.
    private static var goldieLockedIn: UIImage? = {
        UIImage(named: "GoldieSerious")
    }()

    // MARK: - Default Shield (Policy Enforcement)

    /// Returns the default policy enforcement shield.
    private func defaultShieldConfig(application: Application? = nil, category: ActivityCategory? = nil) -> ShieldConfiguration {
        let titleText = application?.localizedDisplayName ?? "This App"
        return ShieldConfiguration(
            backgroundBlurStyle: .systemThickMaterialDark,
            backgroundColor: .systemBlue,
            icon: Self.goldieLockedIn,
            title: ShieldConfiguration.Label(text: "Pawsed", color: .white),
            subtitle: ShieldConfiguration.Label(text: "You'll get \(titleText) back when class ends.\n\nHang in there!", color: .white)
        )
    }

    // MARK: - Category Shield (App With Category)

    /// Provides shield configuration for an app that belongs to a category.
    override func configuration(shielding application: Application, in category: ActivityCategory) -> ShieldConfiguration {
        guard let userDefaults = UserDefaults.appGroup,
              let targetInternalKey = userDefaults.string(forKey: AppGroupConstants.verificationTargetInternalKey) else {
            logger.log("Policy shield for '\(application.localizedDisplayName ?? "unknown")' in category '\(category.localizedDisplayName ?? "unknown")'")
            return defaultShieldConfig(application: application, category: category)
        }

        let actualCategoryName = category.localizedDisplayName ?? ""
        let isMatch = actualCategoryName.lowercased() == targetInternalKey.lowercased()

        logger.log("Category Verification: '\(actualCategoryName)' vs '\(targetInternalKey)'. Match: \(isMatch)")

        if isMatch {
            return ShieldConfiguration(
                backgroundBlurStyle: .systemThickMaterialDark,
                backgroundColor: .systemGreen,
                icon: Self.checkmarkIcon,
                title: ShieldConfiguration.Label(text: "You found it!", color: .white),
                subtitle: ShieldConfiguration.Label(text: "\(actualCategoryName) — nice.\n\nTap Confirm, then head back to Pawse.", color: .white),
                primaryButtonLabel: ShieldConfiguration.Label(text: "Confirm", color: .white),
                primaryButtonBackgroundColor: UIColor(red: 0.15, green: 0.5, blue: 0.25, alpha: 1.0)
            )
        } else {
            return ShieldConfiguration(
                backgroundBlurStyle: .systemThickMaterialDark,
                backgroundColor: .systemRed,
                icon: Self.xmarkIcon,
                title: ShieldConfiguration.Label(text: "Nope, wrong one", color: .white),
                subtitle: ShieldConfiguration.Label(text: "This is \(actualCategoryName), not \(targetInternalKey).\n\nTap Try Again and head back to Pawse.", color: .white),
                secondaryButtonLabel: ShieldConfiguration.Label(text: "Try Again", color: .yellow)
            )
        }
    }

    // MARK: - Application Shield (App Without Category)

    /// Provides shield configuration for an app without a category.
    override func configuration(shielding application: Application) -> ShieldConfiguration {
        guard let userDefaults = UserDefaults.appGroup,
              let targetInternalKey = userDefaults.string(forKey: AppGroupConstants.verificationTargetInternalKey),
              let expectedBundleId = userDefaults.string(forKey: AppGroupConstants.verificationExpectedBundleIdKey) else {
            logger.log("Policy shield for app '\(application.localizedDisplayName ?? "unknown")' (bundle: \(application.bundleIdentifier ?? "unknown"))")
            return defaultShieldConfig(application: application)
        }

        let actualBundleId = application.bundleIdentifier ?? ""
        let isMatch = actualBundleId == expectedBundleId

        logger.log("Application Verification: '\(actualBundleId)' vs '\(expectedBundleId)'. Match: \(isMatch)")

        if isMatch {
            let appName = application.localizedDisplayName ?? "App"
            return ShieldConfiguration(
                backgroundBlurStyle: .systemThickMaterialDark,
                backgroundColor: .systemGreen,
                icon: Self.checkmarkIcon,
                title: ShieldConfiguration.Label(text: "You found it!", color: .white),
                subtitle: ShieldConfiguration.Label(text: "\(appName) — nice.\n\nTap Confirm, then head back to Pawse.", color: .white),
                primaryButtonLabel: ShieldConfiguration.Label(text: "Confirm", color: .white),
                primaryButtonBackgroundColor: UIColor(red: 0.15, green: 0.5, blue: 0.25, alpha: 1.0)
            )
        } else {
            let appName = application.localizedDisplayName ?? "this app"
            return ShieldConfiguration(
                backgroundBlurStyle: .systemThickMaterialDark,
                backgroundColor: .systemRed,
                icon: Self.xmarkIcon,
                title: ShieldConfiguration.Label(text: "Nope, wrong one", color: .white),
                subtitle: ShieldConfiguration.Label(text: "This is \(appName), not \(targetInternalKey).\n\nTap Try Again and head back to Pawse.", color: .white),
                secondaryButtonLabel: ShieldConfiguration.Label(text: "Try Again", color: .yellow)
            )
        }
    }
}
