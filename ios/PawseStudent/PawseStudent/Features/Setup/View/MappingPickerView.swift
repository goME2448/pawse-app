/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file MappingPickerView.swift
 * @description FamilyActivityPicker integration for app/category selection.
 *              Handles picker selection, shield application, and verification.
 * @module Features/Setup/View
 */

import SwiftUI
import FamilyControls

// MARK: - MappingPickerView

/// FamilyActivityPicker integration for shield verification mapping.
///
/// Manages the multi-state mapping flow: picker selection, shield application,
/// user interaction with shielded app, and verification of correct mapping.
/// Uses pickerId to force picker refresh when needed.
struct MappingPickerView: View {
    @ObservedObject var viewModel: SetupViewModel
    /// UUID for forcing FamilyActivityPicker refresh
    @State private var pickerId = UUID()
    /// Controls help alert presentation
    @State private var showHelpAlert = false
    /// Whether the student has attempted to open the App Store (enables escape hatch)
    @State private var hasAttemptedAppStore = false

    var body: some View {
        VStack() {
            if viewModel.mappingProgressState == .awaitingPickerSelection {
                Spacer()
                Spacer()
            }

            Group {
                switch viewModel.mappingProgressState {

                case .awaitingPickerSelection:
                    pickerSelectionView

                case .emptyCategoryDetected:
                    emptyCategoryView

                case .awaitingShieldInteraction:
                    shieldInteractionInstructionsView

                case .shieldInteractionFailed:
                    shieldInteractionFailedView

                case .processingShieldOutcome:
                    ProgressView("Checking your selection...")
                        .tint(.white)
                        .padding(50)

                default:
                    Text("Loading...")
                        .foregroundStyle(.white)
                }
            }
            .id(viewModel.mappingProgressState)
            .transition(.asymmetric(insertion: .move(edge: .trailing), removal: .move(edge: .leading)))

            Spacer()
        }
        .padding(.horizontal, 25)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onChange(of: viewModel.mappingProgressState) { newState in
            if newState == .awaitingPickerSelection {
                hasAttemptedAppStore = false
                pickerId = UUID()
            }
        }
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
        .alert("Mapping Info", isPresented: Binding(
            get: { viewModel.mappingAlertMessage != nil },
            set: { if !$0 { viewModel.mappingAlertMessage = nil } }
        )) {
            Button("OK", role: .cancel) { }
        } message: {
            Text(viewModel.mappingAlertMessage ?? "")
        }
        .animation(.spring(response: 0.4, dampingFraction: 0.8), value: viewModel.mappingProgressState)
    }
    
    // MARK: - PickerSelection
    private var pickerSelectionView: some View {
        VStack(spacing: 8) {
            // Simple header
            if let currentItem = viewModel.currentItem {
                Text("Select \(currentItem.userPromptName)")
                    .font(.system(size: 26, weight: .bold, design: .rounded))
                    .foregroundStyle(.white)
                    .padding(.top, 16)

                // Contextual help text based on item type
                if currentItem.type == .category {
                    Text("Find it in the list and tap to select")
                        .font(.system(size: 14, weight: .medium, design: .rounded))
                        .foregroundStyle(.cyan.opacity(0.9))
                        .multilineTextAlignment(.center)
                } else {
                    Text("Use the search bar to find it")
                        .font(.system(size: 14, weight: .medium, design: .rounded))
                        .foregroundStyle(.cyan.opacity(0.9))
                        .multilineTextAlignment(.center)
                }
            }

            // Picker
            FamilyActivityPicker(selection: $viewModel.pickerSelection)
                .id(pickerId)
                .background(Color.black.opacity(0.2))
                .cornerRadius(16)

            retryButton

            // Confirm button — no auth re-check here; permission was verified
            // before entering mapping. Avoids a daemon round-trip per cycle.
            Button {
                viewModel.confirmPickerSelection()
            } label: {
                Text("Continue")
                    .font(.system(size: 18, weight: .bold, design: .rounded))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 16)
            }
            .buttonStyle(.borderedProminent)
            .tint(.green)
            .cornerRadius(14)
            .disabled(!isSelectionValid())

            // Skip button - only for music apps (not system apps like Safari/Messages)
            if let currentItem = viewModel.currentItem,
               viewModel.musicAppsToChooseFrom.contains(where: { $0.key == currentItem.key }) {
                Button {
                    viewModel.skipCurrentAppMapping()
                } label: {
                    Text("I don't have this app")
                        .font(.system(size: 14, weight: .medium, design: .rounded))
                        .foregroundStyle(.white.opacity(0.6))
                }
                .padding(.top, 8)
            }

            Spacer().frame(height: 16)
        }
    }
    
    // MARK: - Instructions

    private static let shieldInteractionPhrases = [
        "Now go open it.\nI'll be right here.",
        "Go ahead and find it.\nI dare you.",
        "Go find it and tap it.\nI'll wait.",
        "Alright, go tap on it.\nTake your time. Or don't.",
        "Head out and open it.\nNo rush — I'm patient.",
        "Go give it a tap.\nDon't keep me waiting.",
    ]

    private var shieldInteractionInstructionsView: some View {
        GeometryReader { geo in
            ScrollView(showsIndicators: false) {
                VStack(spacing: 0) {
                    GoldieMascotView(
                        expression: "GoldieWink",
                        speechText: Self.shieldInteractionPhrases.randomElement()!,
                        size: 180
                    )
                    .zIndex(1)

                    // For categories, show selected name + apps that will be shielded
                    if let currentItem = viewModel.currentItem,
                       currentItem.type == .category,
                       let selection = viewModel.confirmedSelectionForShielding {
                        let allTokens = Array(selection.applicationTokens)
                        let maxVisible = 15
                        let visibleTokens = Array(allTokens.prefix(maxVisible))
                        let overflowCount = allTokens.count - visibleTokens.count

                        VStack(spacing: 8) {
                            HStack(spacing: 8) {
                                Image(systemName: "checkmark.circle.fill")
                                    .font(.system(size: 18))
                                    .foregroundColor(.green)
                                Text(currentItem.userPromptName)
                                    .font(.system(size: 17, weight: .bold, design: .rounded))
                                    .foregroundStyle(.white)
                            }

                            Text("Open any of these greyed-out apps:")
                                .font(.system(size: 14, weight: .medium, design: .rounded))
                                .foregroundStyle(.white.opacity(0.7))

                            // Derive icon scale from actual cell width so icons fill
                            // cells on large phones and shrink proportionally on smaller
                            // ones (e.g. SE2). .clipped() prevents any residual overflow.
                            let gridPadding: CGFloat = 36 // VStack .padding(10)×2 + grid .padding(8)×2
                            let totalSpacing: CGFloat = 16 // 4 gaps × 4pt between 5 columns
                            let cellWidth = (geo.size.width - gridPadding - totalSpacing) / 5
                            let iconScale = min(1.5, cellWidth / 40)

                            let columns = Array(repeating: GridItem(.flexible(), spacing: 4), count: 5)

                            LazyVGrid(columns: columns, spacing: 4) {
                                ForEach(visibleTokens, id: \.self) { appToken in
                                    Label(appToken)
                                        .labelStyle(.iconOnly)
                                        .scaleEffect(iconScale)
                                        .frame(maxWidth: .infinity)
                                        .aspectRatio(1, contentMode: .fit)
                                        .clipped()
                                }
                            }
                            .padding(8)

                            if overflowCount > 0 {
                                Text("+\(overflowCount) more")
                                    .font(.system(size: 13, weight: .semibold, design: .rounded))
                                    .foregroundStyle(.white.opacity(0.5))
                            }
                        }
                        .padding(10)
                        .background(Color.white.opacity(0.08))
                        .cornerRadius(14)
                        .padding(.top, -10)
                    }

                    // For individual apps, show the app icon + name
                    if let currentItem = viewModel.currentItem,
                       currentItem.type != .category,
                       let selection = viewModel.confirmedSelectionForShielding,
                       let appToken = selection.applicationTokens.first {
                        HStack(spacing: 14) {
                            Label(appToken)
                                .labelStyle(.iconOnly)
                                .scaleEffect(1.5)
                                .frame(width: 40, height: 40)

                            Text(currentItem.userPromptName)
                                .font(.system(size: 17, weight: .semibold, design: .rounded))
                                .foregroundStyle(.white)

                            Spacer()

                            Image(systemName: "checkmark.circle.fill")
                                .font(.system(size: 20))
                                .foregroundColor(.green)
                        }
                        .padding(.horizontal, 16)
                        .padding(.vertical, 12)
                        .background(Color.white.opacity(0.08))
                        .cornerRadius(14)
                        .padding(.top, -10)
                    }

                    // Step-by-step instructions
                    VStack(alignment: .leading, spacing: 12) {
                        instructionStep(number: 1, text: "Leave Pawse")
                        instructionStep(number: 2, text: viewModel.currentItem?.type == .category
                            ? "Open any greyed-out app"
                            : "Open \(viewModel.currentItem?.userPromptName ?? "the app")")
                        instructionStep(number: 3, text: "Tap the button on the shield", highlight: true)
                        instructionStep(number: 4, text: "Come back here")
                    }
                    .padding(16)
                    .background(Color.black.opacity(0.3))
                    .cornerRadius(14)
                    .padding(.top, 14)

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
                    .padding(.top, 14)
                    .padding(.bottom, 24)
                }
                .frame(minHeight: geo.size.height)
            }
        }
        .alert("Need Help?", isPresented: $showHelpAlert) {
            Button("Retry This Step") {
                viewModel.retryVerification()
            }
            Button("Got it!", role: .cancel) { }
        } message: {
            Text(helpAlertMessage)
        }
    }

    /// Context-aware help message
    private var helpAlertMessage: String {
        if let currentItem = viewModel.currentItem, currentItem.type == .category {
            return "1. Leave this app (swipe up or press the side button)\n\n2. Look for any app that appears greyed out - these are the apps in the \(currentItem.userPromptName) category\n\n3. Open one of those greyed-out apps\n\n4. Tap the button on the shield\n\n5. Come back to Pawse!\n\nIf no apps appear greyed out, tap \"Retry This Step\" to start over."
        } else {
            return "1. Leave this app (swipe up or press the side button)\n\n2. Find \(viewModel.currentItem?.userPromptName ?? "the app") on your phone - it will look greyed out\n\n3. Open it and tap the button on the shield\n\n4. Come back to Pawse!\n\nIf the app doesn't appear greyed out, tap \"Retry This Step\" to start over."
        }
    }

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

    private var retryButton: some View {
        Button("List not showing? Tap to reload.") {
            // Clear selection and refresh picker
            viewModel.pickerSelection = FamilyActivitySelection(includeEntireCategory: true)
            pickerId = UUID()
        }
        .font(.caption)
        .tint(.yellow)
    }
    
    private func isSelectionValid() -> Bool {
        guard let itemType = viewModel.currentItem?.type else { return false }
        
        if itemType == .category {
            return viewModel.pickerSelection.categoryTokens.count == 1
        } else {
            return viewModel.pickerSelection.applicationTokens.count == 1 && viewModel.pickerSelection.categoryTokens.isEmpty
        }
    }
    
    // MARK: - Empty Category

    /// App Store search terms per category for targeted results.
    private static let categorySearchTerms: [String: String] = [
        "Social": "social media",
        "Games": "free games",
        "Entertainment": "streaming",
        "Creativity": "creative tools",
        "Education": "education",
        "Information & Reading": "news reading",
        "Productivity & Finance": "productivity",
        "Shopping & Food": "shopping food delivery",
        "Utilities": "utilities",
    ]

    private var emptyCategoryView: some View {
        let categoryKey = viewModel.currentItem?.key ?? ""
        let categoryName = viewModel.currentItem?.userPromptName ?? ""
        let searchTerm = Self.categorySearchTerms[categoryKey] ?? categoryName

        return VStack(spacing: 0) {
            Spacer()

            GoldieMascotView(
                expression: "GoldieNervous",
                speechText: "Hmm, I don't see any\n\(categoryName) apps.",
                size: 180
            )

            Spacer().frame(height: 16)

            Text("No Apps Found")
                .font(.system(size: 34, weight: .bold, design: .rounded))
                .foregroundStyle(.white)

            Spacer().frame(height: 16)

            Text("Install any free \(categoryName) app, then come back.")
                .font(.system(size: 17, weight: .medium, design: .rounded))
                .foregroundStyle(.white.opacity(0.9))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 20)

            Spacer()

            if hasAttemptedAppStore {
                // After returning from App Store — show both options
                Button {
                    viewModel.retryEmptyCategoryWithInstall()
                } label: {
                    Text("I'm Back")
                        .font(.system(size: 18, weight: .bold, design: .rounded))
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 18)
                }
                .buttonStyle(.borderedProminent)
                .tint(.green)
                .cornerRadius(14)
                .padding(.horizontal, 30)

                Spacer().frame(height: 12)

                Button {
                    viewModel.acceptEmptyCategoryMapping()
                } label: {
                    Text("I don't have access to the App Store")
                        .font(.system(size: 15, weight: .medium, design: .rounded))
                        .foregroundStyle(.white.opacity(0.6))
                }
            } else {
                // First visit — open App Store to a relevant search
                Button {
                    hasAttemptedAppStore = true
                    let encoded = searchTerm.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
                    if let url = URL(string: "itms-apps://apps.apple.com/search?term=\(encoded)") {
                        UIApplication.shared.open(url)
                    }
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "arrow.up.forward.app")
                        Text("Open the App Store")
                    }
                    .font(.system(size: 18, weight: .bold, design: .rounded))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 18)
                }
                .buttonStyle(.borderedProminent)
                .tint(.blue)
                .cornerRadius(14)
                .padding(.horizontal, 30)
            }

            Spacer().frame(height: 50)
        }
    }

    // MARK: - Failed
    private var shieldInteractionFailedView: some View {
        VStack(spacing: 0) {
            Spacer()

            GoldieMascotView(
                expression: "GoldieSkeptic",
                speechText: "Wrong one. Want to try that again?"
            )

            Spacer().frame(height: 16)

            Text("Wrong Selection")
                .font(.system(size: 34, weight: .bold, design: .rounded))
                .foregroundStyle(.white)

            Spacer().frame(height: 20)

            Text("That wasn't \(viewModel.currentItem?.userPromptName ?? "the right one").")
                .font(.system(size: 18, weight: .medium, design: .rounded))
                .foregroundStyle(.white.opacity(0.9))
                .multilineTextAlignment(.center)

            Spacer().frame(height: 12)

            Text("There's no way around this step.\nYou must select the correct one to continue.")
                .font(.system(size: 15, weight: .regular, design: .rounded))
                .foregroundStyle(.white.opacity(0.7))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 30)

            Spacer()

            // Single retry — always goes back to picker for a fresh selection
            Button {
                viewModel.rePickCurrentItem()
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

            Spacer().frame(height: 50)
        }
    }
}

// MARK: - Previews
struct MappingPickerView_Previews: PreviewProvider {

    static func createPreviewVM(state: MappingProgressState, itemIndex: Int = 0) -> SetupViewModel {
        let appServices = AppServices()
        let vm = SetupViewModel(
            appServices: appServices,
            onSetupCompleteAction: {}
        )
        
        vm.currentStep = .mappingItemPicker
        vm.currentMappingIndex = itemIndex
        vm.mappingProgressState = state
        
        if state == .awaitingShieldInteraction {
            vm.mappingAlertMessage = "Now, please open a shielded app, tap the Confirm button, and then return here!"
        }
        
        return vm
    }

    static var previews: some View {
        MappingPickerView(viewModel: createPreviewVM(state: .awaitingPickerSelection, itemIndex: 0))
            .previewDisplayName("1. Awaiting Picker Selection")
        
        MappingPickerView(viewModel: createPreviewVM(state: .awaitingShieldInteraction, itemIndex: 0))
            .previewDisplayName("2. Awaiting Shield Interaction")
        
        MappingPickerView(viewModel: createPreviewVM(state: .shieldInteractionFailed, itemIndex: 0))
            .previewDisplayName("3. Shield Interaction Failed")
    }
}
