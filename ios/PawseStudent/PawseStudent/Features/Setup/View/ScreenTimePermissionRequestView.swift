/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ScreenTimePermissionRequestView.swift
 * @description View requesting FamilyControls Screen Time permission.
 *              Required for app blocking functionality.
 * @module Features/Setup/View
 */

import SwiftUI

// MARK: - ScreenTimePermissionRequestView

/// Critical permission request for FamilyControls authorization.
///
/// Explains the benefits of Screen Time permission and triggers the system
/// authorization prompt. This permission is required to proceed with setup.
struct ScreenTimePermissionRequestView: View {
    @ObservedObject var viewModel: SetupViewModel

    @State private var currentExpression = "GoldieSerious"
    @State private var currentSpeechText = "This one's important...\nDon't mess with it!"
    @State private var bounce = false

    private let defaultExpression = "GoldieSerious"
    private let defaultSpeechText = "This one's important...\nDon't mess with it!"

    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                Spacer()

                GoldieMascotView(
                    expression: currentExpression,
                    speechText: currentSpeechText,
                    size: 180,
                    bounce: bounce
                    // typewriter: true  // Enable for character-by-character text reveal
                )
                .frame(height: 260, alignment: .bottom)
                .zIndex(1)

                // Info box
                VStack(alignment: .leading, spacing: 10) {
                    ScreenTimeBenefitItem(icon: "apps.iphone", text: "Only hides apps during class time")
                    ScreenTimeBenefitItem(icon: "clock.arrow.circlepath", text: "Automatically unlocks when class ends")
                    ScreenTimeBenefitItem(icon: "phone.fill", text: "Emergency calls & texts always work")
                }
                .padding(16)
                .background(Color.green.opacity(0.12))
                .cornerRadius(12)
                .padding(.horizontal, 30)
                .padding(.top, -3)

                Spacer().frame(height: 10)

                // Privacy assurance
                HStack(spacing: 10) {
                    Image(systemName: "lock.shield.fill")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundColor(.cyan)

                    Text("We never see your texts, photos, or browsing history.")
                        .font(.system(size: 14, weight: .medium, design: .rounded))
                        .foregroundColor(.white.opacity(0.8))
                }
                .padding(.horizontal, 30)

                Spacer()

                // Button or loading indicator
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
                            Text("Grant Screen Time Permission")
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
                currentSpeechText = "Smart move. Let's keep going!"
                bounce = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { bounce = false }
            }
        }
        .onChange(of: viewModel.errorMessage) { errorMsg in
            if errorMsg != nil && viewModel.currentStep == .screenTimePermissionRequest {
                currentExpression = "GoldieSkeptic"
                currentSpeechText = "Come on, just tap Allow. It's not that deep."
                bounce = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { bounce = false }
            }
        }
    }
}

// MARK: - Screen Time Benefit Item Component
struct ScreenTimeBenefitItem: View {
    let icon: String
    let text: String

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .semibold))
                .foregroundColor(.green)
                .frame(width: 20)

            Text(text)
                .font(.system(size: 16, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.95))
        }
    }
}

struct ScreenTimePermissionRequestView_Previews: PreviewProvider {
    static func createVM(isLoading: Bool = false, errorMessage: String? = nil) -> SetupViewModel {
        let appServices = AppServices()
        let vm = SetupViewModel(
            appServices: appServices,
            onSetupCompleteAction: { }
        )
        vm.currentStep = .screenTimePermissionRequest
        vm.isLoading = isLoading
        vm.errorMessage = errorMessage
        return vm
    }

    static var previews: some View {
        Group {
            ZStack {
                LinearGradient(
                    colors: [
                        Color.websiteDarkPurple1,
                        Color.websiteDarkPurple2,
                        Color.websiteDarkPurple3
                    ],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                ).ignoresSafeArea()

                NavigationStack {
                    ScreenTimePermissionRequestView(viewModel: createVM())
                }
            }
            .previewDisplayName("Default State")

            ZStack {
                LinearGradient(
                    colors: [
                        Color.websiteDarkPurple1,
                        Color.websiteDarkPurple2,
                        Color.websiteDarkPurple3
                    ],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                ).ignoresSafeArea()

                NavigationStack {
                    ScreenTimePermissionRequestView(viewModel: createVM(isLoading: true))
                }
            }
            .previewDisplayName("Loading State")

            ZStack {
                LinearGradient(
                    colors: [
                        Color.websiteDarkPurple1,
                        Color.websiteDarkPurple2,
                        Color.websiteDarkPurple3
                    ],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                ).ignoresSafeArea()

                NavigationStack {
                    ScreenTimePermissionRequestView(viewModel: createVM(errorMessage: "Screen Time permission is required. Please tap 'Try Again' and select 'Allow' when prompted."))
                }
            }
            .previewDisplayName("Error State")
        }
    }
}
