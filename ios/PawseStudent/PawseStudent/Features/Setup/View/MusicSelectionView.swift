/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file MusicSelectionView.swift
 * @description Optional music app selection (up to 3) for study time allowances.
 *              Selected apps may be permitted during certain class periods.
 * @module Features/Setup/View
 */

import SwiftUI

// MARK: - MusicSelectionView

/// Optional music app selection for study time allowances.
///
/// Students can select up to 3 music apps that may be permitted during
/// certain class periods (at school discretion). Selection is optional.
struct MusicSelectionView: View {
    @ObservedObject var viewModel: SetupViewModel
    /// Maximum number of music apps that can be selected
    private let selectionLimit = 3

    /// Snapshot of the music app list taken on appear. processMusicAppSelection()
    /// mutates itemsToMap (which drives musicAppsToChooseFrom), so without a
    /// snapshot the ForEach list collapses while the rest of the view lingers.
    @State private var displayedApps: [MappableItem] = []
    @State private var didSubmit = false

    var body: some View {
        VStack(spacing: 0) {
            Spacer()

            GoldieMascotView(
                expression: "GoldieSleuth",
                speechText: "What do you listen to?\nChoose wisely...",
                size: 180
            )
            .zIndex(1)

            // Explanation box
            VStack(spacing: 4) {
                Text("Pick up to \(selectionLimit) music apps — your school may allow them during study time.")
                    .font(.system(size: 15, weight: .medium, design: .rounded))
                    .foregroundStyle(.white.opacity(0.9))
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(14)
            .frame(maxWidth: .infinity)
            .background(Color.cyan.opacity(0.12))
            .cornerRadius(12)
            .padding(.horizontal, 25)
            .padding(.top, -10)

            Spacer().frame(height: 16)

            ScrollView(showsIndicators: true) {
                VStack {
                    ForEach(displayedApps) { appItem in
                        musicAppRow(for: appItem)
                    }
                }
            }
            .background(Color.black.opacity(0.2))
            .cornerRadius(15)


            if viewModel.selectedMusicAppKeys.isEmpty {
                HStack(spacing: 12) {
                    Image(systemName: "info.bubble.fill")
                        .font(.system(size: 16))
                        .foregroundColor(.orange)

                    Text("You can always add music apps in Settings later!")
                        .font(.system(size: 14, weight: .semibold, design: .rounded))
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(14)
                .background(Color.orange.opacity(0.15))
                .cornerRadius(10)
                .padding(.horizontal, 25)
            }

            Spacer().frame(height: 20)

            Button {
                didSubmit = true
                viewModel.processMusicAppSelection()
            } label: {
                HStack(spacing: 10) {
                    Text(viewModel.selectedMusicAppKeys.isEmpty ? "Skip Music Apps" : "Continue with \(viewModel.selectedMusicAppKeys.count) App(s)")
                    Image(systemName: viewModel.selectedMusicAppKeys.isEmpty ? "arrow.right.circle" : "checkmark.circle.fill")
                }
                .font(.system(size: 18, weight: .bold, design: .rounded))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 18)
            }
            .buttonStyle(.borderedProminent)
            .tint(viewModel.selectedMusicAppKeys.isEmpty ? .gray : .green)
            .cornerRadius(14)
            .padding(.horizontal, 30)
            .disabled(didSubmit)

            Spacer().frame(height: 50)
        }
        .padding(.horizontal, 20)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background {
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
        }
        .toolbar(.hidden, for: .navigationBar)
        .onAppear {
            if displayedApps.isEmpty {
                displayedApps = viewModel.musicAppsToChooseFrom
            }
        }
    }
    
    @ViewBuilder
    private func musicAppRow(for item: MappableItem) -> some View {
        let isSelected = viewModel.selectedMusicAppKeys.contains(item.key)
        let limitReached = viewModel.selectedMusicAppKeys.count >= selectionLimit && !isSelected
        
        Button(action: {
            toggleSelection(for: item.key)
        }) {
            HStack {
                Image(systemName: isSelected ? "checkmark.circle.fill" : "circle")
                    .font(.title2)
                    .foregroundStyle(isSelected ? .green : .gray)
                
                Text(item.userPromptName)
                    .font(.system(size: 20, weight: .medium, design: .rounded))
                    .foregroundStyle(.white)
                
                Spacer()
            }
            .padding()
            .contentShape(Rectangle())
        }
        .disabled(limitReached)
        .opacity(limitReached ? 0.5 : 1.0)
    }
    
    private func toggleSelection(for key: String) {
        if viewModel.selectedMusicAppKeys.contains(key) {
            viewModel.selectedMusicAppKeys.remove(key)
        } else {
            guard viewModel.selectedMusicAppKeys.count < selectionLimit else { return }
            viewModel.selectedMusicAppKeys.insert(key)
        }
    }
}
struct MusicSelectionView_Previews: PreviewProvider {

    /// Helper to create a ViewModel for previewing different states.
    static func createPreviewVM(selectedKeys: Set<String> = []) -> SetupViewModel {
        let appServices = AppServices()
        let vm = SetupViewModel(
            appServices: appServices,
            onSetupCompleteAction: {}
        )
        vm.currentStep = .musicAppSelection
        vm.selectedMusicAppKeys = selectedKeys
        return vm
    }

    static var previews: some View {
        Group {
            // 1. Preview for the initial state with no apps selected.
            MusicSelectionView(viewModel: createPreviewVM())
                .previewDisplayName("Initial State (0 Selected)")

            // 2. Preview with one app selected to see the checkmark and button text change.
            MusicSelectionView(viewModel: createPreviewVM(selectedKeys: ["Spotify"]))
                .previewDisplayName("1 App Selected")

            // 3. Preview when the selection limit is reached to see other options disabled.
            MusicSelectionView(viewModel: createPreviewVM(selectedKeys: ["Spotify", "Apple Music", "Pandora"]))
                .previewDisplayName("Limit Reached (3 Selected)")
        }
    }
}
