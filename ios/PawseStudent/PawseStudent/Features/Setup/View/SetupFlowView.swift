/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SetupFlowView.swift
 * @description Main container view for the multi-step student onboarding flow.
 *              Routes between setup steps based on SetupViewModel state.
 * @module Features/Setup/View
 */

import SwiftUI

// MARK: - SetupFlowView

/// Main container view orchestrating the multi-step student onboarding flow.
///
/// SetupFlowView manages navigation between all setup steps including:
/// - QR code school/student identification
/// - Notification and Screen Time permission requests
/// - FamilyControls authorization
/// - App/category mapping via shield verification
/// - Location permission for geofencing
///
/// The view observes `SetupViewModel.currentStep` to determine which child view to display,
/// applying appropriate transitions between steps.
struct SetupFlowView: View {

    @StateObject private var viewModel: SetupViewModel
    @Binding var isRegistered: Bool
    @Binding var isSetupComplete: Bool

    /// Creates a new SetupFlowView.
    /// - Parameters:
    ///   - isRegistered: Binding to track if user has completed registration.
    ///   - isSetupComplete: Binding to track if full setup is complete.
    ///   - appServices: Shared app services container for API, restrictions, etc.
    init(isRegistered: Binding<Bool>,
         isSetupComplete: Binding<Bool>,
         appServices: AppServices) {
        self._isRegistered = isRegistered
        self._isSetupComplete = isSetupComplete
        let actionToPass = {
            // Post notification that triggers ContentView recreation at the App level.
            // In Release/TestFlight builds, modifying @State via Binding.wrappedValue
            // fails to trigger SwiftUI's view transition from SetupFlowView → MainTabView.
            // Instead, we force a complete ContentView recreation (via .id() change),
            // which reads fresh state from UserDefaults/Keychain — exactly like a cold launch.
            NotificationCenter.default.post(name: .setupDidComplete, object: nil)
            print("SetupFlowView: Posted .setupDidComplete — ContentView will recreate.")
        }
        _viewModel = StateObject(wrappedValue: SetupViewModel(appServices: appServices,
                                                              onSetupCompleteAction: actionToPass
                                                             ))
        print("SetupFlowView initialized.")
    }
    
    var body: some View {
        NavigationView {
            mainContent
        }
        .navigationViewStyle(.stack)
        .onDisappear {
            viewModel.viewDidDisappear()
        }
    }
    
    // MARK: - Private Views

    /// Main content container with gradient background and step routing.
    private var mainContent: some View {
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
            .ignoresSafeArea()
            
            ZStack {
                // During resume verification, show just the gradient background.
                // No sleeping Goldie, no "Verifying" text — just a clean blank screen
                // until we determine the correct step.
                if viewModel.isResuming {
                    Color.clear
                        .websiteGradientBackground()
                } else {
                setupStepView()
                    .navigationBarTitleDisplayMode(.inline)
                    .navigationBarBackButtonHidden(viewModel.currentStep == .verifying ||
                                                                       viewModel.currentStep == .mappingItemPicker ||
                                                                       viewModel.currentStep == .qrCodeOrManual ||
                                                                       viewModel.currentStep == .welcomeBack ||
                                                                       viewModel.currentStep == .setupComplete)
                // Only show overlay during mapping shield processing, not during verification
                if viewModel.isLoading && viewModel.mappingProgressState == .processingShieldOutcome {
                    verificationOverlay()
                }
                } // end else (not resuming)
            }
        }
        .alert("Screen Time Permission Required", isPresented: $viewModel.showPermissionRevokedAlert) {
            Button("Grant Permission") { viewModel.reRequestAuthorization() }
            Button("Go Back", role: .cancel) { viewModel.goBackToPermissionScreen() }
        } message: {
            Text("Pawse needs Screen Time permission to hide distracting apps during class. Without this permission, the app cannot function. Please grant it to continue.")
        }
    }
    
    /// Routes to the appropriate view based on current setup step.
    /// - Returns: The view for the current setup step.
    @ViewBuilder
    private func setupStepView() -> some View {
        Group {
            switch viewModel.currentStep {
            case .welcomeBack:
                WelcomeBackView(viewModel: viewModel, isDeviceTransfer: viewModel.isDeviceTransfer)
                    .transition(.asymmetric(insertion: .scale, removal: .move(edge: .leading)))

            case .qrCodeOrManual:
                QRCodeOrManualView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .qrScanner:
                QRScannerView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .confirmQRInfo:
                ConfirmQRInfoView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .verifying:
                VerifyingView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .failedVerification:
                VerificationFailedView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .scale, removal: .opacity))

            case .noSimDetected:
                NoSimDetectedView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .scale, removal: .opacity))

            case .registrationCelebration:
                RegistrationCelebrationView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .scale, removal: .move(edge: .leading)))

            case .deterrentInfo:
                DeterrentInfoView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .notificationPermissionRequest:
                NotificationPermissionRequestView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .screenTimePermissionRequest:
                ScreenTimePermissionRequestView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .mappingIntro:
                MappingIntroExplainerView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .mappingItemIntro:
                MappingView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .mappingItemPicker:
                MappingPickerView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .appMappingTransition:
                AppMappingTransitionView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .musicAppSelection:
                MusicSelectionView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .locationPermissionRequest:
                LocationPermissionRequestView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            case .setupComplete:
                SetupCompleteView(viewModel: viewModel)
                    .transition(.asymmetric(insertion: .scale, removal: .opacity))
            }
        }
        .animation(.spring(response: 0.5, dampingFraction: 0.88), value: viewModel.currentStep)
    }
    
    /// Full-screen overlay displayed during shield verification processing.
    ///
    /// Shows a loading state with mascot image while the app verifies
    /// that the user correctly interacted with a shielded app.
    @ViewBuilder
    private func verificationOverlay() -> some View {
        VStack(spacing: 30) {
            Spacer()
            
            GoldieMascotView(
                expression: "GoldieSleuth",
                speechText: "Hmm, let me check this..."
            )

            Text("Verifying...")
                .font(.system(size: 40, weight: .medium, design: .rounded))
                .foregroundColor(.white)

            ProgressView()
                .progressViewStyle(CircularProgressViewStyle())
                .scaleEffect(2.0)
                .tint(.white)
            
            Spacer()
            Spacer().frame(height: 40)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color.black.opacity(0.2))
    }
}


// MARK: - DeterrentInfoView

/// Informational screen shown during onboarding to deter app deletion.
///
/// Informs the student that removing Pawse is monitored and reported to their school.
/// Uses social deterrence (transparency about detection) rather than technical prevention.
struct DeterrentInfoView: View {
    @ObservedObject var viewModel: SetupViewModel

    var body: some View {
        VStack(spacing: 24) {
            Spacer()

            Image("GoldieSerious")
                .resizable()
                .scaledToFit()
                .frame(height: 120)

            Text("One more thing")
                .font(.system(size: 24, weight: .bold, design: .rounded))
                .foregroundColor(.white)

            Text("If Pawse is ever removed from your phone, your school will be notified automatically. This includes when it was removed and who removed it.")
                .font(.system(size: 16, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.7))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 24)

            Text("Keeping Pawse installed is part of your school's device policy.")
                .font(.system(size: 14, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.5))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 32)

            Button {
                viewModel.currentStep = .notificationPermissionRequest
            } label: {
                Text("I understand")
                    .font(.system(size: 17, weight: .semibold, design: .rounded))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 16)
                    .background(Color.purple)
                    .foregroundColor(.white)
                    .cornerRadius(14)
            }
            .padding(.horizontal, 32)

            Spacer()
        }
    }
}

// MARK: - NoSimDetectedView

/// Warning view shown when the device has no active cellular plan.
///
/// Warns that this might not be the student's primary phone, but allows
/// them to continue anyway. The "no plan" status is reported to the backend
/// and visible to teachers on the student profile.
struct NoSimDetectedView: View {
    @ObservedObject var viewModel: SetupViewModel

    var body: some View {
        VStack(spacing: 24) {
            Spacer()

            Image("GoldieNervous")
                .resizable()
                .scaledToFit()
                .frame(height: 120)

            Text("No Phone Plan Detected")
                .font(.system(size: 24, weight: .bold, design: .rounded))
                .foregroundColor(.white)

            Text("Pawse should be set up on your primary phone — the one you bring to school every day. This device doesn't appear to have an active phone plan.")
                .font(.system(size: 16, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.7))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 24)

            Text("Is this your primary phone?")
                .font(.system(size: 14, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.5))

            // Continue anyway
            Button {
                viewModel.continueWithoutCellularPlan()
            } label: {
                Text("Yes, continue anyway")
                    .font(.system(size: 17, weight: .semibold, design: .rounded))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 16)
                    .background(Color.purple)
                    .foregroundColor(.white)
                    .cornerRadius(14)
            }
            .padding(.horizontal, 32)

            // Try again (re-check SIM)
            Button {
                if viewModel.hasActiveCellularPlan() {
                    viewModel.currentStep = .qrCodeOrManual
                }
            } label: {
                Text("No, let me switch devices")
                    .font(.system(size: 15, weight: .medium, design: .rounded))
                    .foregroundColor(.white.opacity(0.5))
            }

            Spacer()
        }
    }
}

// MARK: - VerificationFailedView

/// Error display view when student verification fails.
///
/// Shows the error message from the API (e.g., "Student ID not found")
/// and provides a button to retry the identification process.
struct VerificationFailedView: View {
    @ObservedObject var viewModel: SetupViewModel

    var body: some View {
         VStack(spacing: 25) {
            Spacer()
            Spacer()
             
            Image(systemName: "person.crop.circle.badge.exclamationmark.fill")
                 .font(.system(size: 80, weight: .light))
                 .foregroundStyle(.yellow)
             
            Spacer().frame(height: 40)
             
            Text("Verification Failed!")
                 .font(.system(size: 32, weight: .medium, design: .rounded))
                 .foregroundColor(.white)
            
            Spacer().frame(height: 40)
             
            Text(viewModel.errorMessage ?? "An unknown error occurred. Please try again.")
                 .font(.system(size: 20, weight: .medium, design: .rounded))
                 .foregroundStyle(.red.opacity(0.8))
                 .multilineTextAlignment(.center)
                 .padding(.horizontal)
                 .lineSpacing(12)
            
            Spacer()
             
            Button("Scan Again") {
                 viewModel.retryIdentification()
            }
            .buttonStyle(.bordered)
            .font(.headline.bold())
            .controlSize(.large)
            .tint(.yellow)
             
            Spacer()
            Spacer()
         }
    }
}

// MARK: Previews
struct SetupFlowView_Previews: PreviewProvider {
    
    struct SetupFlowPreviewContainer: View {
        @State private var isRegisteredPreview = false
        @State private var isSetupCompletePreview = false
        let appServices = AppServices()

        var body: some View {
            SetupFlowView(
                isRegistered: $isRegisteredPreview,
                isSetupComplete: $isSetupCompletePreview,
                appServices: appServices
            )
        }
    }

    static var previews: some View {
        SetupFlowPreviewContainer()
            .previewDisplayName("Full Flow")
    }
}
