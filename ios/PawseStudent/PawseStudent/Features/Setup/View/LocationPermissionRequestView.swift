/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file LocationPermissionRequestView.swift
 * @description View requesting location permission for geofencing.
 *              Enables automatic unlock when student leaves school property.
 * @module Features/Setup/View
 */

import SwiftUI

// MARK: - LocationPermissionRequestView

/// Location permission request for geofencing functionality.
///
/// Explains that location enables automatic unlock when leaving school.
/// Warns that denial means apps stay blocked even off-campus.
struct LocationPermissionRequestView: View {
    @ObservedObject var viewModel: SetupViewModel
    @Environment(\.scenePhase) private var scenePhase

    @State private var currentExpression = "GoldieSkeptic"
    @State private var currentSpeechText = "Last one. I know, I know —\nso many permissions."
    @State private var bounce = false

    private let defaultExpression = "GoldieSkeptic"
    private let defaultSpeechText = "Last one. I know, I know —\nso many permissions."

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
                    LocationBenefitItem(icon: "location.fill", text: "Rules only apply at school")
                    LocationBenefitItem(icon: "hand.thumbsup.fill", text: "Full phone access when you leave")
                    LocationBenefitItem(icon: "bolt.fill", text: "Shields lift automatically")
                }
                .padding(16)
                .background(Color.orange.opacity(0.12))
                .cornerRadius(12)
                .padding(.horizontal, 30)
                .padding(.top, -10)

                Spacer()

                // Show system prompt first; fall back to Settings if denied or needs "Always"
                if viewModel.locationNeedsSettings {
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
                                Text("Allow Location")
                                Image(systemName: "location.fill")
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
                currentExpression = "GoldieStick"
                currentSpeechText = "You're a champ! Almost done."
                bounce = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { bounce = false }
            }
        }
        .onChange(of: viewModel.errorMessage) { errorMsg in
            if errorMsg != nil && viewModel.currentStep == .locationPermissionRequest {
                currentExpression = "GoldieSleuth"
                currentSpeechText = viewModel.locationNeedsSettings
                    ? "Almost! Set it to 'Always'\nand come back here."
                    : "Can't skip this one —\nI need it to work properly."
                bounce = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { bounce = false }
            }
        }
        .onChange(of: scenePhase) { phase in
            if phase == .active && viewModel.locationNeedsSettings && viewModel.currentStep == .locationPermissionRequest {
                viewModel.recheckLocationPermission()
            }
        }
        .onAppear {
            viewModel.preCheckLocationPermission()
        }
    }
}

// MARK: - Location Benefit Item Component

struct LocationBenefitItem: View {
    let icon: String
    let text: String

    var body: some View {
        HStack(spacing: 12) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .semibold))
                .foregroundColor(.orange)
                .frame(width: 20)

            Text(text)
                .font(.system(size: 16, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.95))
        }
    }
}

struct LocationPermissionRequestView_Previews: PreviewProvider {
    static func createVM(isLoading: Bool = false, errorMessage: String? = nil) -> SetupViewModel {
        let appServices = AppServices()
        let vm = SetupViewModel(
            appServices: appServices,
            onSetupCompleteAction: { }
        )
        vm.currentStep = .locationPermissionRequest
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
                    LocationPermissionRequestView(viewModel: createVM())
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
                    LocationPermissionRequestView(viewModel: createVM(isLoading: true))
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
                    LocationPermissionRequestView(viewModel: createVM(errorMessage: "Location permission is required. Please tap 'Try Again' and select 'Allow' when prompted."))
                }
            }
            .previewDisplayName("Error State")
        }
    }
}
