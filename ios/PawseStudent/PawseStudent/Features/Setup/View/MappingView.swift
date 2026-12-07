/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file MappingView.swift
 * @description Presents current app/category to be mapped with explanation.
 *              User proceeds to picker selection after understanding the item.
 * @module Features/Setup/View
 */

import SwiftUI
import FamilyControls

// MARK: - MappingView

/// Displays current app/category item to be mapped with context.
///
/// Shows the item name and explanation to help the user understand
/// what they're about to map before proceeding to FamilyActivityPicker.
struct MappingView: View {
    @ObservedObject var viewModel: SetupViewModel

    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                Spacer()

                if let currentItem = viewModel.currentItem {
                    GoldieMascotView(
                        expression: "GoldieHappy",
                        speechText: currentItem.explanation
                    )

                    Spacer().frame(height: 16)

                    Text("Map \"\(currentItem.userPromptName)\"")
                        .font(.system(size: 34, weight: .bold, design: .rounded))
                        .foregroundStyle(.white)
                        .multilineTextAlignment(.center)
                } else {
                    ProgressView("Loading next item...")
                        .tint(.white)
                }

                Spacer()

                Button {
                    Task {
                        viewModel.validatePermissions {
                            viewModel.currentStep = .mappingItemPicker
                        }
                    }
                } label: {
                    HStack(spacing: 10) {
                        if viewModel.isLoading {
                            ProgressView()
                                .progressViewStyle(CircularProgressViewStyle(tint: .white))
                        } else {
                            Text("Next")
                            Image(systemName: "arrow.right.circle.fill")
                        }
                    }
                    .font(.system(size: 18, weight: .bold, design: .rounded))
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 18)
                }
                .buttonStyle(.borderedProminent)
                .tint(.green)
                .cornerRadius(14)
                .padding(.horizontal, 30)
                .disabled(viewModel.isLoading)

                Spacer().frame(height: 50)
            }
            .padding(.horizontal, 20)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .websiteGradientBackground()
        .toolbar(.hidden, for: .navigationBar)
        .transition(.asymmetric(
            insertion: .move(edge: .trailing).combined(with: .opacity),
            removal: .move(edge: .leading).combined(with: .opacity)
        ))
    }
}

struct CategoryMappingView_Previews: PreviewProvider {
    static func createVM() -> SetupViewModel {
        let appServices = AppServices()
        let vm = SetupViewModel(
            appServices: appServices,
            onSetupCompleteAction: { }
        )
        vm.currentStep = .mappingItemIntro
        vm.currentMappingIndex = 0
        return vm
    }

    static var previews: some View {
        MappingView(viewModel: createVM())
            .previewDisplayName("Mapping Item Intro")
    }
}
