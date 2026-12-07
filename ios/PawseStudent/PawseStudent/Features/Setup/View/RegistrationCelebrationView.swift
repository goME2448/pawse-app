/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file RegistrationCelebrationView.swift
 * @description Success screen shown after student identity verification.
 *              Displays personalized welcome message before permission flow.
 * @module Features/Setup/View
 */

import SwiftUI

// MARK: - RegistrationCelebrationView

/// Success celebration screen after identity verification.
///
/// Displays a personalized welcome with the student's name, signaling
/// successful registration before proceeding to permission requests.
struct RegistrationCelebrationView: View {
    @ObservedObject var viewModel: SetupViewModel

    @State private var showTapHint = false
    @State private var hintPulse = false

    var body: some View {
        ZStack {
            VStack(spacing: 20) {
                Spacer()

                GoldieMascotView(
                    expression: "GoldieWink",
                    speechText: viewModel.confirmedUserName.flatMap({ $0.components(separatedBy: " ").first }).map({ "Nice, \($0)! Almost done — just a few more things." }) ?? "Nice! Almost done — just a few more things."
                )

                Spacer()

                // Tap to continue hint (pulsing)
                Text("tap to continue")
                    .font(.system(size: 16, weight: .medium, design: .rounded))
                    .foregroundColor(.white)
                    .opacity(showTapHint ? (hintPulse ? 0.9 : 0.5) : 0.0)
                    .animation(.easeInOut(duration: 1.2).repeatForever(autoreverses: true), value: hintPulse)
                    .animation(.easeIn(duration: 0.5), value: showTapHint)

                Spacer().frame(height: 50)
            }
            .padding(.horizontal, 20)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .websiteGradientBackground()
        .contentShape(Rectangle())
        .onTapGesture {
            guard showTapHint else { return }
            viewModel.advanceStep()
        }
        .onAppear {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
                showTapHint = true
                hintPulse = true
            }
        }
    }
}

struct RegistrationCelebrationView_Previews: PreviewProvider {
    static func createVM() -> SetupViewModel {
        let appServices = AppServices()
        let vm = SetupViewModel(
            appServices: appServices,
            onSetupCompleteAction: { }
        )
        vm.currentStep = .registrationCelebration
        vm.confirmedUserName = "Alex Johnson"
        // Create mock QR data for preview
        vm.scannedQRData = QROnboardingData(
            version: 1,
            type: "student_onboard",
            schoolId: "test-school",
            schoolName: "Lincoln High School",
            student: QROnboardingData.StudentInfo(
                firstName: "Alex",
                middleName: nil,
                lastName: "Johnson",
                studentId: nil,
                gradeLevel: "10",
                onboardingCode: "ABC123"
            )
        )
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
                RegistrationCelebrationView(viewModel: createVM())
            }
        }
        .previewDisplayName("Registration Celebration")
    }
}
