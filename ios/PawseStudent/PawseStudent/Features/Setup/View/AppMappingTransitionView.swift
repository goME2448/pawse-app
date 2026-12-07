/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AppMappingTransitionView.swift
 * @description Transition screen between category and individual app mapping.
 *              Encourages the student and explains the search bar.
 * @module Features/Setup/View
 */

import SwiftUI

// MARK: - AppMappingTransitionView

/// Transition screen shown after all categories are mapped.
///
/// Gives the student encouragement and explains that the next phase
/// requires using the search bar to find specific apps.
struct AppMappingTransitionView: View {
    @ObservedObject var viewModel: SetupViewModel

    @State private var bounce = false

    var body: some View {
        VStack(spacing: 0) {
            Spacer()

            GoldieMascotView(
                expression: "GoldieHappy",
                speechText: "Nice work! Almost done.",
                size: 180,
                bounce: bounce
            )
            .zIndex(1)

            VStack(alignment: .leading, spacing: 14) {
                MappingStepItem(
                    icon: "checkmark.circle.fill",
                    text: "Categories are all set!"
                )
                MappingStepItem(
                    icon: "magnifyingglass",
                    text: "Now I need a few specific apps"
                )
                MappingStepItem(
                    icon: "keyboard",
                    text: "Use the search bar to find each one"
                )
            }
            .padding(18)
            .background(Color.green.opacity(0.10))
            .cornerRadius(14)
            .padding(.horizontal, 25)
            .padding(.top, -10)

            Spacer()

            Button {
                bounce = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { bounce = false }
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) {
                    viewModel.advanceStep()
                }
            } label: {
                HStack(spacing: 10) {
                    Text("Continue")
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
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .websiteGradientBackground()
        .toolbar(.hidden, for: .navigationBar)
    }
}
