/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file MusicAppsManager.swift
 * @description Manager for music app mappings after initial setup.
 *              Allows students to add new music apps mid-semester.
 * @module Features/Settings/ViewModel
 */

import Foundation
import FamilyControls
import ManagedSettings

// MARK: - MusicAppInfo

/// Information about a supported music app.
struct MusicAppInfo: Identifiable, Equatable {
    let id = UUID()
    /// Internal key for storage (e.g., "Spotify", "Apple Music")
    let key: String
    /// User-facing display name
    let displayName: String
    /// Bundle identifier for verification
    let bundleId: String

    static func == (lhs: MusicAppInfo, rhs: MusicAppInfo) -> Bool {
        lhs.key == rhs.key
    }
}

// MARK: - MusicAppMappingState

/// State machine for the music app mapping process.
enum MusicAppMappingState: Equatable {
    /// Not currently mapping
    case idle
    /// User selected an app to add, awaiting picker selection
    case awaitingPickerSelection(MusicAppInfo)
    /// Shield applied, waiting for user to interact
    case awaitingShieldInteraction(MusicAppInfo)
    /// Verifying the shield interaction result
    case verifying(MusicAppInfo)
    /// Mapping completed successfully
    case success(MusicAppInfo)
    /// Mapping failed
    case failed(MusicAppInfo, String)
}

// MARK: - MusicAppsManager

/// Manages music app mappings after initial setup.
///
/// Allows students to add new music apps mid-semester with proper verification.
/// Uses the same shield verification flow as onboarding to ensure security.
@MainActor
class MusicAppsManager: ObservableObject {

    // MARK: - Static Music App List

    /// All supported music apps with their bundle identifiers.
    /// This list must match the music apps defined in SetupViewModel.
    static let allMusicApps: [MusicAppInfo] = [
        MusicAppInfo(key: "Spotify", displayName: "Spotify", bundleId: "com.spotify.client"),
        MusicAppInfo(key: "Apple Music", displayName: "Apple Music", bundleId: "com.apple.Music"),
        MusicAppInfo(key: "SoundCloud", displayName: "SoundCloud", bundleId: "com.soundcloud.TouchApp"),
        MusicAppInfo(key: "Tidal", displayName: "Tidal", bundleId: "com.aspiro.TIDAL"),
        MusicAppInfo(key: "Youtube Music", displayName: "YouTube Music", bundleId: "com.google.ios.youtubemusic"),
        MusicAppInfo(key: "Amazon Music", displayName: "Amazon Music", bundleId: "com.amazon.mp3.AmazonCloudPlayer"),
        MusicAppInfo(key: "Pandora", displayName: "Pandora", bundleId: "com.pandora"),
        MusicAppInfo(key: "iHeartRadio", displayName: "iHeartRadio", bundleId: "com.clearchannel.iheartradio"),
        MusicAppInfo(key: "SiriusXM", displayName: "SiriusXM", bundleId: "com.siriusxm.siriusxmonline"),
    ]

    // MARK: - Dependencies

    private let restrictionService: RestrictionServiceProtocol

    // MARK: - Published State

    /// Currently mapped music app keys
    @Published private(set) var mappedMusicAppKeys: Set<String> = []

    /// Current mapping state
    @Published var mappingState: MusicAppMappingState = .idle

    /// Picker selection for FamilyActivityPicker
    @Published var pickerSelection = FamilyActivitySelection(includeEntireCategory: false)

    /// Alert message to display
    @Published var alertMessage: String? = nil

    /// Whether the picker sheet is presented
    @Published var isPickerPresented: Bool = false

    // MARK: - Private State

    private var mappingTimeoutTimer: Timer?
    private var shieldInteractionCheckTimer: Timer?

    // MARK: - Computed Properties

    /// Music apps that have been mapped
    var mappedMusicApps: [MusicAppInfo] {
        Self.allMusicApps.filter { mappedMusicAppKeys.contains($0.key) }
    }

    /// Music apps that haven't been mapped yet
    var unmappedMusicApps: [MusicAppInfo] {
        Self.allMusicApps.filter { !mappedMusicAppKeys.contains($0.key) }
    }

    /// Whether there are unmapped music apps available to add
    var canAddMoreMusicApps: Bool {
        !unmappedMusicApps.isEmpty
    }

    // MARK: - Initializer

    /// Creates a new MusicAppsManager.
    /// - Parameter restrictionService: Service for applying/clearing shields
    init(restrictionService: RestrictionServiceProtocol) {
        self.restrictionService = restrictionService
        loadMappedMusicApps()
    }

    // MARK: - Public Methods

    /// Reloads the list of mapped music apps from storage.
    func refresh() {
        loadMappedMusicApps()
    }

    /// Starts the process of adding a new music app.
    /// - Parameter app: The music app to add
    func startAddingMusicApp(_ app: MusicAppInfo) {
        print("MusicAppsManager: Starting to add '\(app.displayName)'")

        // Clear any previous state
        alertMessage = nil
        pickerSelection = FamilyActivitySelection(includeEntireCategory: false)

        // Clear verification keys
        clearVerificationKeys()

        // Set up verification target
        UserDefaults.appGroup?.set(app.key, forKey: AppGroupConstants.verificationTargetInternalKey)
        UserDefaults.appGroup?.set(app.bundleId, forKey: AppGroupConstants.verificationExpectedBundleIdKey)

        mappingState = .awaitingPickerSelection(app)
        // Note: isPickerPresented is no longer used since we now embed the picker in MusicAppMappingFlowView
    }

    /// Called when user confirms picker selection.
    func confirmPickerSelection() {
        guard case .awaitingPickerSelection(let app) = mappingState else {
            print("MusicAppsManager: confirmPickerSelection called in wrong state")
            return
        }

        // Validate selection - must be exactly one app
        guard pickerSelection.applicationTokens.count == 1,
              pickerSelection.categoryTokens.isEmpty,
              let token = pickerSelection.applicationTokens.first else {
            alertMessage = "Please select exactly one app from the picker."
            mappingState = .failed(app, "Invalid selection")
            return
        }

        // Apply temporary shield
        alertMessage = "Opening \(app.displayName)..."

        Task {
            do {
                // Apply shield to the selected app
                try await restrictionService.shieldSpecificApplications(tokens: Set([token]))

                print("MusicAppsManager: Shield applied for '\(app.displayName)'")
                alertMessage = "Tap \(app.displayName) and press 'Confirm' on the shield"
                mappingState = .awaitingShieldInteraction(app)

                startPollingTimer()
                startMappingTimeoutTimer()

            } catch {
                print("MusicAppsManager: Failed to apply shield: \(error)")
                alertMessage = "Failed to apply verification shield. Please try again."
                mappingState = .failed(app, error.localizedDescription)
            }
        }
    }

    /// Cancels the current mapping process.
    func cancelMapping() {
        print("MusicAppsManager: Mapping cancelled")

        stopPollingTimer()
        invalidateMappingTimeoutTimer()
        clearVerificationKeys()

        Task {
            try? await restrictionService.clearAllShields()
        }

        alertMessage = nil
        mappingState = .idle
    }

    /// Retries the mapping after a failure.
    func retryMapping() {
        guard case .failed(let app, _) = mappingState else { return }

        alertMessage = nil
        startAddingMusicApp(app)
    }

    /// Dismisses the success state and returns to idle.
    func dismissSuccess() {
        mappingState = .idle
        alertMessage = nil
    }

    // MARK: - Private Methods

    /// Loads mapped music app keys from App Group UserDefaults.
    private func loadMappedMusicApps() {
        guard let userDefaults = UserDefaults.appGroup else {
            print("MusicAppsManager: Cannot access App Group")
            mappedMusicAppKeys = []
            return
        }

        // Force sync to get latest data from App Group container
        userDefaults.synchronize()

        guard let data = userDefaults.data(forKey: AppGroupConstants.finalizedAppMappingsKey),
              let mappings = try? JSONDecoder().decode([String: Data].self, from: data) else {
            print("MusicAppsManager: No app mappings found")
            mappedMusicAppKeys = []
            return
        }

        // Filter to only include keys that are in our music apps list
        let musicAppKeys = Set(Self.allMusicApps.map { $0.key })
        mappedMusicAppKeys = Set(mappings.keys).intersection(musicAppKeys)

        print("MusicAppsManager: Loaded \(mappedMusicAppKeys.count) mapped music apps: \(mappedMusicAppKeys)")
    }

    /// Saves a new music app mapping to storage.
    private func saveMusicAppMapping(key: String, tokenData: Data) {
        guard let userDefaults = UserDefaults.appGroup else {
            print("MusicAppsManager: Cannot access App Group")
            return
        }

        // Load existing mappings
        var mappings: [String: Data] = [:]
        if let data = userDefaults.data(forKey: AppGroupConstants.finalizedAppMappingsKey),
           let existing = try? JSONDecoder().decode([String: Data].self, from: data) {
            mappings = existing
        }

        // Add new mapping
        mappings[key] = tokenData

        // Save back
        if let encoded = try? JSONEncoder().encode(mappings) {
            userDefaults.set(encoded, forKey: AppGroupConstants.finalizedAppMappingsKey)
            userDefaults.synchronize() // Force sync to App Group container
            mappedMusicAppKeys.insert(key)
            print("MusicAppsManager: Saved mapping for '\(key)'. Total mapped: \(mappedMusicAppKeys.count)")
        }
    }

    /// Clears verification-related UserDefaults keys.
    private func clearVerificationKeys() {
        let keysToRemove = [
            AppGroupConstants.verificationTargetInternalKey,
            AppGroupConstants.verificationExpectedDisplayNameKey,
            AppGroupConstants.verificationExpectedBundleIdKey,
            AppGroupConstants.verificationOutcomeKey,
            AppGroupConstants.verificationOutcomeForInternalKeyKey,
            AppGroupConstants.verificationOutcomeTokenDataKey
        ]
        keysToRemove.forEach { UserDefaults.appGroup?.removeObject(forKey: $0) }
    }

    /// Checks the shield interaction outcome from UserDefaults.
    private func checkShieldInteractionOutcome() {
        guard case .awaitingShieldInteraction(let app) = mappingState else { return }

        stopPollingTimer()
        invalidateMappingTimeoutTimer()

        mappingState = .verifying(app)

        guard let userDefaults = UserDefaults.appGroup,
              let outcome = userDefaults.string(forKey: AppGroupConstants.verificationOutcomeKey),
              let outcomeKey = userDefaults.string(forKey: AppGroupConstants.verificationOutcomeForInternalKeyKey),
              outcomeKey == app.key,
              outcome == "confirmed_match",
              let tokenData = userDefaults.data(forKey: AppGroupConstants.verificationOutcomeTokenDataKey) else {

            print("MusicAppsManager: Verification failed for '\(app.displayName)'")
            alertMessage = "That didn't work. Make sure you selected \(app.displayName) and tapped 'Confirm'."

            Task {
                try? await restrictionService.clearAllShields()
                clearVerificationKeys()
            }

            mappingState = .failed(app, "Verification failed")
            return
        }

        // Success! Save the mapping
        print("MusicAppsManager: Successfully verified '\(app.displayName)'")
        saveMusicAppMapping(key: app.key, tokenData: tokenData)

        Task {
            try? await restrictionService.clearAllShields()
            clearVerificationKeys()
        }

        alertMessage = "\(app.displayName) added successfully!"
        mappingState = .success(app)
    }

    // MARK: - Timers

    private func startPollingTimer() {
        stopPollingTimer()
        print("MusicAppsManager: Starting polling timer")

        shieldInteractionCheckTimer = Timer.scheduledTimer(withTimeInterval: 0.2, repeats: true) { [weak self] _ in
            Task { @MainActor in
                self?.pollForShieldInteractionOutcome()
            }
        }
    }

    private func stopPollingTimer() {
        shieldInteractionCheckTimer?.invalidate()
        shieldInteractionCheckTimer = nil
    }

    private func pollForShieldInteractionOutcome() {
        guard case .awaitingShieldInteraction = mappingState else {
            stopPollingTimer()
            return
        }

        guard let userDefaults = UserDefaults.appGroup else { return }
        userDefaults.synchronize()

        guard let outcome = userDefaults.string(forKey: AppGroupConstants.verificationOutcomeKey) else {
            return
        }

        stopPollingTimer()
        print("MusicAppsManager: Polling found outcome: '\(outcome)'")

        if outcome == "confirmed_match" {
            checkShieldInteractionOutcome()
        } else if outcome == "mismatch_retry" {
            guard case .awaitingShieldInteraction(let app) = mappingState else { return }

            alertMessage = "That's not the right app. Please select \(app.displayName) from the picker."

            Task {
                try? await restrictionService.clearAllShields()
                clearVerificationKeys()
            }

            mappingState = .failed(app, "Wrong app selected")
        }
    }

    private func startMappingTimeoutTimer() {
        invalidateMappingTimeoutTimer()

        mappingTimeoutTimer = Timer.scheduledTimer(withTimeInterval: 90.0, repeats: false) { [weak self] _ in
            Task { @MainActor in
                self?.handleMappingTimeout()
            }
        }
    }

    private func invalidateMappingTimeoutTimer() {
        mappingTimeoutTimer?.invalidate()
        mappingTimeoutTimer = nil
    }

    private func handleMappingTimeout() {
        guard case .awaitingShieldInteraction(let app) = mappingState else { return }

        print("MusicAppsManager: Mapping timeout")
        stopPollingTimer()

        Task {
            try? await restrictionService.clearAllShields()
            clearVerificationKeys()
        }

        alertMessage = "Verification timed out. Please try again."
        mappingState = .failed(app, "Timeout")
    }
}
