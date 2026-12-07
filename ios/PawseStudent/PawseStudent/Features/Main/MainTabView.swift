/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file MainTabView.swift
 * @description Root tab navigation for authenticated students.
 *              Contains Dashboard, Schedule, and Settings tabs.
 * @module Features/Main
 */

import SwiftUI

// MARK: - LazyTab

/// Defers a tab's view body evaluation until the tab is first selected.
/// Without this, SwiftUI's TabView eagerly evaluates ALL tabs on init,
/// causing expensive views (e.g., MapKit in Settings) to render even when
/// the user is on a different tab — wasting GPU and CPU.
private struct LazyTab<Content: View>: View {
    let build: () -> Content
    @State private var hasAppeared = false

    init(@ViewBuilder _ build: @escaping () -> Content) {
        self.build = build
    }

    var body: some View {
        if hasAppeared {
            build()
        } else {
            Color.clear.onAppear { hasAppeared = true }
        }
    }
}

// MARK: - MainTabView

/// Root tab navigation for authenticated students.
///
/// MainTabView is the primary container after onboarding, providing:
/// - **Home (Dashboard)**: Current period, restriction status, countdown
/// - **Schedule**: Timeline view of the day's periods
/// - **Settings**: Profile info, support links, logout
///
/// Creates and owns all child ViewModels, passing the shared AppServices
/// for API communication and Screen Time management.
struct MainTabView: View {
    /// Dashboard ViewModel for Home tab
    @StateObject private var dashboardViewModel: DashboardViewModel
    /// Schedule ViewModel for Schedule tab
    @StateObject private var scheduleViewModel: ScheduleViewModel
    /// Settings ViewModel for Settings tab
    @StateObject private var settingsViewModel: SettingsViewModel

    /// Currently selected tab
    @State private var selectedTab: Tab = .status
    /// Binding to registration state (for logout functionality)
    @Binding var isRegistered: Bool

    /// Available tabs in the main navigation
    enum Tab {
        case status
        case schedule
        case settings
    }

    /// Creates the main tab view with all child ViewModels.
    ///
    /// - Parameters:
    ///   - isRegistered: Binding to control navigation back to setup on logout
    ///   - appServices: Shared services container for API, restrictions, and tokens
    init(isRegistered: Binding<Bool>,
         appServices: AppServices) {
        
        self._isRegistered = isRegistered
        let dashboardViewModel = DashboardViewModel(
            apiService: appServices.apiService,
            restrictionService: appServices.restrictionService
        )
        self._dashboardViewModel = StateObject(wrappedValue: dashboardViewModel)
        
        self._scheduleViewModel = StateObject(wrappedValue: ScheduleViewModel(
            apiService: appServices.apiService
        ))
        
        let settingsViewModel = SettingsViewModel(
            apiService: appServices.apiService,
            restrictionService: appServices.restrictionService,
            tokenStorageService: appServices.tokenStorageService,
            dashboardViewModel: dashboardViewModel
        )
        
        settingsViewModel.onLogout = {
            DispatchQueue.main.async {
                isRegistered.wrappedValue = false
                print("MainTabView: onLogout callback executed, isRegistered set to false.")
            }
        }
        self._settingsViewModel = StateObject(wrappedValue: settingsViewModel)
        
        print("MainTabView initialized.")
    }

    var body: some View {
        TabView(selection: $selectedTab) {
            NavigationView {
                DashboardView(viewModel: dashboardViewModel)
            }
            .navigationViewStyle(.stack)
            .tabItem {
                Label("Home", systemImage: "house.fill")
            }
            .tag(Tab.status)

            LazyTab {
                NavigationView {
                    ScheduleView(viewModel: scheduleViewModel)
                }
                .navigationViewStyle(.stack)
            }
            .tabItem {
                Label("Schedule", systemImage: "calendar")
            }
            .tag(Tab.schedule)

            LazyTab {
                SettingsView(viewModel: settingsViewModel)
            }
            .tabItem {
                Label("Settings", systemImage: "gearshape.fill")
            }
            .tag(Tab.settings)
        }
    }
}

