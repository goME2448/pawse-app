/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file MusicAppMappingFlowView.swift
 * @description Multi-step flow for adding music apps with shield verification.
 *              Similar UX to the setup mapping flow - picker, instructions, confirmation.
 * @module Features/Settings/View
 */

import SwiftUI
import FamilyControls

// MARK: - MusicAppMappingFlowView

/// Multi-step flow for adding a music app with shield verification.
///
/// Flow:
/// 1. User taps music app from list
/// 2. FamilyActivityPicker to select the app
/// 3. Instructions to close Pawse and open the shielded app
/// 4. Success or failure result
struct MusicAppMappingFlowView: View {
    @ObservedObject var manager: MusicAppsManager
    let app: MusicAppInfo
    let onDismiss: () -> Void

    /// UUID for forcing FamilyActivityPicker refresh
    @State private var pickerId = UUID()
    /// Controls help alert presentation
    @State private var showHelpAlert = false

    var body: some View {
        ZStack {
            // Background gradient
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

            VStack(spacing: 0) {
                // Navigation header
                HStack {
                    Button {
                        manager.cancelMapping()
                        onDismiss()
                    } label: {
                        HStack(spacing: 4) {
                            Image(systemName: "xmark")
                                .font(.system(size: 16, weight: .semibold))
                        }
                        .foregroundColor(.white.opacity(0.8))
                    }

                    Spacer()

                    Text("Add \(app.displayName)")
                        .font(.system(size: 17, weight: .semibold, design: .rounded))
                        .foregroundColor(.white)

                    Spacer()

                    // Invisible spacer for centering
                    Color.clear
                        .frame(width: 24, height: 24)
                }
                .padding(.horizontal, 20)
                .padding(.top, 16)
                .padding(.bottom, 12)

                Spacer()

                // Content based on state
                Group {
                    switch manager.mappingState {
                    case .awaitingPickerSelection:
                        pickerSelectionView

                    case .awaitingShieldInteraction:
                        shieldInteractionInstructionsView

                    case .verifying:
                        verifyingView

                    case .success:
                        successView

                    case .failed:
                        failedView

                    default:
                        ProgressView()
                            .tint(.white)
                    }
                }
                .transition(.asymmetric(
                    insertion: .move(edge: .trailing).combined(with: .opacity),
                    removal: .move(edge: .leading).combined(with: .opacity)
                ))

                Spacer()
            }
        }
        .animation(.spring(response: 0.4, dampingFraction: 0.8), value: manager.mappingState)
        .onChange(of: manager.mappingState) { oldState, newState in
            // Refresh picker when returning to selection state (e.g., after retry)
            if newState == .awaitingPickerSelection(app) && oldState != .awaitingPickerSelection(app) {
                pickerId = UUID()
            }
        }
    }

    // MARK: - Picker Selection View

    private var pickerSelectionView: some View {
        VStack(spacing: 12) {
            Text("Find \(app.displayName)")
                .font(.system(size: 26, weight: .bold, design: .rounded))
                .foregroundStyle(.white)
                .padding(.top, 8)

            Text("Use the search bar to find \"\(app.displayName)\"")
                .font(.system(size: 14, weight: .medium, design: .rounded))
                .foregroundStyle(.cyan.opacity(0.9))
                .multilineTextAlignment(.center)

            // Picker
            FamilyActivityPicker(selection: $manager.pickerSelection)
                .id(pickerId)
                .background(Color.black.opacity(0.2))
                .cornerRadius(16)
                .padding(.horizontal, 20)

            // Reload button
            Button("List not showing? Tap to reload.") {
                manager.pickerSelection = FamilyActivitySelection(includeEntireCategory: false)
                pickerId = UUID()
            }
            .font(.caption)
            .tint(.yellow)

            // Continue button
            Button {
                manager.confirmPickerSelection()
            } label: {
                Text("Continue")
                    .font(.system(size: 18, weight: .bold, design: .rounded))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 16)
            }
            .buttonStyle(.borderedProminent)
            .tint(.green)
            .cornerRadius(14)
            .padding(.horizontal, 20)
            .disabled(!isSelectionValid())

            // Skip button
            Button {
                manager.cancelMapping()
                onDismiss()
            } label: {
                Text("I don't have this app")
                    .font(.system(size: 14, weight: .medium, design: .rounded))
                    .foregroundStyle(.white.opacity(0.6))
            }
            .padding(.top, 8)

            Spacer().frame(height: 16)
        }
    }

    // MARK: - Shield Interaction Instructions View

    private var shieldInteractionInstructionsView: some View {
        VStack(spacing: 20) {
            Spacer()

            // Goldie mascot
            Image("GoldieWink")
                .resizable()
                .scaledToFit()
                .frame(height: 200)

            // Success header
            HStack(spacing: 12) {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 28))
                    .foregroundColor(.green)

                Text("\(app.displayName) Selected!")
                    .font(.system(size: 26, weight: .bold, design: .rounded))
                    .foregroundStyle(.white)
            }

            Spacer().frame(height: 8)

            // Step-by-step instructions
            VStack(alignment: .leading, spacing: 14) {
                instructionStep(number: 1, text: "Close this app")
                instructionStep(number: 2, text: "Find \(app.displayName) on your phone")
                instructionStep(number: 3, text: "Tap the GREEN button on the shield", highlight: true)
            }
            .padding(18)
            .background(Color.black.opacity(0.3))
            .cornerRadius(14)
            .padding(.horizontal, 20)

            Spacer()

            // Help button
            Button {
                showHelpAlert = true
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "questionmark.circle")
                    Text("I'm stuck - help!")
                }
                .font(.system(size: 16, weight: .medium, design: .rounded))
                .foregroundStyle(.yellow)
            }

            // Cancel button
            Button {
                manager.cancelMapping()
                onDismiss()
            } label: {
                Text("Cancel")
                    .font(.system(size: 16, weight: .medium, design: .rounded))
                    .foregroundStyle(.white.opacity(0.6))
            }
            .padding(.top, 8)

            Spacer().frame(height: 24)
        }
        .alert("Need Help?", isPresented: $showHelpAlert) {
            Button("Got it!", role: .cancel) { }
        } message: {
            Text("1. Leave this app (swipe up or press the side button)\n\n2. Find \(app.displayName) on your phone - it will look greyed out\n\n3. Open it and tap the GREEN 'Confirm' button\n\n4. You'll come back here automatically!")
        }
    }

    // MARK: - Verifying View

    private var verifyingView: some View {
        VStack(spacing: 20) {
            ProgressView()
                .scaleEffect(1.5)
                .tint(.white)

            Text("Verifying...")
                .font(.system(size: 20, weight: .semibold, design: .rounded))
                .foregroundStyle(.white)
        }
    }

    // MARK: - Success View

    private var successView: some View {
        VStack(spacing: 24) {
            Spacer()

            // Success icon
            ZStack {
                Circle()
                    .fill(Color.green.opacity(0.15))
                    .frame(width: 110, height: 110)

                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 65, weight: .regular))
                    .foregroundColor(.green)
            }

            Text("Success!")
                .font(.system(size: 34, weight: .bold, design: .rounded))
                .foregroundStyle(.white)

            Text("\(app.displayName) has been added to your music apps.")
                .font(.system(size: 18, weight: .medium, design: .rounded))
                .foregroundStyle(.white.opacity(0.8))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 30)

            Spacer()

            Button {
                manager.dismissSuccess()
                onDismiss()
            } label: {
                Text("Done")
                    .font(.system(size: 18, weight: .bold, design: .rounded))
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

    // MARK: - Failed View

    private var failedView: some View {
        VStack(spacing: 0) {
            Spacer()

            // Warning icon
            ZStack {
                Circle()
                    .fill(Color.red.opacity(0.15))
                    .frame(width: 110, height: 110)

                Image(systemName: "xmark.circle.fill")
                    .font(.system(size: 65, weight: .regular))
                    .foregroundColor(.red)
            }

            Spacer().frame(height: 24)

            Text("Verification Failed")
                .font(.system(size: 34, weight: .bold, design: .rounded))
                .foregroundStyle(.white)

            Spacer().frame(height: 20)

            Text(manager.alertMessage ?? "That wasn't \(app.displayName).")
                .font(.system(size: 18, weight: .medium, design: .rounded))
                .foregroundStyle(.white.opacity(0.9))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 30)

            Spacer().frame(height: 12)

            Text("Make sure you select the correct app\nand tap the green button on the shield.")
                .font(.system(size: 15, weight: .regular, design: .rounded))
                .foregroundStyle(.white.opacity(0.7))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 30)

            Spacer()

            Button {
                manager.retryMapping()
            } label: {
                Text("Try Again")
                    .font(.system(size: 18, weight: .bold, design: .rounded))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 18)
            }
            .buttonStyle(.borderedProminent)
            .tint(.orange)
            .cornerRadius(14)
            .padding(.horizontal, 30)

            Button {
                manager.cancelMapping()
                onDismiss()
            } label: {
                Text("Cancel")
                    .font(.system(size: 16, weight: .medium, design: .rounded))
                    .foregroundStyle(.white.opacity(0.6))
            }
            .padding(.top, 16)

            Spacer().frame(height: 50)
        }
    }

    // MARK: - Helpers

    /// Helper for numbered instruction steps
    private func instructionStep(number: Int, text: String, highlight: Bool = false) -> some View {
        HStack(alignment: .top, spacing: 12) {
            // Number circle
            ZStack {
                Circle()
                    .fill(highlight ? Color.green : Color.white.opacity(0.2))
                    .frame(width: 28, height: 28)

                Text("\(number)")
                    .font(.system(size: 14, weight: .bold, design: .rounded))
                    .foregroundColor(highlight ? .white : .white.opacity(0.9))
            }

            Text(text)
                .font(.system(size: 15, weight: highlight ? .semibold : .medium, design: .rounded))
                .foregroundStyle(highlight ? .green : .white.opacity(0.9))
                .fixedSize(horizontal: false, vertical: true)

            Spacer()
        }
    }

    /// Validates picker selection - must be exactly one app
    private func isSelectionValid() -> Bool {
        return manager.pickerSelection.applicationTokens.count == 1 &&
               manager.pickerSelection.categoryTokens.isEmpty
    }
}

