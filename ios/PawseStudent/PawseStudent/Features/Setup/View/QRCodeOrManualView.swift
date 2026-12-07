/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file QRCodeOrManualView.swift
 * @description Interactive welcome screen featuring Goldie the golden retriever mascot.
 *              Sleeping state with animated Z's, tap-to-wake interaction, surprise→happy
 *              transition, typewriter speech bubble asking "What's your name?", QR scan,
 *              then personalized greeting using the student's first name from QR data
 *              before auto-verifying and registering.
 * @module Features/Setup/View
 */

import SwiftUI
import AVFoundation

// MARK: - Floating Z

/// An animated "Z" that floats upward and fades out, cartoon-sleep style.
/// Starts invisible, then fades in after its delay — no static Z's at launch.
private struct FloatingZ: View {
    let delay: Double
    let xOffset: CGFloat
    let yStart: CGFloat
    let fontSize: CGFloat

    @State private var animating = false
    @State private var visible = false

    var body: some View {
        Text("Z")
            .font(.system(size: fontSize, weight: .bold, design: .rounded))
            .foregroundColor(.white)
            .opacity(visible ? (animating ? 0.0 : 0.8) : 0.0)
            .offset(x: xOffset, y: yStart + (animating ? -60 : 0))
            .scaleEffect(animating ? 0.5 : 1.0)
            .onAppear {
                // Become visible only when the delay elapses, so there's no static Z
                DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
                    visible = true
                    withAnimation(
                        .easeOut(duration: 1.8)
                        .repeatForever(autoreverses: false)
                    ) {
                        animating = true
                    }
                }
            }
    }
}

// MARK: - SpeechBubbleView

/// Isolated speech bubble so typewriter mutations (every 40ms) only re-render
/// this small view — not the entire QRCodeOrManualView with all its images and particles.
private struct SpeechBubbleView: View {
    let isVisible: Bool
    let showGreeting: Bool
    let typedLine1: String
    let typedLine2: String
    let typedGreeting: String

    var body: some View {
        VStack(spacing: 0) {
            if isVisible {
                VStack(spacing: 4) {
                    VStack(spacing: 6) {
                        if showGreeting {
                            Text(typedGreeting)
                                .font(.system(size: 20, weight: .bold, design: .rounded))
                                .foregroundColor(.primary)
                                .multilineTextAlignment(.center)
                                .frame(minHeight: 24)
                        } else {
                            Text(typedLine1)
                                .font(.system(size: 20, weight: .bold, design: .rounded))
                                .foregroundColor(.primary)
                                .multilineTextAlignment(.center)
                                .frame(minHeight: 24)

                            if !typedLine2.isEmpty {
                                Text(typedLine2)
                                    .font(.system(size: 16, weight: .medium, design: .rounded))
                                    .foregroundColor(.secondary)
                                    .multilineTextAlignment(.center)
                            }
                        }
                    }
                    .padding(.horizontal, 24)
                    .padding(.vertical, 16)
                    .background(
                        RoundedRectangle(cornerRadius: 20)
                            .fill(.ultraThinMaterial)
                    )

                    BubbleTail()
                        .fill(.ultraThinMaterial)
                        .frame(width: 24, height: 12)
                }
                .transition(.opacity.combined(with: .move(edge: .top)))
            }
        }
        .frame(minHeight: 140)
        .animation(.easeIn(duration: 0.3), value: isVisible)
        .animation(.easeInOut(duration: 0.3), value: showGreeting)
    }
}

// MARK: - QRCodeOrManualView

/// Interactive welcome screen with sleeping Goldie, tap-to-wake, speech bubble
/// asking "What's your name?", QR scan, then personalized greeting before auto-verify.
struct QRCodeOrManualView: View {
    @ObservedObject var viewModel: SetupViewModel
    @State private var isShowingScanner = false
    @State private var errorMessage: String?

    // Wake-up phase states
    @State private var showTapHint = false
    @State private var goldieAwake = false
    @State private var showSurprise = false
    @State private var showHappy = false
    @State private var showAccents = false
    @State private var showBubble = false
    @State private var typedLine1 = ""
    @State private var typedLine2 = ""
    @State private var showButton = false
    @State private var hasAnimated = false

    // Post-QR greeting phase
    @State private var scannedQRData: QROnboardingData?
    @State private var showGreeting = false
    @State private var typedGreeting = ""
    @State private var showPostQRTapHint = false
    @State private var userReadyToContinue = false

    // Easter egg (only active between wake-up complete and QR scan)
    @State private var sequenceComplete = false
    @State private var currentExpression = "GoldieHappy"
    @State private var goldieBounce = false
    @State private var expressionResetTask: Task<Void, Never>?
    @State private var expressionIndex = 0

    // Tap hint pulses (separate so each animates independently)
    @State private var hintPulse = false
    @State private var postQRHintPulse = false

    private let line1Text = "Oh hey — you woke me up!"
    private let line2Text = "I'm Goldie. What's your name?"

    private let expressions = [
        "GoldieWink", "GoldieSkeptic", "GoldieSleuth",
        "GoldieNervous", "GoldieScared", "GoldieGrumpy",
        "GoldieSurprise", "GoldieSerious",
        "GoldieStick", "GoldieSleepy", "GoldieHappy"
    ]

    /// Per-expression vertical offset to keep Goldie's nose centered during transitions.
    /// Positive = shift down, negative = shift up. Tune these visually on device.
    private let noseOffsets: [String: CGFloat] = [
        "GoldieSleepyNoZ": 0,
        "GoldieSurprise":  0,
        "GoldieHappy":     0,
        "GoldieWink":      0,
        "GoldieSkeptic":   0,
        "GoldieSleuth":    0,
        "GoldieNervous":   0,
        "GoldieScared":    0,
        "GoldieGrumpy":    0,
        "GoldieSerious":   0,
        "GoldieStick":     0,
        "GoldieSleepy":    0,
    ]



    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                Spacer()

                // Speech bubble ABOVE Goldie (isolated so typewriter
                // mutations don't re-evaluate the rest of this body)
                SpeechBubbleView(
                    isVisible: showBubble,
                    showGreeting: showGreeting,
                    typedLine1: typedLine1,
                    typedLine2: typedLine2,
                    typedGreeting: typedGreeting
                )

                Spacer().frame(height: 8)

                // Goldie mascot — images offset to align on nose
                ZStack {
                    // Sleepy Goldie (NoZ version — animated Z's overlay separately)
                    Image("GoldieSleepyNoZ")
                        .resizable()
                        .scaledToFit()
                        .frame(width: 280, height: 280)
                        .offset(y: noseOffsets["GoldieSleepyNoZ"] ?? 0)
                        .opacity(goldieAwake ? 0.0 : 1.0)

                    // Floating Z's (only while sleeping)
                    if !goldieAwake {
                        ZStack {
                            FloatingZ(delay: 0.0, xOffset: 85,  yStart: 10,  fontSize: 24)
                            FloatingZ(delay: 0.6, xOffset: 110, yStart: -5,  fontSize: 18)
                            FloatingZ(delay: 1.2, xOffset: 95,  yStart: -20, fontSize: 14)
                        }
                        .offset(y: -100)
                    }

                    // Surprise expression (brief flash)
                    Image("GoldieSurprise")
                        .resizable()
                        .scaledToFit()
                        .frame(width: 280, height: 280)
                        .offset(y: noseOffsets["GoldieSurprise"] ?? 0)
                        .opacity(showSurprise ? 1.0 : 0.0)
                        .scaleEffect(showSurprise ? 1.05 : 0.8)

                    // Happy / active expression
                    Image(currentExpression)
                        .resizable()
                        .scaledToFit()
                        .frame(width: 280, height: 280)
                        .offset(y: noseOffsets[currentExpression] ?? 0)
                        .opacity(showHappy ? 1.0 : 0.0)
                        .scaleEffect(goldieBounce ? 1.1 : (showHappy ? 1.0 : 0.8))
                }
                .frame(width: 310, height: 310)
                .clipped()
                .animation(.spring(response: 0.5, dampingFraction: 0.7), value: goldieAwake)
                .animation(.spring(response: 0.3, dampingFraction: 0.6), value: showSurprise)
                .animation(.spring(response: 0.5, dampingFraction: 0.7), value: showHappy)
                .animation(.spring(response: 0.3, dampingFraction: 0.5), value: goldieBounce)
                .animation(.easeInOut(duration: 0.2), value: currentExpression)
                .onTapGesture {
                    if !goldieAwake {
                        startWakeUpSequence()
                    } else if sequenceComplete && !showGreeting {
                        handleGoldieTap()
                    }
                }

                Spacer().frame(height: 12)

                // "Tap to wake" hint (only while sleeping)
                if !goldieAwake {
                    Text("tap to wake")
                        .font(.system(size: 16, weight: .medium, design: .rounded))
                        .foregroundColor(.white)
                        .opacity(showTapHint ? (hintPulse ? 0.9 : 0.5) : 0.0)
                        .animation(.easeInOut(duration: 1.2).repeatForever(autoreverses: true), value: hintPulse)
                        .animation(.easeIn(duration: 0.5), value: showTapHint)
                }

                if let error = errorMessage {
                    Text(error)
                        .font(.system(size: 16, weight: .medium, design: .rounded))
                        .foregroundStyle(.red)
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 30)
                        .padding(.top, 8)
                }

                Spacer().frame(height: 16)

                if showGreeting {
                    // Post-QR: "tap to continue"
                    Text("tap to continue")
                        .font(.system(size: 16, weight: .medium, design: .rounded))
                        .foregroundColor(.white)
                        .opacity(showPostQRTapHint ? (postQRHintPulse ? 0.9 : 0.5) : 0.0)
                        .animation(.easeInOut(duration: 1.2).repeatForever(autoreverses: true), value: postQRHintPulse)
                        .animation(.easeIn(duration: 0.5), value: showPostQRTapHint)
                } else {
                    // Scan QR Code button
                    Button {
                        isShowingScanner = true
                    } label: {
                        HStack {
                            Image(systemName: "qrcode.viewfinder")
                                .font(.title2)
                            Text("Scan QR Code")
                                .font(.headline.bold())
                        }
                        .frame(maxWidth: .infinity)
                        .padding()
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    .tint(.green)
                    .padding(.horizontal, 40)
                    .opacity(showButton ? 1.0 : 0.0)
                    .offset(y: showButton ? 0 : 20)
                    .animation(.easeOut(duration: 0.8), value: showButton)
                }

                Spacer()
            }
            .padding(.horizontal, 30)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .contentShape(Rectangle())
        .simultaneousGesture(
            TapGesture().onEnded {
                guard showPostQRTapHint else { return }
                userReadyToContinue = true
                viewModel.advanceStep()
            }
        )
        .onChange(of: viewModel.qrRegistrationComplete) { complete in
            // Registration finished after user already tapped — auto-advance
            if complete && userReadyToContinue {
                viewModel.advanceStep()
            }
        }
        .websiteGradientBackground()
        .onAppear {
            if hasAnimated {
                skipToWakeState()
            } else {
                hasAnimated = true
                DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
                    showTapHint = true
                    hintPulse = true
                }
            }
        }
        .sheet(isPresented: $isShowingScanner) {
            QRCodeScannerSheet(onScan: handleQRScan, onCancel: {
                isShowingScanner = false
            })
        }
    }

    // MARK: - Wake-Up Sequence

    /// Triggered by tapping sleeping Goldie. Plays surprise→happy→speech→button.
    private func startWakeUpSequence() {
        showTapHint = false
        goldieAwake = true
        showSurprise = true

        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {

        }

        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
            showSurprise = false
            showHappy = true
        }

        DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) {
            showAccents = true
        }

        DispatchQueue.main.asyncAfter(deadline: .now() + 2.3) {
            showBubble = true
        }

        DispatchQueue.main.asyncAfter(deadline: .now() + 2.6) {
            startTypewriter()
        }
    }

    /// Types out intro lines, then shows the QR button.
    private func startTypewriter() {
        Task { @MainActor in
            for char in line1Text {
                typedLine1.append(char)
                try? await Task.sleep(nanoseconds: 25_000_000)
            }

            try? await Task.sleep(nanoseconds: 400_000_000)
            for char in line2Text {
                typedLine2.append(char)
                try? await Task.sleep(nanoseconds: 25_000_000)
            }

            try? await Task.sleep(nanoseconds: 400_000_000)
            showButton = true
            sequenceComplete = true
        }
    }

    /// Sets state to awake with intro text and button visible (for re-entry).
    private func skipToWakeState() {
        goldieAwake = true
        showHappy = true
        showAccents = true
        showBubble = true
        typedLine1 = line1Text
        typedLine2 = line2Text
        showButton = true
        sequenceComplete = true
        currentExpression = "GoldieHappy"
    }

    // MARK: - Post-QR Greeting

    /// Plays the personalized greeting animation after a successful QR scan.
    /// Starts verification immediately in background while the typewriter runs.
    /// Shows "tap to continue" after greeting finishes — tap advances to notifications.
    private func playGreetingAndProceed(_ qrData: QROnboardingData) {
        scannedQRData = qrData
        let firstName = qrData.student.firstName

        // Start verification immediately (runs in parallel with greeting)
        viewModel.processAndAutoVerifyQR(qrData)

        // Goldie reacts: happy expression + bounce
        currentExpression = "GoldieHappy"
        goldieBounce = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
            goldieBounce = false
        }

        // Swap bubble to greeting mode
        showGreeting = true
        showButton = false
        sequenceComplete = false

        let greetingText = "\(firstName)? Cool name. Let's do this."
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 300_000_000)

            // Typewriter the greeting
            for char in greetingText {
                typedGreeting.append(char)
                try? await Task.sleep(nanoseconds: 25_000_000)
            }

            // Settle to happy
            try? await Task.sleep(nanoseconds: 500_000_000)
            currentExpression = "GoldieHappy"

            // Show "tap to continue" after greeting
            try? await Task.sleep(nanoseconds: 800_000_000)
            showPostQRTapHint = true
            postQRHintPulse = true
        }
    }

    // MARK: - Easter Egg

    /// Cycles Goldie through expressions with a bounce animation on tap.
    private func handleGoldieTap() {
        expressionResetTask?.cancel()

        currentExpression = expressions[expressionIndex % expressions.count]
        expressionIndex += 1

        goldieBounce = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) {
            goldieBounce = false
        }

        expressionResetTask = Task { @MainActor in
            try? await Task.sleep(nanoseconds: 3_000_000_000)
            if !Task.isCancelled {
                currentExpression = "GoldieHappy"
                expressionIndex = 0
            }
        }
    }

    // MARK: - QR Handling

    private func handleQRScan(_ code: String) {
        isShowingScanner = false

        print("QR Code Scanned: \(code)")

        // Try to parse as universal link URL first
        if let url = URL(string: code) {
            print("Parsed as URL: \(url)")
            if let qrData = QROnboardingData.extractFromURL(url) {
                print("Successfully extracted QR data")
                playGreetingAndProceed(qrData)
                return
            } else {
                print("Failed to extract data from URL")
            }
        } else {
            print("Not a valid URL, trying direct base64 decode")
        }

        // Try direct base64 decode
        if let qrData = QROnboardingData.decode(from: code) {
            print("Successfully decoded as base64")
            playGreetingAndProceed(qrData)
        } else {
            print("Failed to decode QR code")
            errorMessage = "Invalid QR code. Please scan the code from your teacher."
        }
    }
}

struct QRCodeOrManualView_Previews: PreviewProvider {
    static var previews: some View {
        QRCodeOrManualView(viewModel: SetupViewModel(appServices: AppServices(), onSetupCompleteAction: {}))
    }
}
