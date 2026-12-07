/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file MusicAppsSettingsView.swift
 * @description View for managing music app mappings from Settings.
 *              Shows mapped music apps and allows adding new ones.
 * @module Features/Settings/View
 */

import SwiftUI
import FamilyControls

// MARK: - MusicAppsSettingsView

/// View for managing music app mappings after initial setup.
///
/// Shows:
/// - List of currently mapped music apps
/// - Button to add new music apps (if unmapped apps exist)
/// - Multi-step flow for adding with FamilyActivityPicker and shield verification
struct MusicAppsSettingsView: View {
    /// Manager handling music app mappings
    @ObservedObject var manager: MusicAppsManager

    /// Dismiss action for navigation
    @Environment(\.dismiss) private var dismiss

    /// Whether the add music app sheet is shown (for selecting which app to add)
    @State private var showingAddSheet = false

    /// The selected app to add - triggers fullscreen mapping flow
    @State private var selectedAppToAdd: MusicAppInfo? = nil

    /// Whether the fullscreen mapping flow is shown
    @State private var showingMappingFlow = false

    /// Whether Entertainment category is currently restricted (computed on appear/refresh)
    @State private var isRestricted = false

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

            ScrollView {
                VStack(spacing: 24) {
                    // Header
                    VStack(spacing: 8) {
                        Image(systemName: "music.note.list")
                            .font(.system(size: 50, weight: .light))
                            .foregroundStyle(.purple)

                        Text("Music Apps")
                            .font(.system(size: 28, weight: .bold, design: .rounded))
                            .foregroundColor(.white)

                        Text("Manage your music apps for allowed listening during class")
                            .font(.system(size: 14, weight: .medium, design: .rounded))
                            .foregroundColor(.white.opacity(0.7))
                            .multilineTextAlignment(.center)
                            .padding(.horizontal, 20)
                    }
                    .padding(.top, 20)

                    // Mapped music apps section
                    VStack(alignment: .leading, spacing: 16) {
                        Text("Your Music Apps")
                            .font(.system(size: 14, weight: .semibold, design: .rounded))
                            .foregroundColor(.white.opacity(0.6))
                            .textCase(.uppercase)

                        if manager.mappedMusicApps.isEmpty {
                            HStack(spacing: 12) {
                                Image(systemName: "music.note")
                                    .font(.title2)
                                    .foregroundColor(.gray)

                                Text("No music apps mapped yet")
                                    .font(.system(size: 16, weight: .medium, design: .rounded))
                                    .foregroundColor(.white.opacity(0.6))
                            }
                            .padding(.vertical, 16)
                        } else {
                            VStack(spacing: 0) {
                                ForEach(Array(manager.mappedMusicApps.enumerated()), id: \.element.key) { index, app in
                                    musicAppRow(app)

                                    if index < manager.mappedMusicApps.count - 1 {
                                        Divider()
                                            .background(Color.white.opacity(0.2))
                                    }
                                }
                            }
                        }
                    }
                    .padding(20)
                    .background(Color.black.opacity(0.25))
                    .cornerRadius(16)
                    .padding(.horizontal, 20)

                    // Add music app button
                    if manager.canAddMoreMusicApps {
                        VStack(spacing: 12) {
                            Button {
                                showingAddSheet = true
                            } label: {
                                HStack(spacing: 10) {
                                    Image(systemName: "plus.circle.fill")
                                    Text("Add Music App")
                                }
                                .font(.system(size: 18, weight: .bold, design: .rounded))
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 16)
                            }
                            .buttonStyle(.borderedProminent)
                            .tint(isRestricted ? .gray : .purple)
                            .cornerRadius(14)
                            .disabled(isRestricted)

                            // Show restriction notice when disabled
                            if isRestricted {
                                HStack(spacing: 8) {
                                    Image(systemName: "clock.fill")
                                        .font(.system(size: 14))
                                        .foregroundColor(.orange)

                                    Text("Available during unshielded periods")
                                        .font(.system(size: 13, weight: .medium, design: .rounded))
                                        .foregroundColor(.white.opacity(0.7))
                                }
                                .padding(.horizontal, 8)
                            }
                        }
                        .padding(.horizontal, 20)
                    }

                    // Info box
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(spacing: 8) {
                            Image(systemName: "info.circle.fill")
                                .foregroundColor(.cyan)
                            Text("How it works")
                                .font(.system(size: 14, weight: .bold, design: .rounded))
                                .foregroundColor(.white)
                        }

                        Text("When a teacher allows music during class, only your mapped music apps will be accessible. Add your music apps here so they work during allowed times.")
                            .font(.system(size: 13, weight: .medium, design: .rounded))
                            .foregroundColor(.white.opacity(0.7))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(16)
                    .background(Color.cyan.opacity(0.12))
                    .cornerRadius(12)
                    .padding(.horizontal, 20)

                    Spacer(minLength: 30)
                }
            }
        }
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .navigationBarLeading) {
                Button("Done") {
                    dismiss()
                }
                .foregroundColor(.white)
            }
        }
        .sheet(isPresented: $showingAddSheet) {
            AddMusicAppSheet(
                manager: manager,
                onSelectApp: { app in
                    selectedAppToAdd = app
                    showingAddSheet = false
                    // Start the mapping process and show fullscreen flow
                    manager.startAddingMusicApp(app)
                    showingMappingFlow = true
                },
                onCancel: {
                    showingAddSheet = false
                }
            )
        }
        .fullScreenCover(isPresented: $showingMappingFlow) {
            if let app = selectedAppToAdd {
                MusicAppMappingFlowView(
                    manager: manager,
                    app: app,
                    onDismiss: {
                        showingMappingFlow = false
                        selectedAppToAdd = nil
                        manager.refresh()
                    }
                )
            }
        }
        .onAppear {
            manager.refresh()
            isRestricted = isEntertainmentCurrentlyRestricted()
        }
        .onReceive(NotificationCenter.default.publisher(for: .policyDidUpdate)) { _ in
            // Refresh restriction state when policy updates
            isRestricted = isEntertainmentCurrentlyRestricted()
        }
    }

    /// Creates a row for a mapped music app.
    @ViewBuilder
    private func musicAppRow(_ app: MusicAppInfo) -> some View {
        HStack(spacing: 12) {
            Image(systemName: "checkmark.circle.fill")
                .font(.title2)
                .foregroundColor(.green)

            Text(app.displayName)
                .font(.system(size: 16, weight: .semibold, design: .rounded))
                .foregroundColor(.white)

            Spacer()

            Text("Mapped")
                .font(.system(size: 13, weight: .medium, design: .rounded))
                .foregroundColor(.green.opacity(0.8))
        }
        .padding(.vertical, 12)
    }

    // MARK: - Restriction Check

    /// Checks if Entertainment category is currently blocked.
    ///
    /// Returns `true` if the user is in a restricted period where Entertainment
    /// is blocked, meaning the verification shield flow won't work properly.
    private func isEntertainmentCurrentlyRestricted() -> Bool {
        guard let userDefaults = UserDefaults.appGroup,
              let data = userDefaults.data(forKey: AppGroupConstants.scheduledPoliciesKey),
              let response = try? JSONDecoder().decode(ScheduledPolicyResponse.self, from: data),
              let timezone = response.schoolHours.timezoneObject else {
            // Can't determine - allow the attempt
            return false
        }

        // If bypass is active (emergency, no school, allow_all exception), not restricted
        if response.shouldBypassAllRestrictions {
            return false
        }

        let now = Date()

        // Find current period
        guard let currentPolicy = response.scheduledPolicies.first(where: { policy in
            guard let start = policy.startDate(on: response.date, timezone: timezone),
                  let end = policy.endDate(on: response.date, timezone: timezone) else {
                return false
            }
            return start <= now && end > now
        }) else {
            // Not in any period - not restricted
            return false
        }

        // Check if this period is restricted and has Entertainment blocked
        guard currentPolicy.isRestricted, let rules = currentPolicy.finalRules else {
            return false
        }

        // Check if Entertainment category is in the blocked list
        return rules.block.categoryKeys.contains("Entertainment")
    }
}

// MARK: - AddMusicAppSheet

/// Sheet for selecting which music app to add.
/// Shows all music apps - mapped ones are grayed out with checkmark, unmapped ones are tappable.
struct AddMusicAppSheet: View {
    @ObservedObject var manager: MusicAppsManager
    let onSelectApp: (MusicAppInfo) -> Void
    let onCancel: () -> Void

    var body: some View {
        NavigationView {
            ZStack {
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

                VStack(spacing: 20) {
                    Text("Select a music app to add")
                        .font(.system(size: 18, weight: .medium, design: .rounded))
                        .foregroundColor(.white.opacity(0.8))
                        .padding(.top, 20)

                    ScrollView {
                        VStack(spacing: 0) {
                            // Show ALL music apps, with mapped ones grayed out
                            ForEach(Array(MusicAppsManager.allMusicApps.enumerated()), id: \.element.key) { index, app in
                                let isMapped = manager.mappedMusicAppKeys.contains(app.key)

                                Button {
                                    if !isMapped {
                                        onSelectApp(app)
                                    }
                                } label: {
                                    HStack(spacing: 12) {
                                        // Icon - checkmark for mapped, music note for unmapped
                                        if isMapped {
                                            Image(systemName: "checkmark.circle.fill")
                                                .font(.title2)
                                                .foregroundColor(.green.opacity(0.6))
                                        } else {
                                            Image(systemName: "music.note")
                                                .font(.title2)
                                                .foregroundColor(.purple)
                                        }

                                        Text(app.displayName)
                                            .font(.system(size: 18, weight: .semibold, design: .rounded))
                                            .foregroundColor(isMapped ? .white.opacity(0.4) : .white)

                                        Spacer()

                                        if isMapped {
                                            Text("Added")
                                                .font(.system(size: 13, weight: .medium, design: .rounded))
                                                .foregroundColor(.green.opacity(0.6))
                                        } else {
                                            Image(systemName: "chevron.right")
                                                .font(.caption)
                                                .foregroundColor(.white.opacity(0.5))
                                        }
                                    }
                                    .padding(.vertical, 16)
                                    .padding(.horizontal, 20)
                                }
                                .buttonStyle(.plain)
                                .disabled(isMapped)

                                if index < MusicAppsManager.allMusicApps.count - 1 {
                                    Divider()
                                        .background(Color.white.opacity(0.2))
                                        .padding(.horizontal, 20)
                                }
                            }
                        }
                    }
                    .background(Color.black.opacity(0.25))
                    .cornerRadius(16)
                    .padding(.horizontal, 20)

                    // Info text
                    Text("Make sure the app is installed on your device before adding it.")
                        .font(.system(size: 13, weight: .medium, design: .rounded))
                        .foregroundColor(.white.opacity(0.6))
                        .multilineTextAlignment(.center)
                        .padding(.horizontal, 30)

                    Spacer()
                }
            }
            .navigationTitle("Add Music App")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button("Cancel") {
                        onCancel()
                    }
                    .foregroundColor(.white)
                }
            }
        }
    }
}
