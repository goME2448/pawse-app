/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SetupViewModel.swift
 * @description ViewModel managing multi-step student onboarding flow.
 *              Handles QR/manual registration, permissions, and app mapping.
 * @module Features/Setup/ViewModel
 */

import Foundation
import Combine
import CoreTelephony
import FamilyControls
import UIKit
import ManagedSettings
import UserNotifications
import CoreLocation

// MARK: - SetupStep

/// All possible steps in the student onboarding flow.
///
/// The setup flow uses a QR code path: scan → confirm → verify → permissions → mapping → done.
/// The final setupComplete screen includes a "Slide to Pawse" gesture as the commitment action.
enum SetupStep: Int, CaseIterable {
    case welcomeBack      // Returning student recognized by IDFV or iCloud recovery
    case qrCodeOrManual
    case qrScanner
    case confirmQRInfo

    // Verification
    case verifying
    case failedVerification
    case noSimDetected

    // Permission flow
    case registrationCelebration
    case deterrentInfo
    case notificationPermissionRequest
    case screenTimePermissionRequest

    // Location permission (before mapping to avoid daemon overload from shield verification)
    case locationPermissionRequest

    // App/category mapping
    case mappingIntro
    case mappingItemIntro
    case mappingItemPicker
    case appMappingTransition
    case musicAppSelection

    // Final confirmation (includes "Slide to Pawse" gesture)
    case setupComplete
}

// MARK: - Mapping Types

/// Type of item being mapped in the shield verification flow.
enum MappableItemType: CustomStringConvertible {
    /// A category of apps (e.g., Social, Games, Entertainment)
    case category
    /// A specific application (e.g., Safari, Spotify)
    case application

    var description: String {
        switch self {
        case .category: return "category"
        case .application: return "application"
        }
    }
}

/// An app or category that needs to be mapped via shield verification.
///
/// During onboarding, students select items from FamilyActivityPicker and then
/// interact with the shielded item to verify the mapping (one item at a time).
struct MappableItem: Identifiable {
    let id = UUID()
    /// Whether this is a category or specific app
    let type: MappableItemType
    /// Internal key for storage (e.g., "Social", "Safari")
    let key: String
    /// User-facing display name (e.g., "Social Media Apps", "Safari Browser")
    let userPromptName: String
    /// Bundle identifier for apps (nil for categories)
    let expectedBundleId: String?
    /// Explanation text shown in MappingView
    let explanation: String
    /// Serialized token data from FamilyActivityPicker selection
    var pickedTokenData: Data?
    /// Serialized token data confirmed by shield verification
    var mappedTokenData: Data?
    /// Whether this item has been successfully verified via shield interaction
    var isMapped: Bool { mappedTokenData != nil }
}

/// State machine for the iterative mapping process.
enum MappingProgressState {
    /// Not currently in mapping flow
    case idle
    /// Showing FamilyActivityPicker, awaiting user selection
    case awaitingPickerSelection
    /// Shields applied for single item, waiting for user to open the shielded app
    case awaitingShieldInteraction
    /// Selected category has no installed apps — prompt to install or accept unverified
    case emptyCategoryDetected
    /// User interaction didn't match expected item
    case shieldInteractionFailed
    /// Checking if shield interaction was successful
    case processingShieldOutcome
    /// All required items have been mapped and verified
    case allMappingsComplete
}

// MARK: - Darwin Notification Bridge

/// C function pointer for Darwin notification callback.
/// Must be at file scope (not inside a class) because C function pointers
/// cannot capture context. Bridges the cross-process Darwin signal to a
/// local NotificationCenter post that the ViewModel observes via Combine.
private let darwinOutcomeCallback: CFNotificationCallback = { _, _, _, _, _ in
    DispatchQueue.main.async {
        NotificationCenter.default.post(name: .shieldOutcomeReady, object: nil)
    }
}

extension Notification.Name {
    /// Local relay notification posted when a Darwin "outcomeReady" signal is received.
    static let shieldOutcomeReady = Notification.Name("com.pawse.shieldOutcomeReady")
}

// MARK: - SetupViewModel

/// ViewModel managing the complete student onboarding flow.
///
/// SetupViewModel orchestrates:
/// - School selection and student identification (QR or manual path)
/// - API verification and JWT token storage
/// - FamilyControls authorization requests
/// - App/category mapping via shield verification
/// - Notification and location permission requests
/// - Final setup completion and policy sync
///
/// The view model maintains state for all setup steps and provides methods
/// for navigation, API calls, and permission handling.
@MainActor
class SetupViewModel: ObservableObject {

    // MARK: - Dependencies

    private let apiService: APIServiceProtocol
    private let restrictionService: RestrictionServiceProtocol
    private let tokenStorageService: TokenStorageServiceProtocol

    // MARK: - App Group Storage

    private let appGroupIdentifier = "group.com.LockInApp.DeviceActivityMonitor"
    private let familyActivitySelectionKey = "FamilyActivitySelectionData"
    
    // MARK: - Published State

    /// Current step in the onboarding flow
    @Published var currentStep: SetupStep = .qrCodeOrManual

    // MARK: School Selection State

    /// ID of selected school (populated from QR code)
    @Published var selectedSchoolId: String? = nil
    // MARK: Student Identification State

    /// Student ID entered by user (manual path)
    @Published var studentId: String = ""
    /// One-time onboarding code from teacher
    @Published var onboardingCode: String = ""
    /// User ID returned after successful verification
    @Published var verifiedUserId: String? = nil
    /// Display name after verification
    @Published var confirmedUserName: String? = nil
    /// Grade level after verification
    @Published var confirmedGradeLevel: String? = nil
    /// Signed session token from verify-onboarding (required for registration)
    private var onboardingSessionToken: String? = nil

    // MARK: QR Code Path State

    /// Decoded data from scanned QR code
    @Published var scannedQRData: QROnboardingData? = nil
    /// Whether user chose QR path over manual
    @Published var isUsingQRPath: Bool = false

    // MARK: UI State

    /// Loading indicator state
    @Published var isLoading: Bool = false
    /// Current error message to display
    @Published var errorMessage: String? = nil
    /// Brief celebratory expression shown after a permission is granted, before advancing.
    /// Views observe this to change Goldie's expression. Cleared when the step advances.
    @Published var celebrationExpression: String? = nil
    /// True during token verification on resume — hides all UI until the correct step is determined.
    @Published var isResuming: Bool = false
    /// Whether notification permission was permanently denied (must use Settings)
    @Published var notificationDenied: Bool = false
    /// Whether location permission needs to be changed in Settings (denied or not "Always")
    @Published var locationNeedsSettings: Bool = false
    /// FamilyControls authorization status
    @Published var authorizationStatus: AuthorizationStatus = .notDetermined
    private var cancellables = Set<AnyCancellable>()
    private var pushToken: String?

    /// Whether the device had an active cellular plan during enrollment (set by SIM check)
    private(set) var detectedCellularPlan: Bool = true
    
    // MARK: - App/Category Mapping State

    /// Items that need to be mapped via shield verification during onboarding
    @Published var itemsToMap: [MappableItem] = [
        // Categories first (faster to select — builds momentum)
        // Ordered by student recognition: most engaging/familiar first
        MappableItem(type: .category, key: "Social", userPromptName: "Social", expectedBundleId: nil, explanation: "Social media apps like Instagram and Snapchat."),
        MappableItem(type: .category, key: "Games", userPromptName: "Games", expectedBundleId: nil, explanation: "All your games live here."),
        MappableItem(type: .category, key: "Entertainment", userPromptName: "Entertainment", expectedBundleId: nil, explanation: "Streaming apps like Netflix and YouTube."),
        MappableItem(type: .category, key: "Creativity", userPromptName: "Creativity", expectedBundleId: nil, explanation: "Drawing, music making, and creative apps."),
        MappableItem(type: .category, key: "Education", userPromptName: "Education", expectedBundleId: nil, explanation: "Educational apps like Quizlet, Canvas, and Kahoot!"),
        MappableItem(type: .category, key: "Information & Reading", userPromptName: "Information & Reading", expectedBundleId: nil, explanation: "News and reading apps."),
        MappableItem(type: .category, key: "Productivity & Finance", userPromptName: "Productivity & Finance", expectedBundleId: nil, explanation: "AI & other apps."),
        MappableItem(type: .category, key: "Shopping & Food", userPromptName: "Shopping & Food", expectedBundleId: nil, explanation: "Apps like Amazon and DoorDash."),
        MappableItem(type: .category, key: "Utilities", userPromptName: "Utilities", expectedBundleId: nil, explanation: "Includes the App Store and other useful apps."),
        // Individual apps (require finding specific items in the picker)
        MappableItem(type: .application, key: "Safari", userPromptName: "Safari", expectedBundleId: "com.apple.mobilesafari", explanation: "Your web browser!"),
        MappableItem(type: .application, key: "Messages", userPromptName: "Messages", expectedBundleId: "com.apple.MobileSMS", explanation: "Your texting app - important for emergencies!"),
        MappableItem(type: .application, key: "Camera", userPromptName: "Camera", expectedBundleId: "com.apple.camera", explanation: "Your camera app."),
        MappableItem(type: .application, key: "Calculator", userPromptName: "Calculator", expectedBundleId: "com.apple.calculator", explanation: "For math class!"),
        // Special case: Music apps to select from
        MappableItem(type: .application, key: "Spotify", userPromptName: "Spotify", expectedBundleId: "com.spotify.client", explanation: "Your music app!"),
        MappableItem(type: .application, key: "Apple Music", userPromptName: "Apple Music", expectedBundleId: "com.apple.Music", explanation: "Your music app!"),
        MappableItem(type: .application, key: "SoundCloud", userPromptName: "SoundCloud", expectedBundleId: "com.soundcloud.TouchApp", explanation: "Your music app!"),
        MappableItem(type: .application, key: "Tidal", userPromptName: "Tidal", expectedBundleId: "com.aspiro.TIDAL", explanation: "Your music app!"),
        MappableItem(type: .application, key: "Youtube Music", userPromptName: "Youtube Music", expectedBundleId: "com.google.ios.youtubemusic", explanation: "Your music app!"),
        MappableItem(type: .application, key: "Amazon Music", userPromptName: "Amazon Music", expectedBundleId: "com.amazon.mp3.AmazonCloudPlayer", explanation: "Your music app!"),
        MappableItem(type: .application, key: "Pandora", userPromptName: "Pandora", expectedBundleId: "com.pandora", explanation: "Your music app!"),
        MappableItem(type: .application, key: "iHeartRadio", userPromptName: "iHeartRadio", expectedBundleId: "com.clearchannel.iheartradio", explanation: "Your music app!"),
        MappableItem(type: .application, key: "SiriusXM", userPromptName: "SiriusXM", expectedBundleId: "com.siriusxm.siriusxmonline", explanation: "Your music app!"),
    ] // No mappings planned for these categories: Health & Fitness, Travel
    
    @Published var selectedMusicAppKeys = Set<String>()
    var musicAppsToChooseFrom: [MappableItem] {
        itemsToMap.filter { $0.explanation == "Your music app!" }
    }
    
    private var hasShownAppTransition = false
    private var hasShownMusicSelection = false
    @Published var currentMappingIndex: Int = -1
    @Published var mappingProgressState: MappingProgressState = .idle
    @Published var mappingUserPrompt: String = ""
    @Published var mappingAlertMessage: String? = nil

    @Published var pickerSelection = FamilyActivitySelection(includeEntireCategory: true)
    @Published var confirmedSelectionForShielding: FamilyActivitySelection? = nil

    @Published var showPermissionRevokedAlert: Bool = false

    /// Student name from IDFV reconnect (for WelcomeBackView)
    @Published var welcomeBackFirstName: String = ""
    @Published var welcomeBackStudentName: String = ""
    @Published var welcomeBackSchoolName: String?
    @Published var isDeviceTransfer: Bool = false

    private var tempFinalizedCategoryMappings: [String: Data] = [:]
    private var tempFinalizedAppMappings: [String: Data] = [:]

    
    private var mappingTimeoutTimer: Timer?
    /// Tracks the current mapping cycle index for rotating daemon stores.
    private var mappingStoreIndex: Int = 0
    
    var canAttemptVerification: Bool {
        // For QR path: student ID is optional (already in QR code, verified via onboarding code)
        // For manual path: student ID is still required
        if isUsingQRPath || scannedQRData != nil {
            return selectedSchoolId != nil && !onboardingCode.isEmpty
        } else {
            return !studentId.trimmingCharacters(in: .whitespaces).isEmpty && selectedSchoolId != nil
        }
    }
    
    var currentItem: MappableItem? {
        guard currentMappingIndex >= 0 && currentMappingIndex < itemsToMap.count else {
            return nil
        }
        return itemsToMap[currentMappingIndex]
    }
    
    private var _onSetupCompleteAction: (() -> Void)?
    
    // MARK: - Initializer

    /// Creates a new SetupViewModel with required dependencies.
    ///
    /// On initialization, checks for existing authentication state and resumes
    /// setup at the appropriate step if the user previously started but didn't complete.
    /// Also verifies with the server that the enrollment is still active.
    ///
    /// - Parameters:
    ///   - appServices: Container providing API, restriction, and token storage services.
    ///   - onSetupCompleteAction: Closure called when setup completes successfully.
    init(appServices: AppServices,
         onSetupCompleteAction: @escaping () -> Void) {
        self.apiService = appServices.apiService
        self.restrictionService = appServices.restrictionService
        self.tokenStorageService = appServices.tokenStorageService
        self._onSetupCompleteAction = onSetupCompleteAction
        print("SetupViewModel initialized...")

        if tokenStorageService.getAccessToken() != nil {
            // Token exists - verify with server that enrollment is still active.
            // Stay at .qrCodeOrManual but keep isLoading = true so the view shows
            // a blank gradient (no sleeping Goldie, no "Verifying" text).
            // verifyEnrollmentAndResume() will set the correct step when done.
            self.currentStep = .qrCodeOrManual
            self.isResuming = true
            self.isLoading = true
            print("SetupViewModel: Token found, verifying enrollment with server...")

            Task {
                await self.verifyEnrollmentAndResume()
            }
        } else {
            // No token - fresh start
            self.currentStep = .qrCodeOrManual
            print("SetupViewModel: Starting at .qrCodeOrManual for first-time setup")
        }
        
        PushNotificationManager.shared.$pushToken
            .receive(on: DispatchQueue.main)
            .sink { [weak self] token in
                print("SetupViewModel: Received push token update: \(token ?? "nil")")
                self?.pushToken = token
            }
            .store(in: &cancellables)

        // Listen for universal link QR onboarding
        NotificationCenter.default.publisher(for: .handleQROnboardingLink)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] notification in
                if let url = notification.userInfo?["url"] as? URL {
                    self?.handleUniversalLink(url)
                }
            }
            .store(in: &cancellables)
        
        AuthorizationCenter.shared.$authorizationStatus
            .receive(on: DispatchQueue.main)
            .sink { [weak self] newStatus in
                guard let self = self else { return }
                
                print("SetupViewModel: Authorization status changed to: \(newStatus)")
                self.authorizationStatus = newStatus
                
                // Only show revoked alert if user is past the permission request screen
                // (meaning they previously granted it and manually revoked it in Settings)
                let isPastPermissionRequest = [
                    .mappingItemIntro, .mappingItemPicker,
                    .appMappingTransition, .musicAppSelection,
                    .locationPermissionRequest, .setupComplete
                ].contains(self.currentStep)

                if newStatus == .denied && isPastPermissionRequest {
                    print("SetupViewModel: Permission was revoked during setup. Triggering alert.")
                    self.showPermissionRevokedAlert = true
                }
            }
            .store(in: &cancellables)
    }
    
    deinit {
        print("SetupViewModel deinitialized.")
    }

    // MARK: - Enrollment Verification

    /// Verifies with the server that the stored token/enrollment is still valid.
    /// If enrollment was reset by a teacher, clears local state and restarts onboarding.
    private func verifyEnrollmentAndResume() async {
        // Check if this is a returning student (IDFV reconnect populated tokens but setup not done)
        let tokenStorage = KeychainTokenStorageService()
        if let firstName = tokenStorage.getFirstName(), !firstName.isEmpty {
            if welcomeBackFirstName.isEmpty {
                welcomeBackFirstName = firstName
                welcomeBackStudentName = firstName
            }
            // If we have a name but no setup completed, show welcome back
            if !UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey) {
                currentStep = .welcomeBack
                isResuming = false
                isLoading = false
                return
            }
        }

        do {
            // Try to fetch scheduled policies - this will fail if enrollment is inactive
            _ = try await apiService.fetchScheduledPolicies()

            // Success - enrollment is active, determine resume point
            await MainActor.run {
                let hasMappings = UserDefaults.appGroup?.data(forKey: AppGroupConstants.finalizedCategoryMappingsKey) != nil
                let hasScreenTime = self.restrictionService.currentAuthorizationStatus == .approved

                if hasMappings {
                    self.currentStep = .setupComplete
                    print("SetupViewModel: Enrollment valid, resuming at setup complete (mappings done).")
                } else if hasScreenTime {
                    self.currentStep = .locationPermissionRequest
                    print("SetupViewModel: Enrollment valid, resuming at location permission.")
                } else {
                    // Resume at the earliest missing permission step
                    self.currentStep = .notificationPermissionRequest
                    print("SetupViewModel: Enrollment valid, resuming at notification permission.")
                }
                self.isResuming = false
                self.isLoading = false
            }

        } catch {
            // API call failed - likely enrollment was reset or token is invalid
            print("SetupViewModel: Enrollment verification failed: \(error.localizedDescription)")
            print("SetupViewModel: Clearing local state and restarting onboarding...")

            await MainActor.run {
                // Clear the invalid token
                self.tokenStorageService.deleteTokens()

                // Clear App Group data (mappings, verification state)
                if let userDefaults = UserDefaults.appGroup {
                    userDefaults.removeObject(forKey: AppGroupConstants.finalizedCategoryMappingsKey)
                    userDefaults.removeObject(forKey: AppGroupConstants.finalizedAppMappingsKey)
                    userDefaults.removeObject(forKey: AppGroupConstants.verificationTargetInternalKey)
                    userDefaults.removeObject(forKey: AppGroupConstants.verificationOutcomeKey)
                }

                // Clear standard UserDefaults
                UserDefaults.standard.removeObject(forKey: AppGroupConstants.setupCompletedKey)

                // Reset to fresh start
                self.currentStep = .qrCodeOrManual
                self.isResuming = false
                self.isLoading = false
                print("SetupViewModel: Local state cleared. Starting fresh onboarding.")
            }
        }
    }

    // MARK: - advanceStep
    func advanceStep() {
        self.errorMessage = nil
        self.mappingAlertMessage = nil

        switch currentStep {
        case .welcomeBack:
            // Handled by continueAsRecognizedStudent() / switchToQRFlow()
            return

        case .qrCodeOrManual:
            // Post-QR tap-to-continue: advance to notifications if registration done
            if isUsingQRPath && qrRegistrationComplete {
                currentStep = .notificationPermissionRequest
            }
            // Otherwise handled by chooseQRPath()
            return

        case .qrScanner:
            // Handled by processScannedQR()
            return

        case .confirmQRInfo:
            // Handled by confirmAndVerify()
            return

        case .verifying:
            print("SetupViewModel: Cannot manually advance from .verifying.")
            return

        case .failedVerification:
            print("SetupViewModel: Cannot manually advance from .failedVerification.")
            return

        case .noSimDetected:
            // Handled by the "Try Again" button in NoSimDetectedView — it directly sets currentStep
            return

        case .registrationCelebration:
            currentStep = .deterrentInfo

        case .deterrentInfo:
            currentStep = .notificationPermissionRequest

        case .notificationPermissionRequest:
            // Request notification permission HERE on explicit button press
            isLoading = true
            Task {
                let center = UNUserNotificationCenter.current()
                let settings = await center.notificationSettings()

                // Check if user has already denied - if so, direct them to Settings
                if settings.authorizationStatus == .denied {
                    await MainActor.run {
                        notificationDenied = true
                        errorMessage = "You need to enable notifications in Settings."
                        isLoading = false
                    }
                    return
                }

                let granted = await requestNotificationPermission()
                if granted {
                    print("Notification permission successfully granted.")
                    await MainActor.run {
                        errorMessage = nil
                        notificationDenied = false
                        isLoading = false
                        // Brief celebration before advancing
                        celebrationExpression = "GoldieStick"
                    }
                    try? await Task.sleep(nanoseconds: 800_000_000)
                    await MainActor.run {
                        celebrationExpression = nil
                        currentStep = .screenTimePermissionRequest
                    }
                } else {
                    await MainActor.run {
                        notificationDenied = true
                        errorMessage = "You need to enable notifications in Settings."
                        isLoading = false
                    }
                }
            }
            return

        case .screenTimePermissionRequest:
            // Request permission HERE on explicit button press
            isLoading = true
            Task {
                do {
                    try await restrictionService.requestAuthorization(for: .individual)
                    if restrictionService.currentAuthorizationStatus == .approved {
                        print("Screen Time Permission successfully granted.")
                        errorMessage = nil
                        isLoading = false
                        // Brief celebration before advancing
                        celebrationExpression = "GoldieWink"
                        try? await Task.sleep(nanoseconds: 800_000_000)
                        celebrationExpression = nil
                        currentStep = .locationPermissionRequest
                    } else {
                        // User-friendly message - don't show technical details
                        errorMessage = "Pawse needs Screen Time permission to work during school hours.\n\nTap the button below and select 'Allow' when the prompt appears."
                        // DO NOT advance - user must grant permission
                    }
                } catch {
                    // Don't show raw error to students - keep it simple
                    print("Screen Time permission error: \(error)")
                    errorMessage = "Permission was not granted. Please try again, or else you cannot complete setup!"
                }
                isLoading = false
            }
            return

        case .mappingIntro:
            // Skip the intro slides, go directly to mapping
            print("Skipping mapping intro, starting mapping directly.")
            // If we're here, permission should already be granted
            self.startOrContinueMapping()
            return
            
        case .mappingItemIntro:
            print("Advancing from item intro to item picker.")
            currentStep = .mappingItemPicker
            
        case .mappingItemPicker:
            print("advanceStep() called from .mappingItemPicker. This should be handled by shield interaction flow.")
            break
            
        case .appMappingTransition:
            print("Advancing from app mapping transition. Resuming mapping.")
            startOrContinueMapping()

        case .musicAppSelection:
            print("Advancing from music app selection.")
            processMusicAppSelection()
            
        case .locationPermissionRequest:
            // If already set to needs-Settings, don't re-request
            if locationNeedsSettings {
                return
            }
            isLoading = true
            Task {
                let status = await LocationManager.shared.requestLocationPermissionAsync()
                print("SetupVM: Location authorization status: \(status.rawValue)")

                if status == .authorizedAlways {
                    errorMessage = nil
                    locationNeedsSettings = false
                    isLoading = false
                    celebrationExpression = "GoldieStar"
                    try? await Task.sleep(nanoseconds: 800_000_000)
                    celebrationExpression = nil
                    currentStep = .mappingIntro
                } else if status == .authorizedWhenInUse {
                    locationNeedsSettings = true
                    errorMessage = "You need to set location to 'Always' in Settings."
                } else if status == .denied || status == .restricted {
                    locationNeedsSettings = true
                    errorMessage = "You need to enable location in Settings."
                } else {
                    // Timeout — system prompt likely didn't appear (daemon overload after mapping).
                    // Reset so user can retry; subsequent attempt usually succeeds once daemons settle.
                    errorMessage = "The location prompt didn't appear.\nTap to try again."
                }
                isLoading = false
            }
            return

        case .setupComplete:
            // Skip redundant permission re-validation — the user just passed all
            // permission checks during setup. Re-requesting authorization here adds
            // an extra Screen Time daemon round-trip that delays the transition.
            finishSetup()
            return
        }

        print("Advanced to step: \(currentStep)")
        
    }
    
    // MARK: - goBack
    func goBack() {
        self.errorMessage = nil
        self.mappingAlertMessage = nil
        
        stopPollingTimer()
        
        switch currentStep {
        case .welcomeBack:
            break  // First step for returning students - can't go back

        case .qrCodeOrManual:
            break  // First step - can't go back

        case .qrScanner:
            currentStep = .qrCodeOrManual

        case .confirmQRInfo:
            currentStep = .qrScanner

        case .verifying:
            currentStep = .confirmQRInfo

        case .failedVerification:
            currentStep = .qrScanner

        case .noSimDetected:
            currentStep = .qrCodeOrManual

        case .registrationCelebration:
            break  // Can't go back - already verified

        case .deterrentInfo:
            break  // Can't go back from deterrent — already registered

        case .notificationPermissionRequest:
            break  // Can't go back from first permission — already registered

        case .screenTimePermissionRequest:
            currentStep = .notificationPermissionRequest

        case .mappingIntro:
            currentStep = .locationPermissionRequest

        case .mappingItemIntro:
            currentStep = .mappingIntro

        case .mappingItemPicker:
            currentStep = .mappingItemIntro

        case .appMappingTransition:
            break  // Can't go back mid-mapping

        case .musicAppSelection:
            break  // Can't go back mid-mapping

        case .locationPermissionRequest:
            currentStep = .screenTimePermissionRequest

        case .setupComplete:
            break  // Can't go back from final step
        }
        print("Went back to step: \(currentStep)")
    }

    // MARK: - Welcome Back (IDFV Reconnect)

    /// Called when user taps "Continue as [name]" on WelcomeBackView.
    func continueAsRecognizedStudent() {
        currentStep = .deterrentInfo
    }

    /// Called when user taps "Not [name]?" on WelcomeBackView.
    func switchToQRFlow() {
        let tokenStorage = KeychainTokenStorageService()
        tokenStorage.deleteRecoveryToken()
        tokenStorage.deleteTokens()
        UserDefaults.standard.set(false, forKey: AppGroupConstants.setupCompletedKey)

        welcomeBackFirstName = ""
        welcomeBackStudentName = ""
        welcomeBackSchoolName = nil

        currentStep = .qrCodeOrManual
    }

    // MARK: - Permissions (Screen Time & Notifications)

    /// Re-checks notification permission status after user returns from Settings.
    /// Auto-advances if permission was granted.
    func recheckNotificationPermission() {
        Task {
            let center = UNUserNotificationCenter.current()
            let settings = await center.notificationSettings()
            if settings.authorizationStatus == .authorized {
                await MainActor.run {
                    notificationDenied = false
                    errorMessage = nil
                    currentStep = .screenTimePermissionRequest
                }
            }
        }
    }

    /// Re-checks location permission after user returns from Settings.
    /// Advances if "Always" is granted; shows Goldie's nudge if not yet.
    func recheckLocationPermission() {
        let status = LocationManager.shared.authorizationStatus
        if status == .authorizedAlways {
            locationNeedsSettings = false
            errorMessage = nil
            // Brief celebration before advancing
            celebrationExpression = "GoldieStar"
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 800_000_000)
                celebrationExpression = nil
                currentStep = .mappingIntro
            }
        } else if status != .notDetermined {
            // They opened Settings but didn't set "Always" — nudge them
            errorMessage = "Set location to 'Always' to continue."
        }
    }

    /// Pre-checks location permission when entering the step.
    /// If permission is already determined, sets the correct UI state immediately
    /// instead of waiting for the user to tap a button that won't show a popup.
    func preCheckLocationPermission() {
        let status = LocationManager.shared.authorizationStatus
        if status == .authorizedAlways {
            currentStep = .mappingIntro
        } else if status == .authorizedWhenInUse {
            locationNeedsSettings = true
            errorMessage = "You need to set location to 'Always' in Settings."
        } else if status == .denied || status == .restricted {
            locationNeedsSettings = true
            errorMessage = "You need to enable location in Settings."
        }
        // .notDetermined — default state, show "Allow Location" button
    }

    private func requestNotificationPermission() async -> Bool {
        let center = UNUserNotificationCenter.current()

        // First check current status
        let settings = await center.notificationSettings()

        // If already denied, can't request again - user must go to Settings
        if settings.authorizationStatus == .denied {
            print("Notification permission previously denied - user must enable in Settings")
            return false
        }

        // If already authorized, return true
        if settings.authorizationStatus == .authorized {
            print("Notification permission already granted")
            return true
        }

        // Otherwise, request permission (first time)
        do {
            let granted = try await center.requestAuthorization(options: [.alert, .sound, .badge])
            print("Notification permission granted: \(granted)")
            return granted
        } catch {
            print("Notification permission error: \(error.localizedDescription)")
            return false
        }
    }
    
    func reRequestAuthorization() {
        isLoading = true
        Task {
            do {
                try await restrictionService.requestAuthorization(for: .individual)
                if self.authorizationStatus == .approved {
                    self.showPermissionRevokedAlert = false
                }
            } catch {
                print("Error re-requesting permission: \(error.localizedDescription)")
            }
            isLoading = false
        }
    }
    
    func goBackToPermissionScreen() {
        self.showPermissionRevokedAlert = false
        self.currentStep = .screenTimePermissionRequest
        self.errorMessage = "Pawse requires Screen Time permission to continue."
    }
    
    func updateAuthStatus() {
        self.authorizationStatus = restrictionService.currentAuthorizationStatus
        print("SetupViewModel: Auth status updated to \(self.authorizationStatus)")
    }
    
    func syncAuthorizationStatus() {
        Task {
            print("Forcing a sync of Screen Time authorization status...")
            _ = try? await restrictionService.requestAuthorization(for: .individual)
            print("Sync request complete. The Combine subscriber will now have the latest status.")
        }
    }
    
    private func verifyScreenTimePermission() -> Bool {
        let status = restrictionService.currentAuthorizationStatus
        if status == .approved {
            return true
        } else {
            // If permission is not approved, force the user back to the permission screen
            // and show an error.
            self.currentStep = .screenTimePermissionRequest
            self.errorMessage = "Pawse requires Screen Time permission to continue. Please grant permission."
            return false
        }
    }
    
    // MARK: - SIM Check

    /// Checks if the device has an active cellular plan (SIM with carrier).
    /// Blocks enrollment on iPod touches, WiFi-only iPads, and phones without SIM.
    ///
    /// - Note: `serviceSubscriberCellularProviders` is deprecated in iOS 16 but still
    ///   functional with no direct Apple replacement as of early 2026.
    /// - Returns: `true` if at least one carrier with a mobile country code is present.
    func hasActiveCellularPlan() -> Bool {
        let info = CTTelephonyNetworkInfo()
        guard let providers = info.serviceSubscriberCellularProviders, !providers.isEmpty else {
            return false // No cellular hardware
        }
        return providers.values.contains { $0.mobileCountryCode != nil }
    }

    /// Called when the student acknowledges the no-SIM warning and chooses to continue anyway.
    /// Sets `detectedCellularPlan = false` (reported to backend) and resumes verification.
    func continueWithoutCellularPlan() {
        detectedCellularPlan = false
        silentAutoVerify = true
        Task {
            await attemptVerification()
        }
    }

    // MARK: - Verification
    func attemptVerification() {
        guard canAttemptVerification else {
            print("SetupViewModel: Verification failed - studentId: '\(studentId)', schoolId: '\(selectedSchoolId ?? "nil")', onboardingCode: '\(onboardingCode)'")

            // Provide specific error message based on path
            if isUsingQRPath || scannedQRData != nil {
                // QR code path - only need school and onboarding code
                if selectedSchoolId == nil {
                    self.errorMessage = "School information is missing. Please scan the QR code again."
                } else if onboardingCode.isEmpty {
                    self.errorMessage = "Onboarding code is missing. Please scan the QR code again."
                } else {
                    self.errorMessage = "Missing required information. Please scan the QR code again."
                }
            } else {
                // Manual entry path - need student ID
                if studentId.trimmingCharacters(in: .whitespaces).isEmpty {
                    self.errorMessage = "Please enter your Student ID."
                } else if selectedSchoolId == nil {
                    self.errorMessage = "Please select your school."
                } else if onboardingCode.isEmpty {
                    self.errorMessage = "Please enter your onboarding code."
                } else {
                    self.errorMessage = "Please fill in all fields."
                }
            }

            self.isLoading = false
            return
        }
        guard let registrationInfo = createDeviceRegistrationInfo() else {
            self.isLoading = false
            return
        }
        
        print("SetupViewModel: Attempting verification with onboarding code...")
        guard let schoolId = selectedSchoolId, !onboardingCode.isEmpty else {
            errorMessage = "Missing required information. Please try again."
            return
        }
        self.errorMessage = nil
        self.isLoading = true
        if !silentAutoVerify {
            self.currentStep = .verifying
        }
        
        Task {
            do {
                let response = try await apiService.verifyOnboarding(
                    schoolId: schoolId,
                    studentId: self.studentId,
                    onboardingCode: self.onboardingCode
                )

                self.verifiedUserId = response.userId
                self.confirmedUserName = "\(response.firstName) \(response.lastName)"
                self.confirmedGradeLevel = response.gradeLevel
                self.onboardingSessionToken = response.onboardingSessionToken

                print("Student verification successful.")
                self.isLoading = false

                // Proceed directly to registration
                self.performFinalRegistration {
                    self.silentAutoVerify = false
                    self.qrRegistrationComplete = true
                }
                
            } catch let error as APIError {
                print("SetupViewModel: Verification/Registration failed with APIError: \(error)")
                self.errorMessage = error.localizedDescription

                switch error {
                case .serverError(statusCode: 404, _):
                    self.errorMessage = "Student not found for this school. Please scan the QR code again or contact your administrator."
                case .registrationConflict:
                    self.errorMessage = "This account has already been registered. Please contact your administrator."
                case .badRequest(let msg):
                    self.errorMessage = "Invalid information: \(msg ?? "Please try scanning the QR code again.")"
                case .serverError(_, let msg):
                    self.errorMessage = "A server error occurred: \(msg ?? "Please try again later.")"
                case .networkError(let netErr):
                    self.errorMessage = "Network connection issue: \(netErr.localizedDescription). Please check your connection."
                default:
                    self.errorMessage = "Verification failed. Please try again. (\(error.localizedDescription))"
                    break
                }

                if self.silentAutoVerify {
                    // Stay on welcome screen so Goldie can show the error
                    self.silentAutoVerify = false
                    self.currentStep = .qrCodeOrManual
                } else {
                    self.currentStep = .failedVerification
                }
                self.isLoading = false
            } catch {
                print("SetupViewModel: Unexpected error during verification: \(error)")
                self.errorMessage = "An unexpected error occurred: \(error.localizedDescription)"
                if self.silentAutoVerify {
                    self.silentAutoVerify = false
                    self.currentStep = .qrCodeOrManual
                } else {
                    self.currentStep = .failedVerification
                }
                self.isLoading = false
                self.confirmedUserName = nil
            }
        }
    }
    
    // MARK: - Student Registration
    func performFinalRegistration(onSuccess: @escaping () -> Void = {}) {
        guard let userId = verifiedUserId,
              let deviceInfo = createDeviceRegistrationInfo() else {
            errorMessage = "A problem occurred. Please go back and try again."
            return
        }

        isLoading = true
        if !silentAutoVerify {
            currentStep = .verifying
        }

        Task {
            do {
                let authResponse = try await apiService.registerDevice(userId: userId, deviceInfo: deviceInfo, onboardingSessionToken: self.onboardingSessionToken)

                tokenStorageService.saveAccessToken(token: authResponse.accessToken)
                if let refreshToken = authResponse.refreshToken {
                    tokenStorageService.saveRefreshToken(token: refreshToken)
                    // Store recovery token with iCloud sync for new-device recovery
                    tokenStorageService.saveRecoveryToken(token: refreshToken)
                }
                // Store first name in iCloud Keychain for Welcome Back greeting on reinstall
                tokenStorageService.saveFirstName(authResponse.user.firstName)
                // Store IDFV for clone detection on future device changes
                if let idfv = UIDevice.current.identifierForVendor?.uuidString {
                    tokenStorageService.saveDeviceIdentifier(idfv)
                }
                print("Final device enrollment successful. Tokens saved.")

                // Prefetch policies, domain map, and time in background while student does mapping.
                // No daemon work — just network fetches cached to App Group.
                // By the time setup completes, all data is ready.
                Task {
                    await PolicySynchronizer.shared.prefetchForSetup()

                    // App Attest runs during mapping too (Secure Enclave, separate from Screen Time daemon)
                    if #available(iOS 14.0, *) {
                        let attestService = AppAttestService.shared
                        if attestService.isSupported && !attestService.isAttested {
                            do {
                                try await attestService.performAttestation(apiService: self.apiService as! APIService)
                                print("SetupVM: App Attest completed during mapping")
                            } catch {
                                print("SetupVM: App Attest failed during mapping (non-fatal): \(error.localizedDescription)")
                            }
                        }
                    }
                }

                self.isLoading = false
                onSuccess()  // Let the caller decide what step comes next

            } catch {
                self.isLoading = false
                self.errorMessage = "Could not complete registration. \(error.localizedDescription)"
                if self.silentAutoVerify {
                    self.silentAutoVerify = false
                    self.currentStep = .qrCodeOrManual
                } else {
                    self.currentStep = .failedVerification
                }
            }
        }
    }
    
    func retryIdentification() {
        errorMessage = nil
        scannedQRData = nil
        studentId = ""
        onboardingCode = ""
        currentStep = .qrScanner
    }
    
    // MARK: - Device Registration
    private func createDeviceRegistrationInfo() -> DeviceRegistrationInfo? {
        guard let schoolId = selectedSchoolId else {
            print("Error: Cannot create registration info without a selected school ID.")
            errorMessage = "Please select a school."
            return nil
        }
        
        let deviceId = UIDevice.current.identifierForVendor?.uuidString ?? "UnknownDeviceID-\(UUID().uuidString)"
        let model = Self.deviceModelName()
        let osVersion = UIDevice.current.systemVersion
        let platform = "ios"
        
        return DeviceRegistrationInfo(
            schoolId: schoolId,
            studentIdSchool: self.studentId.trimmingCharacters(in: .whitespaces),
            platformDeviceId: deviceId,
            platform: platform,
            deviceModel: model,
            osVersion: osVersion,
            pushToken: self.pushToken,
            hasCellularPlan: self.detectedCellularPlan
        )
    }

    /// Returns a human-readable device model name (e.g. "iPhone 16 Pro") using the hw.machine sysctl.
    /// Falls back to UIDevice.current.model ("iPhone") if the identifier is unrecognized.
    private static func deviceModelName() -> String {
        var systemInfo = utsname()
        uname(&systemInfo)
        let identifier = withUnsafePointer(to: &systemInfo.machine) {
            $0.withMemoryRebound(to: CChar.self, capacity: 1) {
                String(validatingUTF8: $0) ?? "Unknown"
            }
        }

        let map: [String: String] = [
            // iPhone 17 series / iPhone Air
            "iPhone18,1": "iPhone 17 Pro", "iPhone18,2": "iPhone 17 Pro Max",
            "iPhone18,3": "iPhone 17", "iPhone18,4": "iPhone Air",
            // iPhone 16 series
            "iPhone17,1": "iPhone 16 Pro", "iPhone17,2": "iPhone 16 Pro Max",
            "iPhone17,3": "iPhone 16", "iPhone17,4": "iPhone 16 Plus",
            "iPhone17,5": "iPhone 16e",
            // iPhone 15 series
            "iPhone16,1": "iPhone 15 Pro", "iPhone16,2": "iPhone 15 Pro Max",
            "iPhone15,4": "iPhone 15", "iPhone15,5": "iPhone 15 Plus",
            // iPhone 14 series
            "iPhone15,2": "iPhone 14 Pro", "iPhone15,3": "iPhone 14 Pro Max",
            "iPhone14,7": "iPhone 14", "iPhone14,8": "iPhone 14 Plus",
            // iPhone 13 series
            "iPhone14,2": "iPhone 13 Pro", "iPhone14,3": "iPhone 13 Pro Max",
            "iPhone14,5": "iPhone 13", "iPhone14,4": "iPhone 13 mini",
            // iPhone 12 series
            "iPhone13,3": "iPhone 12 Pro", "iPhone13,4": "iPhone 12 Pro Max",
            "iPhone13,2": "iPhone 12", "iPhone13,1": "iPhone 12 mini",
            // iPhone 11 series
            "iPhone12,3": "iPhone 11 Pro", "iPhone12,5": "iPhone 11 Pro Max",
            "iPhone12,1": "iPhone 11",
            // iPhone SE
            "iPhone14,6": "iPhone SE (3rd gen)", "iPhone12,8": "iPhone SE (2nd gen)",
            // iPad Pro
            "iPad16,3": "iPad Pro 13\" (M4)", "iPad16,4": "iPad Pro 13\" (M4)",
            "iPad16,5": "iPad Pro 11\" (M4)", "iPad16,6": "iPad Pro 11\" (M4)",
            "iPad14,5": "iPad Pro 12.9\" (M2)", "iPad14,6": "iPad Pro 12.9\" (M2)",
            "iPad14,3": "iPad Pro 11\" (M2)", "iPad14,4": "iPad Pro 11\" (M2)",
            // iPad Air
            "iPad14,8": "iPad Air 13\" (M2)", "iPad14,9": "iPad Air 13\" (M2)",
            "iPad14,10": "iPad Air 11\" (M2)", "iPad14,11": "iPad Air 11\" (M2)",
            // iPad
            "iPad13,18": "iPad (10th gen)", "iPad13,19": "iPad (10th gen)",
            // iPad mini
            "iPad14,1": "iPad mini (6th gen)", "iPad14,2": "iPad mini (6th gen)",
            // Simulator
            "x86_64": "Simulator", "arm64": "Simulator"
        ]

        return map[identifier] ?? "Apple \(UIDevice.current.model) (\(identifier))"
    }

    // MARK: - Validate Permissions
    func validatePermissions(andThen successAction: @escaping () -> Void) {
        isLoading = true
        
        Task {
            // Force a sync with the OS to get the latest, non-stale status.
            try? await restrictionService.requestAuthorization(for: .individual)
            
            if restrictionService.currentAuthorizationStatus == .approved {
                print("Permission check passed. Proceeding to mapping verification.")
                successAction()
            } else {
                print("Permission check failed. Status is not .approved. Showing alert.")
                self.showPermissionRevokedAlert = true
            }
            isLoading = false
        }
    }
    
    // MARK: - Iterative Mapping (Lightweight Daemon Ops)

    /// Entry point for the mapping flow. Shows picker for the current item.
    /// Clears any shields from the previous iteration before showing the picker.
    func startOrContinueMapping() {
        invalidateMappingTimeoutTimer()
        mappingAlertMessage = nil

        // Full reset of the previous cycle's mapping store.
        // clearAllSettings() is an atomic daemon-side reset — more thorough than nil-ing properties.
        restrictionService.clearCurrentMappingStore()

        pickerSelection = FamilyActivitySelection(includeEntireCategory: true)

        if currentMappingIndex == -1 {
            currentMappingIndex = 0
        }

        guard currentMappingIndex < itemsToMap.count else {
            // All items mapped and verified — finalize
            finalizeAndCompleteMappings()
            return
        }

        // Prepare a fresh named store for this cycle.
        // Each cycle gets its own daemon-side store to avoid state accumulation.
        restrictionService.prepareMappingStore(cycleIndex: mappingStoreIndex)
        mappingStoreIndex += 1

        mappingProgressState = .awaitingPickerSelection
        print("Mapping — Picking item at index \(self.currentMappingIndex): \(self.currentItem?.userPromptName ?? "N/A") (store: PawseMapping\(mappingStoreIndex - 1))")
        currentStep = .mappingItemPicker
    }

    // MARK: - Confirm Picker Selection → Shield Single Item

    /// Validates the picker selection, shields that single item, and transitions
    /// to the verification screen. Exactly 1 daemon write operation.
    func confirmPickerSelection() {
        guard let currentItem = self.currentItem else {
            mappingAlertMessage = "Error: No current item to map. Please restart setup."
            return
        }

        do {
            if currentItem.type == .category {
                guard pickerSelection.categoryTokens.count == 1,
                      let token = pickerSelection.categoryTokens.first else {
                    throw MappableError.incorrectSelectionCount
                }

                // Save full selection (with app tokens) for the icon grid UI BEFORE stripping
                confirmedSelectionForShielding = pickerSelection

                // Check if the category has any installed apps for shield verification
                if pickerSelection.applicationTokens.isEmpty {
                    // No apps in this category — can't do shield-verify.
                    // Store the token data for potential acceptance, then prompt the user.
                    let tokenData = try JSONEncoder().encode(token)
                    itemsToMap[currentMappingIndex].pickedTokenData = tokenData

                    print("Mapping — '\(currentItem.key)' has no installed apps, prompting user")
                    mappingProgressState = .emptyCategoryDetected
                    return
                }

                // Strip individual apps and web domains — we only need the category token.
                // This keeps the daemon focused on the category rule, not 50+ individual items.
                pickerSelection.applicationTokens = []
                pickerSelection.webDomainTokens = []

                let tokenData = try JSONEncoder().encode(token)
                itemsToMap[currentMappingIndex].pickedTokenData = tokenData

                // Write verification keys BEFORE shielding
                writeVerificationKeys(for: currentItem)

                // Shield single category — 1 daemon write on the fresh mapping store
                restrictionService.shieldSingleCategory(token: token)

            } else {
                guard pickerSelection.applicationTokens.count == 1,
                      pickerSelection.categoryTokens.isEmpty,
                      let token = pickerSelection.applicationTokens.first else {
                    throw MappableError.incorrectSelectionCount
                }

                // Strip web domains — not needed for app verification
                pickerSelection.webDomainTokens = []

                let tokenData = try JSONEncoder().encode(token)
                itemsToMap[currentMappingIndex].pickedTokenData = tokenData

                // Write verification keys BEFORE shielding
                writeVerificationKeys(for: currentItem)

                // Shield single application — 1 daemon write on the fresh mapping store
                restrictionService.shieldSingleApplication(token: token)
            }
        } catch {
            mappingAlertMessage = "Please select exactly one \(currentItem.type) for this item."
            return
        }

        print("Mapping — Shielded '\(currentItem.key)', awaiting user verification")

        // For non-category items, save the selection now (categories saved earlier before stripping)
        if currentItem.type != .category {
            confirmedSelectionForShielding = pickerSelection
        }

        mappingAlertMessage = nil
        mappingProgressState = .awaitingShieldInteraction
        startPollingTimer()
        startMappingTimeoutTimer()
    }

    /// Writes verification target keys to App Group UserDefaults for the shield extensions.
    private func writeVerificationKeys(for item: MappableItem) {
        guard let userDefaults = UserDefaults.appGroup else { return }

        // Clear previous outcome
        userDefaults.removeObject(forKey: AppGroupConstants.verificationOutcomeKey)
        userDefaults.removeObject(forKey: AppGroupConstants.verificationOutcomeForInternalKeyKey)
        userDefaults.removeObject(forKey: AppGroupConstants.verificationOutcomeTokenDataKey)

        // Write current verification target
        userDefaults.set(item.key, forKey: AppGroupConstants.verificationTargetInternalKey)
        if item.type == .application {
            userDefaults.set(item.expectedBundleId, forKey: AppGroupConstants.verificationExpectedBundleIdKey)
        } else {
            userDefaults.removeObject(forKey: AppGroupConstants.verificationExpectedBundleIdKey)
        }
    }

    // MARK: - Check Shield Outcome

    /// Reads the verification outcome written by ShieldActionExtension.
    /// On success: clears shields (1 lightweight daemon write) and advances to next item.
    func checkShieldInteractionOutcome() {
        invalidateMappingTimeoutTimer()
        guard let currentItem = self.currentItem else {
            mappingAlertMessage = "Error: No current context for processing outcome."
            return
        }

        mappingProgressState = .processingShieldOutcome

        guard let userDefaults = UserDefaults.appGroup,
              let outcome = userDefaults.string(forKey: AppGroupConstants.verificationOutcomeKey),
              let outcomeInternalKey = userDefaults.string(forKey: AppGroupConstants.verificationOutcomeForInternalKeyKey),
              outcomeInternalKey == currentItem.key,
              outcome == "confirmed_match" else {

            mappingAlertMessage = "Hmm, that didn't work. \n\nPlease make sure you open the correct app."
            mappingProgressState = .shieldInteractionFailed
            return
        }

        // Success! Use the pickedTokenData from the picker selection — the shield
        // config extension confirmed it's correct, so we trust the picker's token.
        guard let tokenData = currentItem.pickedTokenData else {
            mappingAlertMessage = "Error: Missing token data. Please re-pick this item."
            mappingProgressState = .shieldInteractionFailed
            return
        }

        if currentItem.type == .category {
            tempFinalizedCategoryMappings[currentItem.key] = tokenData
        } else {
            tempFinalizedAppMappings[currentItem.key] = tokenData
        }
        itemsToMap[currentMappingIndex].mappedTokenData = tokenData

        print("Mapping — Verified '\(currentItem.key)' successfully")

        // Shields stay up until the next cycle starts (startOrContinueMapping clears them)
        currentMappingIndex += 1

        // Show transition screen once when moving from categories to individual apps.
        if let next = self.currentItem, next.type == .application, !hasShownAppTransition {
            hasShownAppTransition = true
            print("Categories complete. Showing app mapping transition.")
            currentStep = .appMappingTransition
            return
        }

        // Show music selection once, right before music app mapping begins.
        if let next = self.currentItem, musicAppsToChooseFrom.contains(where: { $0.key == next.key }), !hasShownMusicSelection {
            hasShownMusicSelection = true
            print("Individual apps complete. Proceeding to music app selection.")
            currentStep = .musicAppSelection
            return
        }

        startOrContinueMapping()
    }

    // MARK: - Retry & Recovery

    /// Retry verification: user opened the wrong app. Just reset and re-poll.
    /// No shield mutations — the single-item shield stays applied.
    func retryVerification() {
        print("Mapping — Retrying verification for '\(currentItem?.key ?? "N/A")'")
        stopPollingTimer()

        // Clear the stale outcome so we can poll again
        UserDefaults.appGroup?.removeObject(forKey: AppGroupConstants.verificationOutcomeKey)
        UserDefaults.appGroup?.removeObject(forKey: AppGroupConstants.verificationOutcomeForInternalKeyKey)
        UserDefaults.appGroup?.removeObject(forKey: AppGroupConstants.verificationOutcomeTokenDataKey)
        mappingAlertMessage = nil
        mappingProgressState = .awaitingShieldInteraction
        startPollingTimer()
        startMappingTimeoutTimer()
    }

    /// Re-pick: user picked the wrong item from the picker. Go back to picker.
    /// Clears the current shield (1 lightweight daemon write).
    func rePickCurrentItem() {
        print("Mapping — Re-picking item '\(currentItem?.key ?? "N/A")'")
        stopPollingTimer()
        invalidateMappingTimeoutTimer()

        // Full reset of current mapping store — atomic daemon-side clear
        restrictionService.clearCurrentMappingStore()

        // Prepare a fresh store for the re-pick attempt
        restrictionService.prepareMappingStore(cycleIndex: mappingStoreIndex)
        mappingStoreIndex += 1

        // Go back to picker for this item
        itemsToMap[currentMappingIndex].pickedTokenData = nil
        itemsToMap[currentMappingIndex].mappedTokenData = nil
        pickerSelection = FamilyActivitySelection(includeEntireCategory: true)
        mappingAlertMessage = nil
        mappingProgressState = .awaitingPickerSelection
    }
    
    // MARK: - Empty Category Handling

    /// Accepts an empty category mapping without shield verification.
    /// Used when the student has no apps installed in a category and can't access the App Store.
    /// The token from the picker is stored directly — unverified but from Apple's native UI.
    func acceptEmptyCategoryMapping() {
        guard let currentItem = self.currentItem,
              currentItem.type == .category,
              let tokenData = currentItem.pickedTokenData else {
            print("Mapping — Cannot accept empty category: missing context")
            return
        }

        print("Mapping — Accepting '\(currentItem.key)' without verification (no installed apps)")
        tempFinalizedCategoryMappings[currentItem.key] = tokenData
        itemsToMap[currentMappingIndex].mappedTokenData = tokenData
        currentMappingIndex += 1

        // Check for transitions (categories → apps, apps → music)
        if let next = self.currentItem, next.type == .application, !hasShownAppTransition {
            hasShownAppTransition = true
            currentStep = .appMappingTransition
            return
        }

        if let next = self.currentItem, musicAppsToChooseFrom.contains(where: { $0.key == next.key }), !hasShownMusicSelection {
            hasShownMusicSelection = true
            currentStep = .musicAppSelection
            return
        }

        startOrContinueMapping()
    }

    /// Retry after the student installs an app in the empty category.
    /// Returns to the picker so the category is re-selected with fresh tokens
    /// that include the newly installed app (fixes the icon grid showing stale data).
    func retryEmptyCategoryWithInstall() {
        guard let currentItem = self.currentItem,
              currentItem.type == .category else {
            print("Mapping — Cannot retry empty category: missing context")
            return
        }

        print("Mapping — Returning '\(currentItem.key)' to picker after app install")

        mappingAlertMessage = nil
        mappingProgressState = .awaitingPickerSelection
    }

    // MARK: - Skip App Mapping

    /// Skips the current app mapping when a student doesn't have the app installed.
    /// Only allowed for music apps - system apps like Safari/Messages cannot be skipped.
    func skipCurrentAppMapping() {
        guard let currentItem = currentItem, currentItem.type == .application else {
            print("SetupVM: Cannot skip - current item is not an application")
            return
        }

        // Only allow skipping music apps, not system apps
        guard musicAppsToChooseFrom.contains(where: { $0.key == currentItem.key }) else {
            print("SetupVM: Cannot skip '\(currentItem.userPromptName)' - only music apps can be skipped")
            return
        }

        print("SetupVM: Skipping music app mapping for '\(currentItem.userPromptName)' - user doesn't have it installed")

        // Remove the current item from itemsToMap
        itemsToMap.remove(at: currentMappingIndex)

        // Don't increment index since we removed the current item
        // The next item is now at the same index
        startOrContinueMapping()
    }

    // MARK: - Music Mapping
    func processMusicAppSelection() {
        print("Processing music app selection. User selected \(self.selectedMusicAppKeys.count) apps.")

        // Filter the main itemsToMap array, keeping all non-music apps AND the selected music apps.
        itemsToMap = itemsToMap.filter { item in
            // If the item is not a music app, always keep it.
            if !musicAppsToChooseFrom.contains(where: { $0.key == item.key }) {
                return true
            }
            // If it IS a music app, only keep it if its key is in our selected set.
            return selectedMusicAppKeys.contains(item.key)
        }

        // Now that the list is filtered, resume the normal mapping loop.
        // The loop will now naturally map only the items left in the array.
        startOrContinueMapping()
    }
    
    // MARK: - Timers
    private func startMappingTimeoutTimer() {
        invalidateMappingTimeoutTimer()
        mappingTimeoutTimer = Timer.scheduledTimer(withTimeInterval: 90.0, repeats: false) { [weak self] _ in
            print("SetupVM: Mapping timeout occurred.")
            self?.handleMappingTimeout()
        }
    }
    
    private func invalidateMappingTimeoutTimer() {
        mappingTimeoutTimer?.invalidate()
        mappingTimeoutTimer = nil
    }
    
    private func handleMappingTimeout() {
        print("SetupVM: Handling mapping timeout.")
        DispatchQueue.main.async {
            guard self.mappingProgressState == .awaitingShieldInteraction else {
                return
            }
            self.stopPollingTimer()
            self.mappingAlertMessage = "Verification timed out. Please open the correct app to verify."
            self.mappingProgressState = .shieldInteractionFailed
        }
    }
    
    // MARK: - Finalize Mappings
    private func finalizeAndCompleteMappings() {
        stopPollingTimer()
        invalidateMappingTimeoutTimer()

        mappingStoreIndex = 0
        mappingProgressState = .allMappingsComplete
        mappingUserPrompt = ""
        print("SetupVM: All items mapped. Finalizing setup.")

        // Clean up verification UserDefaults keys
        let keysToRemove = [
            AppGroupConstants.verificationTargetInternalKey,
            AppGroupConstants.verificationExpectedDisplayNameKey,
            AppGroupConstants.verificationExpectedBundleIdKey,
            AppGroupConstants.verificationOutcomeKey,
            AppGroupConstants.verificationOutcomeForInternalKeyKey,
            AppGroupConstants.verificationOutcomeTokenDataKey,
            AppGroupConstants.lastMappingNotificationIdKey
        ]
        keysToRemove.forEach { UserDefaults.appGroup?.removeObject(forKey: $0) }

        // Remove any lingering mapping notifications
        UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: ["pawse.mapping.return"])

        guard let userDefaults = UserDefaults.appGroup else {
            errorMessage = "Critical Error: Cannot save final mappings. App Group unavailable."
            return
        }
        
        do {
            for item in itemsToMap where item.isMapped {
                if item.type == .category {
                    // It's a standard category.
                    tempFinalizedCategoryMappings[item.key] = item.mappedTokenData!
                } else {
                    // It's a standard single app.
                    tempFinalizedAppMappings[item.key] = item.mappedTokenData!
                }
            }
            
            // Save the standard mappings.
            let categoryMapData = try JSONEncoder().encode(tempFinalizedCategoryMappings)
            userDefaults.set(categoryMapData, forKey: AppGroupConstants.finalizedCategoryMappingsKey)
            
            let appMapData = try JSONEncoder().encode(tempFinalizedAppMappings)
            userDefaults.set(appMapData, forKey: AppGroupConstants.finalizedAppMappingsKey)

            print("SetupVM: Successfully saved finalized mappings to App Group UserDefaults.")

            // Stagger store cleanup and wait for daemons to settle before the location
            // permission step. Rapid clearAllSettings() calls cause LaunchServices
            // rate-limiting (error -54), and residual daemon pressure can prevent the
            // system location dialog from appearing.
            Task { @MainActor in
                await restrictionService.cleanupAllMappingStoresStaggered()
                try? await Task.sleep(nanoseconds: 2_000_000_000) // 2s daemon settle after cleanup
                self.currentStep = .setupComplete
            }
            
        } catch {
            print("SetupVM: Failed to encode or save finalized mappings: \(error.localizedDescription)")
            errorMessage = "Critical Error: Could not save your selections. Please try setup again."
        }
    }
    
    func finishSetup() {
        print("Setup is complete. Exiting setup flow.")

        UserDefaults.standard.set(true, forKey: AppGroupConstants.setupCompletedKey)

        // Lightweight post-setup work. Heavy fetches (policies, domain map, time sync,
        // App Attest) were already done during mapping via prefetchForSetup().
        Task {
            // Report setup complete — sets initial Compliant status on teacher dashboard
            do {
                try await apiService.reportSetupComplete()
                print("SetupVM: Successfully reported setup completion to backend")
            } catch {
                print("SetupVM: Failed to report setup completion: \(error.localizedDescription)")
            }

            // Start HeartbeatScheduler (sends first heartbeat)
            await HeartbeatScheduler.shared.start()

            // Start GeofenceManager — geofence boundary was cached during prefetch,
            // so it just starts region monitoring (hardware-accelerated, zero battery).
            // GPS burst is deferred to avoid overlapping with daemon work.
            _ = await GeofenceManager.shared
        }

        _onSetupCompleteAction?()
    }
    
    func viewDidDisappear() {
        print("SetupFlowView disappeared. Stopping all timers.")
        stopPollingTimer()
        invalidateMappingTimeoutTimer()
        mappingStoreIndex = 0
        // Delay mapping store cleanup to avoid competing with PolicyEngine's daemon I/O
        // that fires immediately when the dashboard appears. The stores are inert once
        // setup completes — deferring 5s lets the initial policy sync finish first.
        DispatchQueue.main.asyncAfter(deadline: .now() + 5.0) { [restrictionService] in
            print("SetupFlowView: Deferred cleanup of mapping stores.")
            restrictionService.cleanupAllMappingStores()
        }
    }
    
    // MARK: - Outcome Detection (Darwin Notification + Foreground Check)

    /// Darwin notification name posted by ShieldActionExtension after writing outcome.
    private static let darwinOutcomeName = "com.pawse.shield.outcomeReady" as CFString

    /// Cancellables scoped to the outcome listening lifecycle.
    private var outcomeCancellables = Set<AnyCancellable>()

    /// Starts listening for shield interaction outcomes via three channels:
    /// 1. **Darwin notification** — instant cross-process signal from ShieldActionExtension
    /// 2. **Foreground return** — check when app becomes active (backup)
    /// Starts event-driven outcome listeners (Darwin notification + foreground return).
    private func startPollingTimer() {
        stopPollingTimer()
        print("SetupViewModel: Starting outcome listeners (Darwin + foreground).")

        // 1. Darwin notification → local relay → outcome check
        //    Registered once; the C callback bridges to local NotificationCenter.
        registerDarwinOutcomeObserver()

        NotificationCenter.default.publisher(for: .shieldOutcomeReady)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] _ in
                self?.checkForOutcomeSignal(source: "darwin")
            }
            .store(in: &outcomeCancellables)

        // 2. Foreground return — immediate check when user comes back to the app
        NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)
            .receive(on: DispatchQueue.main)
            .sink { [weak self] _ in
                self?.checkForOutcomeSignal(source: "foreground")
            }
            .store(in: &outcomeCancellables)
    }

    /// Stops all outcome listeners and cleans up.
    private func stopPollingTimer() {
        if !outcomeCancellables.isEmpty {
            print("SetupViewModel: Stopping outcome listeners.")
        }
        outcomeCancellables.removeAll()
        unregisterDarwinOutcomeObserver()

        // Clear badge when we're done listening
        DispatchQueue.main.async {
            UIApplication.shared.applicationIconBadgeNumber = 0
        }
    }

    /// Single entry point for all outcome detection channels.
    /// Reads UserDefaults and processes the outcome if found.
    private func checkForOutcomeSignal(source: String) {
        guard mappingProgressState == .awaitingShieldInteraction else {
            return
        }

        guard let userDefaults = UserDefaults.appGroup else { return }

        guard let outcome = userDefaults.string(forKey: AppGroupConstants.verificationOutcomeKey) else {
            return
        }

        stopPollingTimer()
        print("SetupViewModel: Outcome '\(outcome)' detected via \(source).")

        // Brief loading state so the user sees verification happening
        self.mappingProgressState = .processingShieldOutcome

        DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) {
            if outcome == "confirmed_match" {
                self.checkShieldInteractionOutcome()
            } else if outcome == "mismatch_retry" {
                print("Shield interaction outcome was a mismatch. Showing failure screen.")
                self.mappingProgressState = .shieldInteractionFailed
            }
        }
    }

    // MARK: - Darwin Notification Bridge

    /// Registers a Darwin notification observer that relays to local NotificationCenter.
    /// Darwin notifications are kernel-level cross-process signals — no data, just a ping.
    private func registerDarwinOutcomeObserver() {
        CFNotificationCenterAddObserver(
            CFNotificationCenterGetDarwinNotifyCenter(),
            Unmanaged.passUnretained(self).toOpaque(),
            darwinOutcomeCallback,
            Self.darwinOutcomeName,
            nil,
            .deliverImmediately
        )
    }

    private func unregisterDarwinOutcomeObserver() {
        CFNotificationCenterRemoveObserver(
            CFNotificationCenterGetDarwinNotifyCenter(),
            Unmanaged.passUnretained(self).toOpaque(),
            CFNotificationName(Self.darwinOutcomeName),
            nil
        )
    }

    enum MappableError: Error {
        case incorrectSelectionCount
    }

    // MARK: - QR Code Onboarding Methods

    func chooseQRPath() {
        print("SetupViewModel: User chose QR code path")
        isUsingQRPath = true
        currentStep = .qrScanner
    }

    func processScannedQR(_ qrData: QROnboardingData) {
        print("SetupViewModel: Processing scanned QR data")
        scannedQRData = qrData

        // Auto-populate fields from QR code
        selectedSchoolId = qrData.schoolId
        studentId = qrData.student.studentId ?? ""
        onboardingCode = qrData.student.onboardingCode

        // Build full name with middle name if available
        if let middleName = qrData.student.middleName, !middleName.isEmpty {
            confirmedUserName = "\(qrData.student.firstName) \(middleName) \(qrData.student.lastName)"
        } else {
            confirmedUserName = "\(qrData.student.firstName) \(qrData.student.lastName)"
        }

        confirmedGradeLevel = qrData.student.gradeLevel

        print("SetupViewModel: QR data parsed - School: \(qrData.schoolName), Student: \(confirmedUserName ?? "unknown"), Student ID: \(studentId)")

        // Go directly to confirmation screen
        currentStep = .confirmQRInfo
    }

    func goBackToQRScanner() {
        print("SetupViewModel: User wants to scan QR again")
        scannedQRData = nil
        studentId = ""
        currentStep = .qrScanner
    }

    func confirmAndVerify() {
        print("SetupViewModel: User confirmed QR info, attempting verification")
        guard let qrData = scannedQRData else {
            errorMessage = "QR data missing. Please scan again."
            return
        }

        // Use the same verification flow as manual entry
        currentStep = .verifying
        Task {
            await attemptVerification()
        }
    }

    /// When true, verification and registration happen silently without
    /// navigating to intermediate screens (verifying spinner, celebration).
    private var silentAutoVerify = false

    /// Set to true when QR path registration completes successfully.
    /// The QR screen shows "tap to continue" — tapping advances to notifications.
    @Published var qrRegistrationComplete = false

    /// Processes scanned QR data and runs verification + registration silently.
    /// The user stays on the Goldie welcome screen while API calls happen, then
    /// goes directly to the first permission screen on success.
    func processAndAutoVerifyQR(_ qrData: QROnboardingData) {
        print("SetupViewModel: Auto-verifying QR data (silent mode)")
        scannedQRData = qrData

        // Auto-populate fields from QR code
        selectedSchoolId = qrData.schoolId
        studentId = qrData.student.studentId ?? ""
        onboardingCode = qrData.student.onboardingCode
        isUsingQRPath = true

        // Build full name
        if let middleName = qrData.student.middleName, !middleName.isEmpty {
            confirmedUserName = "\(qrData.student.firstName) \(middleName) \(qrData.student.lastName)"
        } else {
            confirmedUserName = "\(qrData.student.firstName) \(qrData.student.lastName)"
        }
        confirmedGradeLevel = qrData.student.gradeLevel

        // Block enrollment on devices without an active cellular plan (iPod touch,
        // WiFi-only iPad, phone with no SIM). Check BEFORE any network traffic.
        guard hasActiveCellularPlan() else {
            currentStep = .noSimDetected
            return
        }

        // Run verification silently (don't navigate to .verifying screen)
        silentAutoVerify = true
        Task {
            await attemptVerification()
        }
    }

    /// Handle universal link from web (when QR scanned from Camera app)
    func handleUniversalLink(_ url: URL) {
        print("SetupViewModel: Handling universal link: \(url)")

        guard let qrData = QROnboardingData.extractFromURL(url) else {
            print("SetupViewModel: Failed to extract QR data from URL")
            return
        }

        // If already in setup flow, process the QR data
        if currentStep == .qrScanner || currentStep == .qrCodeOrManual {
            processScannedQR(qrData)
        }
        // Otherwise, store it and navigate to the right step
        else {
            processScannedQR(qrData)
            // User will be at enterStudentId step
        }
    }
}

