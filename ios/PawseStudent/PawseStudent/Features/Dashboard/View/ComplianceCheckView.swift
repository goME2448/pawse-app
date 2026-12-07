/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ComplianceCheckView.swift
 * @description Displays compliance issues (Screen Time, restrictions) and
 *              guides user to fix them before returning to dashboard.
 * @module Features/Dashboard/View
 */

import SwiftUI

// MARK: - ComplianceCheckView

/// Displays compliance issues that must be resolved before returning to the dashboard.
///
/// When the app detects issues that prevent proper enforcement (e.g., Screen Time
/// permissions revoked, restrictions toggle disabled, time sync failed), this view
/// shows each issue with an explanation and action button to resolve it.
///
/// Compliance issues include:
/// - `screenTimeDisabled`: FamilyControls authorization was revoked
/// - `screenTimeRestrictionsOff`: Screen Time Restrictions toggle is off in Settings
/// - `timeSyncFailed`: Unable to verify trusted device time
/// - `shieldsRemoved`: User manually removed app restrictions during restricted period
/// - `locationDowngraded`: Location permission changed from "Always" to "When In Use" or less
struct ComplianceCheckView: View {
    /// ViewModel managing dashboard state and compliance retry
    @ObservedObject var viewModel: DashboardViewModel
    /// Set of compliance issues that need to be resolved
    let issues: Set<ComplianceIssue>

    var body: some View {
        ZStack {
            LinearGradient(
                colors: [
                    Color.websiteDarkPurple1,
                    Color.websiteDarkPurple2,
                    Color.websiteDarkPurple3
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
                .edgesIgnoringSafeArea(.all)
                .overlay(Color.black.opacity(0.2))
            
            VStack(spacing: 20) {
                Spacer()
                
                Image(systemName: "exclamationmark.shield.fill")
                    .font(.system(size: 80, weight: .light))
                    .foregroundColor(.orange)
                
                Text("Action Required")
                    .font(.system(size: 36, weight: .medium, design: .rounded))
                    .foregroundColor(.white)
                
                Text("Please fix the following issues IMMEDIATELY.")
                    .font(.system(size: 18, weight: .medium, design: .rounded))
                    .foregroundColor(.white.opacity(0.8))
                    .multilineTextAlignment(.center)
                    .padding(.horizontal)
                
                VStack(spacing: 15) {
                    if issues.contains(.screenTimeDisabled) {
                        ComplianceIssueRow(
                            icon: "timer.square",
                            title: "Screen Time Disabled",
                            description: "Your teacher has been notified. Go to Settings → Screen Time and re-enable it for Pawse. Then come back and tap 'I've Fixed It' below.",
                            buttonTitle: "Open Settings",
                            action: {
                                // Open the app's Settings page — closest deep link available.
                                // requestAuthorization silently no-ops after prior revocation.
                                if let url = URL(string: UIApplication.openSettingsURLString) {
                                    UIApplication.shared.open(url)
                                }
                            }
                        )
                    }

                    if issues.contains(.screenTimeRestrictionsOff) {
                        ComplianceIssueRow(
                            icon: "gearshape.slash.fill",
                            title: "Shields Disabled",
                            description: "Screen Time is turned off in Settings. Go to Settings → Pawse and enable Screen Time.",
                            buttonTitle: "Open Settings",
                            action: {
                                if let url = URL(string: UIApplication.openSettingsURLString) {
                                    UIApplication.shared.open(url)
                                }
                            }
                        )
                    }

                    if issues.contains(.timeSyncFailed) {
                        ComplianceIssueRow(
                            icon: "clock.badge.exclamationmark",
                            title: "Time Verification Failed",
                            description: "Unable to verify device time. Please connect to the internet and try again.",
                            buttonTitle: "Retry Sync",
                            action: {
                                Task {
                                    await TimeService.shared.syncTime()
                                    viewModel.retryComplianceChecks()
                                }
                            }
                        )
                    }

                    if issues.contains(.shieldsRemoved) {
                        ComplianceIssueRow(
                            icon: "shield.slash.fill",
                            title: "Shields Disabled",
                            description: "App shields were manually removed. Your school has been notified. Tap to restore.",
                            buttonTitle: "Restore",
                            action: {
                                Task {
                                    await viewModel.forceFullSync()
                                }
                            }
                        )
                    }

                    if issues.contains(.locationDowngraded) {
                        ComplianceIssueRow(
                            icon: "location.slash.fill",
                            title: "Location Permission Changed",
                            description: "Pawse requires 'Always' location access to automatically unlock your phone when you leave campus. Go to Settings → Pawse → Location and select 'Always'.",
                            buttonTitle: "Open Settings",
                            action: {
                                if let url = URL(string: UIApplication.openSettingsURLString) {
                                    UIApplication.shared.open(url)
                                }
                            }
                        )
                    }

                }
                .padding()
                
                Spacer()
                
                Button(action: {
                    viewModel.retryComplianceChecks()
                }) {
                    Label("I've Fixed It, Retry Checks", systemImage: "arrow.clockwise")
                }
                .buttonStyle(.borderedProminent)
                .tint(.green)
                .controlSize(.large)
                .font(.headline.bold())
                .padding(.bottom, 100) // Clear the tab bar
            }
        }
    }
}

// MARK: - ComplianceIssueRow

/// Individual row displaying a single compliance issue with action button.
///
/// Each row shows an icon, title, description of the problem, and a button
/// that either triggers a fix action or opens Settings.
struct ComplianceIssueRow: View {
    /// SF Symbol name for the issue icon
    let icon: String
    /// Short title describing the issue
    let title: String
    /// Detailed explanation of the issue and how to fix it
    let description: String
    /// Text for the action button
    let buttonTitle: String
    /// Action to perform when button is tapped
    let action: () -> Void

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 28))
                .foregroundColor(.yellow)
                .frame(width: 40, height: 40)
                .background(Color.yellow.opacity(0.15))
                .cornerRadius(8)

            VStack(alignment: .leading, spacing: 4) {
                Text(title)
                    .font(.system(size: 17, weight: .semibold, design: .rounded))
                    .foregroundColor(.white)
                Text(description)
                    .font(.system(size: 13, weight: .medium, design: .rounded))
                    .foregroundColor(.white.opacity(0.7))
                    .fixedSize(horizontal: false, vertical: true)

                Button(buttonTitle, action: action)
                    .buttonStyle(.borderedProminent)
                    .tint(.orange)
                    .font(.system(size: 13, weight: .semibold))
                    .padding(.top, 8)
            }
        }
        .padding()
        .background(Color.black.opacity(0.25))
        .cornerRadius(12)
    }
}
