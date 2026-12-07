/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file GoldieComponents.swift
 * @description Shared reusable Goldie mascot components for onboarding screens.
 *              Includes floating particles, speech bubble tail,
 *              and the GoldieMascotView used across permission and setup screens.
 * @module Features/Setup/View/Components
 */

import SwiftUI

// MARK: - Speech Bubble Triangle

/// Triangle tail for the speech bubble pointing downward toward Goldie.
struct BubbleTail: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.midX - 10, y: rect.minY))
        path.addLine(to: CGPoint(x: rect.midX, y: rect.maxY))
        path.addLine(to: CGPoint(x: rect.midX + 10, y: rect.minY))
        path.closeSubpath()
        return path
    }
}

// MARK: - GoldieMascotView

/// Goldie mascot with speech bubble for permission and setup screens.
///
/// Displays Goldie at the specified size with a speech bubble above
/// and support for expression changes, bounce animations, and an optional
/// typewriter effect that reveals text character-by-character.
struct GoldieMascotView: View {
    /// Current Goldie expression image name
    var expression: String
    /// Text displayed in the speech bubble
    var speechText: String
    /// Size of the Goldie image
    var size: CGFloat = 160
    /// Whether to show the speech bubble
    var showBubble: Bool = true
    /// Trigger bounce animation
    var bounce: Bool = false
    /// Enable typewriter effect on speech text (25ms per character)
    var typewriter: Bool = false

    var body: some View {
        VStack(spacing: 0) {
            // Speech bubble
            if showBubble {
                VStack(spacing: 0) {
                    if typewriter {
                        TypewriterText(fullText: speechText)
                    } else {
                        Text(speechText)
                            .font(.system(size: 17, weight: .bold, design: .rounded))
                            .foregroundColor(.primary)
                            .multilineTextAlignment(.center)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 12)
                .background(
                    RoundedRectangle(cornerRadius: 16)
                        .fill(.ultraThinMaterial)
                )
                .overlay(alignment: .bottom) {
                    BubbleTail()
                        .fill(.ultraThinMaterial)
                        .frame(width: 20, height: 10)
                        .offset(y: 10)
                }
                .transition(.opacity)
            }

            Spacer().frame(height: 6)

            Image(expression)
                .resizable()
                .scaledToFit()
                .frame(width: size, height: size)
                .scaleEffect(bounce ? 1.15 : 1.0)
                .animation(.spring(response: 0.3, dampingFraction: 0.5), value: bounce)
        }
        .animation(.easeInOut(duration: 0.3), value: expression)
    }
}

// MARK: - Typewriter Text

/// Reveals text character-by-character with a 25ms delay.
/// Isolated as its own view so the per-character state mutations only re-render
/// this text, not the entire parent view hierarchy.
struct TypewriterText: View {
    let fullText: String

    @State private var displayedText: String = ""
    @State private var taskId = UUID()

    var body: some View {
        Text(displayedText)
            .font(.system(size: 17, weight: .bold, design: .rounded))
            .foregroundColor(.primary)
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .onChange(of: fullText) { _, newText in
                // Reset and re-type when text changes (e.g., permission granted → celebration text)
                taskId = UUID()
                displayedText = ""
                startTyping(newText, id: taskId)
            }
            .onAppear {
                startTyping(fullText, id: taskId)
            }
    }

    private func startTyping(_ text: String, id: UUID) {
        Task { @MainActor in
            for char in text {
                guard id == taskId else { return }
                displayedText.append(char)
                try? await Task.sleep(nanoseconds: 25_000_000)
            }
        }
    }
}

