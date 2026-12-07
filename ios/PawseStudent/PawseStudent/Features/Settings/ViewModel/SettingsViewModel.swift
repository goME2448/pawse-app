/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SettingsViewModel.swift
 * @description ViewModel managing settings state, profile loading,
 *              authorization status display, and logout handling.
 * @module Features/Settings/ViewModel
 */

import Foundation
import Combine
import FamilyControls
import SwiftUI

// MARK: - SettingsViewModel

/// ViewModel managing settings state, profile data, and user actions.
///
/// Handles:
/// - Loading and caching user profile data
/// - Displaying app version information
/// - Tracking Screen Time authorization status
/// - Force policy sync for troubleshooting
/// - Logout/sign out functionality (for testing)
///
/// Profile data uses a cache-first strategy: displays cached data immediately,
/// then refreshes from network in the background.
@MainActor
class SettingsViewModel: ObservableObject {
    /// API service for network requests
    private let apiService: APIServiceProtocol
    /// Service for Screen Time restriction management
    private let restrictionService: RestrictionServiceProtocol
    /// Service for token storage (Keychain)
    private let tokenStorageService: TokenStorageServiceProtocol
    /// Reference to dashboard for force sync
    private let dashboardViewModel: DashboardViewModel

    /// Student's full name
    @Published var userName: String = "Loading..."
    /// Student's school ID
    @Published var studentId: String = "Loading..."
    /// Student's grade level
    @Published var gradeLevel: String = "Loading..."
    /// School name
    @Published var schoolName: String = "Loading..."
    /// Formatted app version string
    @Published var appVersion: String = "Loading..."
    /// Current FamilyControls authorization status
    @Published var authorizationStatus: AuthorizationStatus = .notDetermined
    /// Error message if profile loading fails
    @Published var profileLoadingError: String? = nil
    /// Cached geofence boundary for map display (loaded from App Group)
    @Published var geoBoundary: GeoJSONGeometry? = nil
    /// Whether the current time is within school hours
    @Published var isWithinSchoolHours: Bool = false

    /// Manager for music app mappings
    @Published private(set) var musicAppsManager: MusicAppsManager

    /// Cancellables for Combine subscriptions
    private var cancellables = Set<AnyCancellable>()

    /// Callback triggered when user logs out
    var onLogout: (() -> Void)?

    // MARK: - Initializer

    /// Creates a new SettingsViewModel.
    ///
    /// Loads cached profile immediately, then fetches fresh data from network.
    ///
    /// - Parameters:
    ///   - apiService: Service for API communication
    ///   - restrictionService: Service for Screen Time management
    ///   - tokenStorageService: Service for token storage (defaults to Keychain)
    ///   - dashboardViewModel: Reference to dashboard for force sync
    init(apiService: APIServiceProtocol,
         restrictionService: RestrictionServiceProtocol,
         tokenStorageService: TokenStorageServiceProtocol = KeychainTokenStorageService(),
         dashboardViewModel: DashboardViewModel) {
        self.apiService = apiService
        self.restrictionService = restrictionService
        self.tokenStorageService = tokenStorageService
        self.dashboardViewModel = dashboardViewModel
        self.musicAppsManager = MusicAppsManager(restrictionService: restrictionService)
        print("SettingsViewModel initialized with \(apiService.self), \(restrictionService.self), \(tokenStorageService.self)")

        // Forward musicAppsManager changes to trigger UI updates in SettingsView
        musicAppsManager.objectWillChange
            .sink { [weak self] _ in
                self?.objectWillChange.send()
            }
            .store(in: &cancellables)

        loadAppVersion()
        updateAuthorizationStatus()
        loadGeoBoundary()
        updateSchoolHoursStatus()

        loadProfileFromCache()

        Task {
            await loadUserProfileData()
        }

        // Reload geofence boundary and school hours when policies sync.
        // On first launch after setup, the cache is empty when init runs
        // because the sync hasn't completed yet. This picks up the data
        // once PolicySynchronizer finishes.
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handlePolicyUpdate),
            name: .policyDidUpdate,
            object: nil
        )
    }
    
    // MARK: - Loading

    /// Loads the app version and build number from the bundle.
    func loadAppVersion() {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "N/A"
        let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "N/A"
        self.appVersion = "Version \(version) (\(build))"
    }
    
    /// Fetches fresh user profile from the network.
    /// On success, updates UI and cache. On failure, keeps cached data.
    func loadUserProfileData() async {
        self.profileLoadingError = nil
        print("SettingsViewModel: Fetching fresh user profile from network...")

        do {
            let userProfile = try await apiService.fetchUserProfile()
            populateUI(with: userProfile)
            cacheProfile(userProfile)
            print("SettingsViewModel: User profile refreshed and cache updated.")
        } catch let error as APIError {
            print("SettingsViewModel: Failed to refresh user profile: \(error.localizedDescription)")
            // Only show the error to the user if there's no cached data.
            // If cached data is displayed, a transient network failure
            // (e.g., VPN reconnecting after setup) isn't worth alarming about.
            if userName.isEmpty || userName == "Loading..." {
                self.profileLoadingError = error.localizedDescription
            }
        } catch {
            print("SettingsViewModel: An unexpected error occurred while refreshing profile: \(error.localizedDescription)")
            if userName.isEmpty || userName == "Loading..." {
                self.profileLoadingError = "An unexpected error occurred during refresh."
            }
        }
    }
    
    /// Loads cached profile from UserDefaults for immediate display.
    private func loadProfileFromCache() {
        guard let data = UserDefaults.standard.data(forKey: AppGroupConstants.cachedUserProfileKey),
              let profile = try? JSONDecoder().decode(UserProfile.self, from: data) else {
            print("SettingsViewModel: No cached profile found.")
            return
        }
        
        print("SettingsViewModel: Loaded profile from cache.")
        populateUI(with: profile)
    }
    
    /// Saves profile to UserDefaults cache.
    private func cacheProfile(_ profile: UserProfile) {
        if let data = try? JSONEncoder().encode(profile) {
            UserDefaults.standard.set(data, forKey: AppGroupConstants.cachedUserProfileKey)
        }
    }
    
    /// Updates all published properties from a profile object.
    private func populateUI(with profile: UserProfile) {
        self.userName = "\(profile.firstName) \(profile.lastName)"
        self.studentId = profile.studentIdSchool
        self.schoolName = profile.schoolName
        self.gradeLevel = profile.gradeLevel
    }
    
    /// Reloads the geofence boundary from cache.
    /// Called from SettingsView.onAppear to pick up boundaries
    /// that arrived after SettingsViewModel was initialized.
    func reloadGeoBoundary() {
        loadGeoBoundary()
    }

    /// Called when policies sync completes — reloads geofence and school hours from cache.
    @objc private func handlePolicyUpdate() {
        loadGeoBoundary()
        updateSchoolHoursStatus()
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    /// Loads the cached geofence boundary from App Group UserDefaults.
    private func loadGeoBoundary() {
        guard let userDefaults = UserDefaults.appGroup,
              let data = userDefaults.data(forKey: AppGroupConstants.geoBoundaryKey) else {
            print("SettingsViewModel: No cached geofence boundary found.")
            return
        }

        if let boundary = try? JSONDecoder().decode(GeoJSONGeometry.self, from: data) {
            self.geoBoundary = boundary
            print("SettingsViewModel: Loaded geofence boundary for map display.")
        }
    }

    /// Checks cached school hours and updates `isWithinSchoolHours`.
    private func updateSchoolHoursStatus() {
        guard let userDefaults = UserDefaults.appGroup,
              let data = userDefaults.data(forKey: AppGroupConstants.scheduledPoliciesKey) else {
            isWithinSchoolHours = false
            return
        }

        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        if let response = try? decoder.decode(ScheduledPolicyResponse.self, from: data) {
            isWithinSchoolHours = response.schoolHours.isWithinSchoolHours(Date())
        } else {
            isWithinSchoolHours = false
        }
    }

    /// Updates the authorization status from the restriction service.
    func updateAuthorizationStatus() {
        self.authorizationStatus = restrictionService.currentAuthorizationStatus
        print("SettingsVM: Updated auth status: \(self.authorizationStatus)")
    }
    
    /// Triggers a full policy sync via the dashboard ViewModel.
    /// Useful for troubleshooting or forcing immediate updates.
    func forcePolicySync() {
        print("SettingsViewModel: Posting notification to force policy sync.")
        Task {
            await dashboardViewModel.forceFullSync()
        }
    }

    /// Logs out the user and resets the app state.
    ///
    /// **For testing/development only.** In production, students should not
    /// be able to sign out. This method:
    /// 1. Clears authentication tokens
    /// 2. Clears cached profile data
    /// 3. Triggers the onLogout callback
    func logout() {
        print("SettingsViewModel: Logout action triggered.")
        tokenStorageService.deleteTokens()
        UserDefaults.standard.removeObject(forKey: AppGroupConstants.cachedUserProfileKey)
        UserDefaults.standard.removeObject(forKey: AppGroupConstants.setupCompletedKey)
        print("SettingsViewModel: Tokens deleted.")
        onLogout?()
    }
}

