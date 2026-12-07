/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file MappingIntroExplainerView.swift
 * @description Intro to app selection: explains what/why.
 *              Targets students ages 10-18.
 * @module Features/Setup/View
 */

import SwiftUI

// MARK: - MappingIntroExplainerView

/// Introduction to the app selection process.
///
/// Explains what app selection is, why it's needed, and reassures
/// students about privacy (we never see all their apps).
struct MappingIntroExplainerView: View {
    @ObservedObject var viewModel: SetupViewModel

    @State private var currentExpression = "GoldieSleuth"
    @State private var bounce = false

    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                Spacer()

                GoldieMascotView(
                    expression: currentExpression,
                    speechText: "Time for a scavenger hunt",
                    size: 180,
                    bounce: bounce
                )
                .zIndex(1)

                // What happens + privacy
                VStack(alignment: .leading, spacing: 14) {
                    MappingStepItem(
                        icon: "hand.tap.fill",
                        text: "I'll ask you to find a few apps and categories"
                    )
                    MappingStepItem(
                        icon: "list.bullet",
                        text: "Just pick them from a list — takes like 2 minutes"
                    )
                    MappingStepItem(
                        icon: "eye.slash.fill",
                        text: "This helps me know what to shield (or allow!) during class"
                    )
                    MappingStepItem(
                        icon: "lock.shield.fill",
                        text: "It is literally impossible for me to see your apps - only you can see them"
                    )
                }
                .padding(18)
                .background(Color.green.opacity(0.10))
                .cornerRadius(14)
                .padding(.horizontal, 25)
                .padding(.top, -10)

                Spacer()

                Button {
                    currentExpression = "GoldieHappy"
                    bounce = true
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { bounce = false }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
                        viewModel.advanceStep()
                    }
                } label: {
                    HStack(spacing: 10) {
                        Text("Let's Go")
                        Image(systemName: "arrow.right.circle.fill")
                    }
                    .font(.system(size: 17, weight: .bold, design: .rounded))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 18)
                }
                .buttonStyle(.borderedProminent)
                .tint(.green)
                .cornerRadius(14)
                .padding(.horizontal, 30)

                Spacer().frame(height: 50)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .websiteGradientBackground()
    }
}

// MARK: - Mapping Step Item Component

/// Reusable row for mapping explainer bullet points.
struct MappingStepItem: View {
    let icon: String
    let text: String

    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: icon)
                .font(.system(size: 17, weight: .semibold))
                .foregroundColor(.green)
                .frame(width: 24)

            Text(text)
                .font(.system(size: 15, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.95))
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

struct MappingIntroExplainerView_Previews: PreviewProvider {
    static func createVM() -> SetupViewModel {
        let appServices = AppServices()
        let vm = SetupViewModel(
            appServices: appServices,
            onSetupCompleteAction: { }
        )
        vm.currentStep = .mappingIntro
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
                MappingIntroExplainerView(viewModel: createVM())
            }
        }
        .previewDisplayName("Mapping Intro Explainer")
    }
}
