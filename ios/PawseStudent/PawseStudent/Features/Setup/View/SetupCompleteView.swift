/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SetupCompleteView.swift
 * @description Final onboarding view with "Slide to Pawse" gesture.
 *              Validates permissions and transitions user to main dashboard.
 * @module Features/Setup/View
 */

import SwiftUI
import UIKit

// MARK: - SetupCompleteView

/// Final setup screen with "Slide to Pawse" commitment gesture.
///
/// Displays celebration UI, a warning about app deletion, and a slide gesture
/// that replaces the traditional button. Completing the slide validates
/// permissions and transitions to the main dashboard.
struct SetupCompleteView: View {
    @ObservedObject var viewModel: SetupViewModel

    // MARK: Slider State

    @State private var sliderOffset: CGFloat = 0
    @State private var isCompleted = false
    @State private var lastHapticThreshold: CGFloat = 0

    // MARK: Goldie State

    @State private var currentExpression = "GoldieWink"
    @State private var speechText = "You survived setup.\nHonestly impressive."
    @State private var bounce = false

    // MARK: Layout Constants

    private let sliderWidth: CGFloat = 320
    private let sliderHeight: CGFloat = 70
    private let thumbSize: CGFloat = 60

    // MARK: Haptic Generators

    private let lightHaptic = UIImpactFeedbackGenerator(style: .light)
    private let mediumHaptic = UIImpactFeedbackGenerator(style: .medium)
    private let successHaptic = UINotificationFeedbackGenerator()

    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                Spacer()

                GoldieMascotView(
                    expression: currentExpression,
                    speechText: speechText,
                    size: 180,
                    bounce: bounce
                    // typewriter: true  // Enable for character-by-character text reveal
                )
                .zIndex(1)

                // Before you go
                VStack(alignment: .leading, spacing: 10) {
                    HStack(spacing: 8) {
                        Image(systemName: "dog.fill")
                            .foregroundColor(.cyan)
                        Text("A few things before you go")
                            .font(.system(size: 15, weight: .bold, design: .rounded))
                            .foregroundColor(.white)
                    }

                    Text("I can tell if you try to get around me — just a heads up. Deleting the app, disabling permissions... I see it all, and your teacher gets notified. Not worth it.")
                        .font(.system(size: 13, weight: .medium, design: .rounded))
                        .foregroundColor(.white.opacity(0.8))
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(16)
                .background(Color.cyan.opacity(0.10))
                .cornerRadius(12)
                .padding(.horizontal, 30)
                .padding(.top, -10)

                Spacer()

                // Slide to Pawse gesture
                if viewModel.isLoading {
                    ProgressView()
                        .progressViewStyle(CircularProgressViewStyle(tint: .white))
                        .scaleEffect(1.5)
                        .frame(height: sliderHeight)
                } else {
                    slideToPawseSlider
                }

                Spacer().frame(height: 50)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .websiteGradientBackground()
        .toolbar(.hidden, for: .navigationBar)
    }

    // MARK: - Slide to Pawse Slider

    private var slideToPawseSlider: some View {
        ZStack(alignment: .leading) {
            RoundedRectangle(cornerRadius: sliderHeight / 2)
                .fill(Color.white.opacity(0.1))
                .frame(width: sliderWidth, height: sliderHeight)
                .overlay(
                    RoundedRectangle(cornerRadius: sliderHeight / 2)
                        .stroke(Color.white.opacity(0.2), lineWidth: 2)
                )

            if !isCompleted {
                Text("Slide to Complete")
                    .font(.system(size: 18, weight: .semibold, design: .rounded))
                    .foregroundColor(.white.opacity(0.5))
                    .frame(width: sliderWidth)
            }

            RoundedRectangle(cornerRadius: sliderHeight / 2)
                .fill(
                    LinearGradient(
                        colors: [.blue.opacity(0.6), .purple.opacity(0.6)],
                        startPoint: .leading,
                        endPoint: .trailing
                    )
                )
                .frame(width: sliderOffset + thumbSize, height: sliderHeight)

            Circle()
                .fill(
                    LinearGradient(
                        colors: [.blue, .purple],
                        startPoint: .leading,
                        endPoint: .trailing
                    )
                )
                .frame(width: thumbSize, height: thumbSize)
                .overlay(
                    Image(systemName: isCompleted ? "checkmark" : "chevron.right")
                        .font(.system(size: 24, weight: .bold))
                        .foregroundColor(.white)
                )
                .shadow(color: .black.opacity(0.3), radius: 5, x: 0, y: 2)
                .offset(x: sliderOffset + 5)
                .gesture(
                    DragGesture()
                        .onChanged { value in
                            let maxOffset = sliderWidth - thumbSize - 10
                            let newOffset = min(max(0, value.translation.width), maxOffset)

                            if sliderOffset == 0 && newOffset > 0 {
                                lightHaptic.impactOccurred()
                            }

                            let progress = newOffset / maxOffset
                            let threshold = floor(progress * 4) / 4
                            if threshold > lastHapticThreshold {
                                lightHaptic.impactOccurred(intensity: 0.5)
                                lastHapticThreshold = threshold
                            }

                            sliderOffset = newOffset
                        }
                        .onEnded { _ in
                            let maxOffset = sliderWidth - thumbSize - 10

                            if sliderOffset > maxOffset * 0.8 {
                                successHaptic.notificationOccurred(.success)

                                // Goldie reacts
                                currentExpression = "GoldieStick"
                                speechText = "Later. Don't miss me too much."
                                bounce = true
                                DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { bounce = false }

                                withAnimation(.spring(response: 0.4, dampingFraction: 0.6)) {
                                    sliderOffset = maxOffset
                                    isCompleted = true
                                }

                                DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
                                    viewModel.advanceStep()
                                }
                            } else {
                                mediumHaptic.impactOccurred()
                                withAnimation(.spring(response: 0.4, dampingFraction: 0.6)) {
                                    sliderOffset = 0
                                    lastHapticThreshold = 0
                                }
                            }
                        }
                )
        }
        .frame(width: sliderWidth, height: sliderHeight)
    }
}

struct SetupCompleteView_Previews: PreviewProvider {
    static var previews: some View {
        SetupCompleteView(
            viewModel: SetupViewModel(
                appServices: AppServices(),
                onSetupCompleteAction: {}
            )
        )
    }
}
