/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file WelcomeBackView.swift
 * @description Shown when a returning student is recognized via IDFV or iCloud
 *              recovery. Lets them continue setup or switch to QR for a different student.
 * @module Features/Setup/View
 */

import SwiftUI

struct WelcomeBackView: View {

    @ObservedObject var viewModel: SetupViewModel
    var isDeviceTransfer: Bool = false

    var body: some View {
        VStack(spacing: 0) {
            Spacer()

            GoldieMascotView(
                expression: isDeviceTransfer ? "GoldieWink" : "GoldieSkeptic",
                speechText: speechText,
                size: 180
            )

            Spacer().frame(height: 20)

            VStack(spacing: 8) {
                Text(viewModel.welcomeBackStudentName)
                    .font(.system(size: 28, weight: .bold, design: .rounded))
                    .foregroundColor(.white)

                if let school = viewModel.welcomeBackSchoolName {
                    Text(school)
                        .font(.system(size: 16, weight: .medium, design: .rounded))
                        .foregroundColor(.white.opacity(0.7))
                }
            }
            .padding(.horizontal, 30)

            Spacer()

            Button {
                viewModel.continueAsRecognizedStudent()
            } label: {
                Text("Continue as \(viewModel.welcomeBackFirstName)")
                    .font(.system(size: 17, weight: .bold, design: .rounded))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 18)
            }
            .buttonStyle(.borderedProminent)
            .tint(.green)
            .cornerRadius(14)
            .padding(.horizontal, 30)

            Spacer().frame(height: 12)

            Button {
                viewModel.switchToQRFlow()
            } label: {
                Text("Not \(viewModel.welcomeBackFirstName)?")
                    .font(.system(size: 15, weight: .medium, design: .rounded))
                    .foregroundColor(.white.opacity(0.5))
            }

            Spacer().frame(height: 50)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .websiteGradientBackground()
    }

    private var speechText: String {
        if isDeviceTransfer {
            return "Welcome back, \(viewModel.welcomeBackFirstName).\nNew phone, same rules."
        } else {
            return "Nice try, \(viewModel.welcomeBackFirstName)."
        }
    }
}
