/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SettingsView.swift
 * @description Settings screen showing student profile, authorization status,
 *              and logout functionality.
 * @module Features/Settings/View
 */

import SwiftUI
import FamilyControls
import MapKit

// MARK: - SettingsView

/// Settings screen displaying student profile and app info.
///
/// Shows:
/// - Account information (name, grade, school)
/// - App version
///
/// Profile data is loaded from cache first, then refreshed from network.
struct SettingsView: View {
    /// ViewModel managing settings state and actions
    @ObservedObject var viewModel: SettingsViewModel

    /// Creates a new settings view.
    /// - Parameter viewModel: The SettingsViewModel instance
    init(viewModel: SettingsViewModel) {
        self.viewModel = viewModel
    }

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

                ScrollView {
                    VStack(spacing: 24) {
                        // Header with Goldie
                        VStack(spacing: 12) {
                            Image("GoldieWink")
                                .resizable()
                                .scaledToFit()
                                .frame(height: 100)

                            Text("Settings")
                                .font(.system(size: 28, weight: .bold, design: .rounded))
                                .foregroundColor(.white)
                        }
                        .padding(.top, 20)

                        // Account info card
                        VStack(alignment: .leading, spacing: 16) {
                            Text("Your Account")
                                .font(.system(size: 14, weight: .semibold, design: .rounded))
                                .foregroundColor(.white.opacity(0.6))
                                .textCase(.uppercase)

                            VStack(spacing: 12) {
                                SettingsInfoRow(label: "Name", value: viewModel.userName)
                                Divider().background(Color.white.opacity(0.2))
                                SettingsInfoRow(label: "Grade", value: viewModel.gradeLevel)
                                Divider().background(Color.white.opacity(0.2))
                                SettingsInfoRow(label: "School", value: viewModel.schoolName)
                            }

                            if let error = viewModel.profileLoadingError {
                                Text(error)
                                    .font(.system(size: 13, weight: .medium, design: .rounded))
                                    .foregroundColor(.red)
                            }
                        }
                        .padding(20)
                        .background(Color.black.opacity(0.25))
                        .cornerRadius(16)
                        .padding(.horizontal, 20)

                        // Music Apps section
                        VStack(alignment: .leading, spacing: 16) {
                            Text("Music Apps")
                                .font(.system(size: 14, weight: .semibold, design: .rounded))
                                .foregroundColor(.white.opacity(0.6))
                                .textCase(.uppercase)

                            NavigationLink(destination: MusicAppsSettingsView(manager: viewModel.musicAppsManager)) {
                                HStack(spacing: 12) {
                                    Image(systemName: "music.note.list")
                                        .font(.title2)
                                        .foregroundColor(.purple)

                                    VStack(alignment: .leading, spacing: 4) {
                                        Text("Manage Music Apps")
                                            .font(.system(size: 16, weight: .semibold, design: .rounded))
                                            .foregroundColor(.white)

                                        Text("\(viewModel.musicAppsManager.mappedMusicApps.count) app(s) mapped")
                                            .font(.system(size: 13, weight: .medium, design: .rounded))
                                            .foregroundColor(.white.opacity(0.6))
                                    }

                                    Spacer()

                                    Image(systemName: "chevron.right")
                                        .font(.caption)
                                        .foregroundColor(.white.opacity(0.5))
                                }
                            }
                        }
                        .padding(20)
                        .background(Color.black.opacity(0.25))
                        .cornerRadius(16)
                        .padding(.horizontal, 20)

                        // Deterrent reminder
//                        VStack(alignment: .leading, spacing: 12) {
//                            HStack(alignment: .top, spacing: 8) {
//                                Image(systemName: "exclamationmark.shield.fill")
//                                    .font(.system(size: 14))
//                                    .foregroundColor(.orange.opacity(0.8))
//
//                                Text("Removing Pawse from your device is monitored and automatically reported to your school.")
//                                    .font(.system(size: 13, weight: .medium, design: .rounded))
//                                    .foregroundColor(.white.opacity(0.5))
//                            }
//                        }
//                        .padding(16)
//                        .background(Color.black.opacity(0.15))
//                        .cornerRadius(12)
//                        .padding(.horizontal, 20)

                        // Campus geofence map / outside school hours message
                        if let boundary = viewModel.geoBoundary {
                            VStack(alignment: .leading, spacing: 16) {
                                Text("Campus Boundary")
                                    .font(.system(size: 14, weight: .semibold, design: .rounded))
                                    .foregroundColor(.white.opacity(0.6))
                                    .textCase(.uppercase)

                                if viewModel.isWithinSchoolHours {
                                    GeofenceMapView(boundary: boundary)
                                } else {
                                    // Reassure students that location is not tracked outside school hours
                                    VStack(spacing: 12) {
                                        Image(systemName: "location.slash.fill")
                                            .font(.system(size: 32))
                                            .foregroundColor(.green.opacity(0.6))

                                        Text("Location Inactive")
                                            .font(.system(size: 16, weight: .semibold, design: .rounded))
                                            .foregroundColor(.white.opacity(0.9))

                                        Text("School is out — location checking is completely off. Enjoy your free time!")
                                            .font(.system(size: 13, weight: .medium, design: .rounded))
                                            .foregroundColor(.white.opacity(0.5))
                                            .multilineTextAlignment(.center)
                                    }
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 220)
                                    .background(Color.black.opacity(0.15))
                                    .cornerRadius(12)
                                    .overlay(
                                        RoundedRectangle(cornerRadius: 12)
                                            .stroke(Color.white.opacity(0.1), lineWidth: 1)
                                    )
                                }
                            }
                            .padding(20)
                            .background(Color.black.opacity(0.25))
                            .cornerRadius(16)
                            .padding(.horizontal, 20)
                        }

                        // Legal
                        VStack(alignment: .leading, spacing: 12) {
                            Text("LEGAL")
                                .font(.system(size: 12, weight: .semibold, design: .rounded))
                                .foregroundColor(.white.opacity(0.5))
                                .padding(.horizontal, 20)

                            Link(destination: URL(string: "https://www.pawseapp.com/online-notice")!) {
                                HStack(spacing: 12) {
                                    Image(systemName: "doc.text.fill")
                                        .font(.title3)
                                        .foregroundColor(.purple.opacity(0.8))

                                    VStack(alignment: .leading, spacing: 2) {
                                        Text("Online Notice")
                                            .font(.system(size: 15, weight: .semibold, design: .rounded))
                                            .foregroundColor(.white)
                                        Text("Privacy practices for children")
                                            .font(.system(size: 12, weight: .medium, design: .rounded))
                                            .foregroundColor(.white.opacity(0.5))
                                    }

                                    Spacer()

                                    Image(systemName: "arrow.up.right")
                                        .font(.system(size: 12, weight: .semibold))
                                        .foregroundColor(.white.opacity(0.4))
                                }
                                .padding(16)
                                .background(Color.black.opacity(0.25))
                                .cornerRadius(16)
                            }
                            .padding(.horizontal, 20)
                        }

                        Spacer()

                        // App version at bottom
                        Text(viewModel.appVersion)
                            .font(.system(size: 13, weight: .medium, design: .rounded))
                            .foregroundColor(.white.opacity(0.4))
                            .padding(.bottom, 30)
                    }
                }
            }
            .navigationBarHidden(true)
        }
        .navigationViewStyle(.stack)
        .onAppear {
            viewModel.reloadGeoBoundary()
        }
    }
}

// MARK: - SettingsInfoRow

/// Styled key-value row for settings screen.
struct SettingsInfoRow: View {
    let label: String
    let value: String

    var body: some View {
        HStack {
            Text(label)
                .font(.system(size: 15, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.6))
            Spacer()
            Text(value)
                .font(.system(size: 16, weight: .semibold, design: .rounded))
                .foregroundColor(.white)
        }
    }
}


