/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file NotificationPermissionRequestView.swift
 * @description View requesting notification permission with warnings about
 *              the consequences of denying (surprise app blocking).
 * @module Features/Setup/View
 */

import SwiftUI

// MARK: - NotificationPermissionRequestView

/// Notification permission request with warning about consequences.
///
/// Explains the value of notifications (5-min warnings, unlock alerts) and
/// warns that denial means surprise app blocking. Required permission to proceed.
struct NotificationPermissionRequestView: View {
    @ObservedObject var viewModel: SetupViewModel
    @Environment(\.scenePhase) private var scenePhase

    @State private var currentExpression = "GoldieWink"
    @State private var currentSpeechText = "I'll give you a heads up\nbefore class. Deal?"
    @State private var bounce = false

    private let defaultExpression = "GoldieWink"
    private let defaultSpeechText = "I'll give you a heads up\nbefore class. Deal?"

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
                .zIndex(1)

                // Benefits list
                VStack(alignment: .leading, spacing: 10) {
                    NotificationBenefitItem(icon: "clock.badge", text: "Check-in warnings before class")
                    NotificationBenefitItem(icon: "bell.badge.fill", text: "Know when your shields lift")
                    NotificationBenefitItem(icon: "exclamationmark.bubble", text: "No surprises - ever")
                }
                .padding(16)
                .background(Color.cyan.opacity(0.12))
                .cornerRadius(12)
                .padding(.horizontal, 30)
                .padding(.top, -10)

                Spacer().frame(height: 10)

                // Privacy assurance
                HStack(spacing: 10) {
                    Image(systemName: "hand.raised.fill")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundColor(.cyan)

                    Text("We only send helpful reminders — never spam or ads.")
                        .font(.system(size: 14, weight: .medium, design: .rounded))
                        .foregroundColor(.white.opacity(0.8))
                }
                .padding(.horizontal, 30)

                Spacer()

                // Button — switches to "Open Settings" if permission was denied
                if viewModel.notificationDenied {
                    Button {
                        if let url = URL(string: UIApplication.openSettingsURLString) {
                            UIApplication.shared.open(url)
                        }
                    } label: {
                        HStack(spacing: 10) {
                            Text("Open Settings")
                            Image(systemName: "gear")
                        }
                        .font(.system(size: 17, weight: .bold, design: .rounded))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 18)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(.green)
                    .cornerRadius(14)
                    .padding(.horizontal, 30)
                } else {
                    Button {
                        viewModel.advanceStep()
                    } label: {
                        HStack(spacing: 10) {
                            if viewModel.isLoading {
                                ProgressView()
                                    .progressViewStyle(CircularProgressViewStyle(tint: .white))
                            } else {
                                Text("Allow Notifications")
                                Image(systemName: "bell.fill")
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
                }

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
                currentSpeechText = "Nice! That was easy."
                bounce = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { bounce = false }
            }
        }
        .onChange(of: viewModel.errorMessage) { errorMsg in
            if errorMsg != nil && viewModel.currentStep == .notificationPermissionRequest {
                currentExpression = "GoldieSkeptic"
                currentSpeechText = viewModel.notificationDenied
                    ? "Go flip this on in Settings. I'll wait."
                    : "Nice try. Can't skip this one."
                bounce = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { bounce = false }
            }
        }
        .onChange(of: scenePhase) { phase in
            if phase == .active && viewModel.notificationDenied && viewModel.currentStep == .notificationPermissionRequest {
                viewModel.recheckNotificationPermission()
            }
        }
    }
}

// MARK: - Notification Benefit Item Component

struct NotificationBenefitItem: View {
    let icon: String
    let text: String

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .semibold))
                .foregroundColor(.cyan)
                .frame(width: 20)

            Text(text)
                .font(.system(size: 16, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.95))
        }
    }
}

// MARK: - Preview

struct NotificationPermissionRequestView_Previews: PreviewProvider {
    static func createVM() -> SetupViewModel {
        let appServices = AppServices()
        let vm = SetupViewModel(
            appServices: appServices,
            onSetupCompleteAction: { }
        )
        vm.currentStep = .notificationPermissionRequest
        return vm
    }

    static var previews: some View {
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
                NotificationPermissionRequestView(viewModel: createVM())
            }
        }
        .previewDisplayName("Notification Permission Request")
    }
}
