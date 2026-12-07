/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ContentFilterPermissionView.swift
 * @description Permission request screen for Pawse's local DNS content filter (VPN).
 *              Follows the same visual pattern as NotificationPermissionRequestView,
 *              ScreenTimePermissionRequestView, and LocationPermissionRequestView.
 * @module Features/Setup/View
 */

import SwiftUI

// MARK: - ContentFilterPermissionView

/// Permission request screen for the VPN-based content filter.
///
/// Explains that the "VPN" permission iOS shows is for an on-device content filter —
/// no data is routed to a remote server. The student taps the button, iOS shows the
/// system VPN prompt, and the flow advances to mapping.
///
/// Uses purple as the accent color (cyan = notification, green = screen time, orange = location).
struct ContentFilterPermissionView: View {

    @ObservedObject var viewModel: SetupViewModel

    // MARK: - State

    @State private var currentExpression = "GoldieSleuth"
    @State private var currentSpeechText = "One more thing — this helps\nkeep everything running smoothly."
    @State private var bounce = false

    private let defaultExpression = "GoldieSleuth"
    private let defaultSpeechText = "One more thing — this helps\nkeep everything running smoothly."

    // MARK: - Body

    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                Spacer()

                // Goldie mascot with speech bubble
                GoldieMascotView(
                    expression: currentExpression,
                    speechText: currentSpeechText,
                    size: 180,
                    bounce: bounce
                    // typewriter: true  // Enable for character-by-character text reveal
                )
                .zIndex(1)

                // Benefit cards
                VStack(alignment: .leading, spacing: 10) {
                    ContentFilterBenefitItem(icon: "checkmark.shield.fill", text: "Helps Pawse work properly")
                    ContentFilterBenefitItem(icon: "eye.slash.fill", text: "Does NOT collect internet activity")
                    ContentFilterBenefitItem(icon: "clock.badge.checkmark.fill", text: "Only active during school hours")
                }
                .padding(16)
                .background(Color.purple.opacity(0.12))
                .cornerRadius(12)
                .padding(.horizontal, 30)
                .padding(.top, -10)

                Spacer().frame(height: 10)

                // Privacy assurance
                HStack(spacing: 10) {
                    Image(systemName: "lock.shield.fill")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundColor(.cyan)

                    Text("No data leaves your device — this runs entirely on your phone.")
                        .font(.system(size: 14, weight: .medium, design: .rounded))
                        .foregroundColor(.white.opacity(0.8))
                }
                .padding(.horizontal, 30)

                Spacer()

                // Install button
                Button {
                    currentExpression = defaultExpression
                    currentSpeechText = defaultSpeechText
                    viewModel.advanceStep()
                } label: {
                    HStack(spacing: 10) {
                        if viewModel.isLoading {
                            ProgressView()
                                .progressViewStyle(CircularProgressViewStyle(tint: .white))
                        } else {
                            Text("Enable Connection")
                            Image(systemName: "checkmark.shield.fill")
                        }
                    }
                    .font(.system(size: 17, weight: .bold, design: .rounded))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 18)
                }
                .buttonStyle(.borderedProminent)
                .tint(.green)
                .cornerRadius(14)
                .padding(.horizontal, 30)
                .disabled(viewModel.isLoading)

                Spacer().frame(height: 8)

                // Required warning box
                HStack(spacing: 12) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.system(size: 20))
                        .foregroundColor(.orange)

                    Text("This permission is required to continue.")
                        .font(.system(size: 15, weight: .semibold, design: .rounded))
                        .foregroundColor(.white)
                }
                .padding(.vertical, 14)
                .padding(.horizontal, 18)
                .background(Color.orange.opacity(0.15))
                .cornerRadius(10)
                .overlay(
                    RoundedRectangle(cornerRadius: 10)
                        .stroke(Color.orange.opacity(0.3), lineWidth: 1)
                )
                .padding(.horizontal, 30)

                Spacer().frame(height: 50)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .websiteGradientBackground()
        .onChange(of: viewModel.celebrationExpression) { expression in
            if let expression {
                currentExpression = expression
                currentSpeechText = "All set! Easy, right?"
                bounce = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { bounce = false }
            }
        }
        .onChange(of: viewModel.errorMessage) { newError in
            if newError != nil {
                currentExpression = "GoldieSkeptic"
                currentSpeechText = "Just tap 'Allow' on the popup.\nYou're doing too much"
                bounce = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { bounce = false }
            }
        }
    }
}

// MARK: - ContentFilterBenefitItem

struct ContentFilterBenefitItem: View {
    let icon: String
    let text: String

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .semibold))
                .foregroundColor(.purple)
                .frame(width: 20)

            Text(text)
                .font(.system(size: 16, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.95))
        }
    }
}
