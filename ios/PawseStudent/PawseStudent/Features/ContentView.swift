/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ContentView.swift
 * @description Root app view managing authentication state and routing
 *              between SetupFlowView (onboarding) and MainTabView (dashboard).
 * @module Features
 */

import SwiftUI
import UIKit
import FamilyControls

// MARK: - ContentView

/// Root app view managing authentication state and view routing.
///
/// ContentView is the top-level container that determines which flow to show:
/// - **SetupFlowView**: If user is not registered or setup is incomplete
/// - **MainTabView**: If user is authenticated and setup is complete
///
/// Owns the AppServices instance that is passed to all child views.
/// Validates stored tokens on launch and handles session invalidation.
struct ContentView: View {
    /// Shared services container (API, restrictions, tokens)
    @StateObject private var appServices = AppServices()

    /// Whether the user has a valid authentication token
    @State private var isRegistered: Bool
    /// Whether the user has completed the onboarding setup flow
    @State private var isSetupComplete: Bool
    /// Whether a device change was detected (clone or iCloud recovery)
    @State private var needsDeviceTransfer: Bool
    /// Whether an iCloud recovery token was found and needs async exchange
    @State private var pendingICloudRecovery: Bool
    /// Whether the app is currently restoring a session from iCloud recovery
    @State private var isRecovering: Bool = false
    /// True if setup was already complete when ContentView was created.
    /// When false (setup completed this session), token validation is skipped on first sync.
    private let wasSetupCompleteAtLaunch: Bool

    /// Initializes ContentView by checking stored authentication state
    /// and detecting device changes (clone/restore scenarios).
    ///
    /// 4-step decision chain:
    /// 1. Existing session with setup complete — check for device mismatch (iCloud backup restore)
    /// 2. Has token but setup incomplete — resume setup (IDFV reconnect already populated tokens)
    /// 3. No tokens — will try IDFV reconnect in .task, then iCloud recovery, then QR
    init() {
        let tokenStorage = KeychainTokenStorageService()
        let hasToken = tokenStorage.getAccessToken() != nil
        let setupComplete = UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey)

        if hasToken && setupComplete {
            // Step 1: Existing session — check for device mismatch (iCloud backup restore)
            let currentIDFV = UIDevice.current.identifierForVendor?.uuidString
            let storedIDFV = tokenStorage.getDeviceIdentifier()
            let deviceChanged = storedIDFV != nil && currentIDFV != nil && storedIDFV != currentIDFV

            if deviceChanged {
                print("ContentView: Device mismatch — iCloud backup restore to new phone")
                self._isRegistered = State(initialValue: true)
                self._isSetupComplete = State(initialValue: false)
                self._needsDeviceTransfer = State(initialValue: true)
                self._pendingICloudRecovery = State(initialValue: false)
                self.wasSetupCompleteAtLaunch = false
            } else {
                print("ContentView: Existing session — validating")
                self._isRegistered = State(initialValue: true)
                self._isSetupComplete = State(initialValue: true)
                self._needsDeviceTransfer = State(initialValue: false)
                self._pendingICloudRecovery = State(initialValue: false)
                self.wasSetupCompleteAtLaunch = true
            }
        } else if hasToken && !setupComplete {
            // Has token but setup incomplete — resume setup
            print("ContentView: Token found, setup incomplete — resuming")
            self._isRegistered = State(initialValue: true)
            self._isSetupComplete = State(initialValue: false)
            self._needsDeviceTransfer = State(initialValue: false)
            self._pendingICloudRecovery = State(initialValue: false)
            self.wasSetupCompleteAtLaunch = false
        } else {
            // No tokens — will try IDFV reconnect, iCloud recovery, then QR
            let hasRecoveryToken = tokenStorage.getRecoveryToken() != nil
            print("ContentView: No session — will try IDFV reconnect (iCloud recovery: \(hasRecoveryToken))")
            self._isRegistered = State(initialValue: false)
            self._isSetupComplete = State(initialValue: false)
            self._needsDeviceTransfer = State(initialValue: false)
            self._pendingICloudRecovery = State(initialValue: hasRecoveryToken)
            self.wasSetupCompleteAtLaunch = false
        }
    }

    var body: some View {
        Group {
            if isRecovering {
                VStack(spacing: 20) {
                    ProgressView()
                        .scaleEffect(1.5)
                        .tint(.white)
                    Text("Restoring your session...")
                        .font(.system(size: 16, weight: .medium, design: .rounded))
                        .foregroundColor(.white.opacity(0.7))
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(
                    LinearGradient(
                        colors: [Color.websiteDarkPurple1, Color.websiteDarkPurple2, Color.websiteDarkPurple3],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                    .ignoresSafeArea()
                )
            } else if needsDeviceTransfer {
                ProgressView("Updating device...")
                    .foregroundColor(.white)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(
                        LinearGradient(
                            colors: [Color.websiteDarkPurple1, Color.websiteDarkPurple2, Color.websiteDarkPurple3],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        ).ignoresSafeArea()
                    )
                    .task {
                        do {
                            let deviceId = UIDevice.current.identifierForVendor?.uuidString ?? "Unknown"
                            let osVersion = UIDevice.current.systemVersion
                            let deviceModel = UIDevice.current.model
                            let pushToken = PushNotificationManager.shared.pushToken
                            try await appServices.apiService.transferDevice(
                                platformDeviceId: deviceId,
                                platform: "ios",
                                deviceModel: deviceModel,
                                osVersion: osVersion,
                                pushToken: pushToken
                            )
                            let idfv = UIDevice.current.identifierForVendor?.uuidString ?? ""
                            appServices.tokenStorageService.saveDeviceIdentifier(idfv)
                        } catch {
                            print("ContentView: Device transfer failed — \(error)")
                        }
                        await MainActor.run {
                            needsDeviceTransfer = false
                        }
                    }
            } else if isRegistered && isSetupComplete {
                MainTabView(
                    isRegistered: $isRegistered,
                    appServices: appServices
                )
                .transition(.asymmetric(insertion: .opacity, removal: .identity))
            } else {
                SetupFlowView(
                    isRegistered: $isRegistered,
                    isSetupComplete: $isSetupComplete,
                    appServices: appServices
                )
                .transition(.asymmetric(insertion: .identity, removal: .opacity))
            }
        }
        .task {
            if !isRegistered && !isSetupComplete {
                // Step 2: Try IDFV reconnect (same device reinstall)
                do {
                    let response = try await APIService.shared.reconnectDevice()
                    print("ContentView: IDFV reconnect succeeded — \(response.user.firstName)")

                    let tokenStorage = KeychainTokenStorageService()
                    tokenStorage.saveAccessToken(token: response.accessToken)
                    if let refreshToken = response.refreshToken {
                        tokenStorage.saveRefreshToken(token: refreshToken)
                        tokenStorage.saveRecoveryToken(token: refreshToken)
                    }
                    tokenStorage.saveFirstName(response.user.firstName)
                    let idfv = UIDevice.current.identifierForVendor?.uuidString ?? ""
                    tokenStorage.saveDeviceIdentifier(idfv)
                    UserDefaults.appGroup?.set(AppGroupConstants.serverBaseURL, forKey: AppGroupConstants.apiBaseUrlKey)

                    await MainActor.run {
                        isRegistered = true
                        isSetupComplete = false
                    }
                    return
                } catch {
                    print("ContentView: IDFV reconnect failed — \(error)")
                }

                // Step 3: Try iCloud recovery (new device, same iCloud account)
                if pendingICloudRecovery {
                    isRecovering = true
                    let tokenStorage = KeychainTokenStorageService()
                    if let recoveryToken = tokenStorage.getRecoveryToken() {
                        tokenStorage.saveRefreshToken(token: recoveryToken)
                        do {
                            _ = try await appServices.apiService.fetchUserProfile()
                            print("ContentView: iCloud recovery succeeded")
                            let idfv = UIDevice.current.identifierForVendor?.uuidString ?? ""
                            tokenStorage.saveDeviceIdentifier(idfv)
                            await MainActor.run {
                                isRegistered = true
                                needsDeviceTransfer = true
                            }
                        } catch {
                            print("ContentView: iCloud recovery failed — \(error)")
                            tokenStorage.deleteTokens()
                        }
                    }
                    pendingICloudRecovery = false
                    isRecovering = false
                }
                // Step 4: Nothing worked — QR flow (isRegistered stays false)
            }

            // Validate existing token on launch
            if isRegistered && wasSetupCompleteAtLaunch && !needsDeviceTransfer {
                await validateTokenOrClear()
            }
        }
        .background {
            // Isolated in a child view so scenePhase changes don't dirty
            // ContentView's body and cause SetupFlowView/MainTabView reconstruction.
            ScenePhaseHandler(isFullySetUp: isRegistered && isSetupComplete)
        }
        .onReceive(NotificationCenter.default.publisher(for: .userSessionInvalidated)) { _ in
            // Token refresh failed - session is invalid (e.g., after student reset)
            print("ContentView: Received session invalidated notification. Resetting to registration flow.")
            isRegistered = false
            isSetupComplete = false
        }
    }

    /// Validates the stored token by making a test API call.
    ///
    /// If validation fails with an authentication error (401/403),
    /// clears the token and resets the app to the registration flow.
    /// This handles cases like student reset on the backend.
    private func validateTokenOrClear() async {
        do {
            // Try to fetch user profile as a token validation check
            _ = try await appServices.apiService.fetchUserProfile()
            print("Token validation successful")
        } catch let error as APIError {
            // If we get an authentication error, the token is invalid
            if case .authenticationError = error {
                print("Token validation failed: authentication error. Clearing token and resetting registration.")
                appServices.tokenStorageService.deleteTokens()
                UserDefaults.standard.set(false, forKey: AppGroupConstants.setupCompletedKey)
                await MainActor.run {
                    isRegistered = false
                    isSetupComplete = false
                }
            }
        } catch {
            print("Token validation error (non-API): \(error.localizedDescription)")
        }
    }
}

// MARK: - ScenePhaseHandler

/// Invisible child view that observes scenePhase in isolation.
///
/// By reading `@Environment(\.scenePhase)` here instead of on ContentView,
/// phase transitions only invalidate this lightweight view — not the parent
/// body that contains SetupFlowView / MainTabView.
private struct ScenePhaseHandler: View {
    @Environment(\.scenePhase) private var scenePhase
    let isFullySetUp: Bool

    var body: some View {
        Color.clear
            .onChange(of: scenePhase) { newPhase in
                if newPhase == .active {
                    guard isFullySetUp else {
                        print("ScenePhase: App active but user not set up - skipping compliance checks")
                        return
                    }
                    print("ScenePhase: App became active.")

                    // Skip sync work if Screen Time is revoked — the compliance screen
                    // is already showing and there's no point hitting the daemon.
                    // This prevents the Screen Time toggle in Settings from becoming
                    // unresponsive due to daemon contention from our sync calls.
                    let authStatus = AuthorizationCenter.shared.authorizationStatus
                    guard authStatus == .approved else {
                        print("ScenePhase: Screen Time not approved — skipping sync to reduce daemon load")
                        return
                    }

                    print("ScenePhase: Re-syncing trusted time and policy refresh.")
                    Task {
                        await TimeService.shared.syncTime()
                        _ = try? await PolicySynchronizer.shared.performSync(force: false)

                        // Retry failed push token registration if pending
                        if let pendingToken = UserDefaults.standard.string(forKey: "Pawse_PendingPushToken") {
                            print("ScenePhase: Retrying pending push token registration...")
                            do {
                                try await APIService.shared.registerPushTokens(pushToken: pendingToken, liveActivityPushToken: nil)
                                UserDefaults.standard.removeObject(forKey: "Pawse_PendingPushToken")
                                print("ScenePhase: Push token retry successful")
                            } catch {
                                print("ScenePhase: Push token retry failed — will try again next foreground")
                            }
                        }
                    }
                }
                if newPhase == .background {
                    guard isFullySetUp else { return }
                    print("ScenePhase: App backgrounded")
                }
            }
    }
}
