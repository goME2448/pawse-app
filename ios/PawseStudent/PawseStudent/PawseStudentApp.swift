/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseStudentApp.swift
 * @description Main app entry point with universal link handling
 *              and AppDelegate for push notifications.
 * @module App
 */

import SwiftUI
import FamilyControls
import ManagedSettings
import DeviceActivity
import Combine
import UserNotifications
import CoreLocation

// MARK: - Notification Names

extension Notification.Name {
    /// Posted when a QR onboarding universal link is received
    static let handleQROnboardingLink = Notification.Name("handleQROnboardingLink")
    /// Posted when Screen Time permissions are revoked (from any detection source)
    static let screenTimePermissionRevoked = Notification.Name("screenTimePermissionRevoked")
    /// Posted when Screen Time permissions are restored
    static let screenTimePermissionRestored = Notification.Name("screenTimePermissionRestored")
    /// Posted when location permission is downgraded from "Always" to "When In Use" or less
    static let locationPermissionDowngraded = Notification.Name("locationPermissionDowngraded")
    /// Posted when location permission is restored to "Always"
    static let locationPermissionRestored = Notification.Name("locationPermissionRestored")
    /// Posted when setup completes — triggers ContentView recreation so the UI
    /// transitions cleanly from SetupFlowView to MainTabView in Release builds.
    static let setupDidComplete = Notification.Name("setupDidComplete")
}

// MARK: - PawseStudentApp

/// Main app entry point for the Pawse Student iOS application.
///
/// Responsibilities:
/// - Handles universal links for QR code onboarding
/// - Monitors app lifecycle for compliance checks
/// - Syncs trusted time on foreground activation
/// - Initializes geofence and heartbeat monitoring
@main
struct PawseStudentApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) var appDelegate

    // MARK: - Setup Status Helper

    /// Checks if the user is fully registered and setup is complete.
    /// Used to guard services that should only run for enrolled users.
    private var isFullySetUp: Bool {
        let tokenStorage = KeychainTokenStorageService()
        let isRegistered = tokenStorage.getAccessToken() != nil
        let isSetupComplete = UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey)
        return isRegistered && isSetupComplete
    }

    // MARK: - Initializer

    /// Initializes the app, registers background tasks, and starts services.
    init() {
        // Only start monitoring services if user is fully set up
        let tokenStorage = KeychainTokenStorageService()
        let isRegistered = tokenStorage.getAccessToken() != nil
        let isSetupComplete = UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey)

        guard isRegistered && isSetupComplete else {
            print("PawseStudentApp: Skipping service startup - user not fully set up")
            return
        }

        // Cold launch: DeviceActivity schedules may not survive force-quit or reboot.
        // Force the next policy sync to do a full re-registration instead of the fast path.
        PolicyEngine.invalidateEnforcementState()

        Task {
            // TimeService.syncTime() is NOT called here — DashboardViewModel.forceFullSync()
            // handles it. Calling it twice would be a redundant network request.

            // Start the heartbeat scheduler for proactive compliance reporting
            await HeartbeatScheduler.shared.start()
            // Initialize geofence monitoring (loads cached geofence and starts monitoring if available)
            _ = await GeofenceManager.shared
        }

        // Register for Darwin notifications from PawseMonitor extension
        registerDarwinNotificationListeners()
    }

    /// Registers Darwin notification listeners for extension-to-app communication.
    ///
    /// Listens for:
    /// - Exception expiry: Triggers policy sync to re-apply restrictions
    /// - Auth revoked: Posts local notification so user knows to re-authorize
    private func registerDarwinNotificationListeners() {
        // Exception expiry notification
        let exceptionExpiredName = CFNotificationName("com.PawseApp.exceptionExpired" as CFString)
        CFNotificationCenterAddObserver(
            CFNotificationCenterGetDarwinNotifyCenter(),
            nil,
            { _, _, _, _, _ in
                print("PawseStudentApp: Received exception expiry notification from extension. Triggering sync.")
                Task {
                    do {
                        _ = try await PolicySynchronizer.shared.performSync()
                        print("PawseStudentApp: Exception expiry sync completed successfully.")
                    } catch {
                        print("PawseStudentApp: Exception expiry sync failed: \(error)")
                    }
                }
            },
            exceptionExpiredName.rawValue,
            nil,
            .deliverImmediately
        )

        // Auth revoked notification
        let authRevokedName = CFNotificationName("com.PawseApp.authRevoked" as CFString)
        CFNotificationCenterAddObserver(
            CFNotificationCenterGetDarwinNotifyCenter(),
            nil,
            { _, _, _, _, _ in
                print("PawseStudentApp: Received auth revoked notification from extension!")
                // Check if authorization is actually revoked before propagating.
                // PolicyEngine schedule re-registration causes a momentary flicker that
                // the extension detects as revocation — by the time we receive it here,
                // authorization is already restored. Skip these false alarms.
                let currentAuth = AuthorizationCenter.shared.authorizationStatus
                guard currentAuth != .approved else {
                    print("PawseStudentApp: False alarm — authorization is actually approved. Ignoring.")
                    return
                }
                NotificationCenter.default.post(name: .screenTimePermissionRevoked, object: nil)
            },
            authRevokedName.rawValue,
            nil,
            .deliverImmediately
        )

        // Violation detected notification - blocked apps used during restricted period
        let violationDetectedName = CFNotificationName("com.PawseApp.violationDetected" as CFString)
        CFNotificationCenterAddObserver(
            CFNotificationCenterGetDarwinNotifyCenter(),
            nil,
            { _, _, _, _, _ in
                print("PawseStudentApp: 🚨 Received violation detected notification from extension!")
                // The extension already recorded details to UserDefaults
                // Send a heartbeat to report the violation to the backend
                Task {
                    await HeartbeatScheduler.shared.sendHeartbeatNow(reason: "violation_detected")
                }
                // Also trigger escalation since this is a confirmed violation
                NotificationCenter.default.post(name: .screenTimePermissionRevoked, object: nil, userInfo: ["source": "violation_detection"])
            },
            violationDetectedName.rawValue,
            nil,
            .deliverImmediately
        )

        print("PawseStudentApp: Registered Darwin notification listeners for extension communication.")
    }

    
    /// Forces ContentView to be destroyed and recreated when setup completes.
    /// In Release/TestFlight builds, the SwiftUI conditional transition from
    /// SetupFlowView → MainTabView fails to render properly. Changing this ID
    /// forces SwiftUI to create a fresh ContentView that reads the updated state
    /// from UserDefaults/Keychain — exactly like a cold launch, which always works.
    @State private var contentViewId = UUID()

    var body: some Scene {
        WindowGroup {
            ContentView()
                .id(contentViewId)
                .onOpenURL { url in
                    handleUniversalLink(url)
                }
                .onReceive(NotificationCenter.default.publisher(for: .setupDidComplete)) { _ in
                    contentViewId = UUID()
                }
        }
    }
    
    // MARK: - Universal Link Handler

    /// Handles universal links for QR code onboarding.
    ///
    /// Validates the URL is from pawseapp.com/onboard and posts
    /// a notification for SetupViewModel to process.
    private func handleUniversalLink(_ url: URL) {
        print("PawseStudentApp: Received universal link: \(url)")

        // Check if this is an onboarding QR code URL
        guard url.host == "www.pawseapp.com" || url.host == "pawseapp.com",
              url.path == "/onboard" else {
            print("PawseStudentApp: Not an onboarding URL, ignoring")
            return
        }

        // Post notification for ContentView/SetupViewModel to handle
        NotificationCenter.default.post(
            name: .handleQROnboardingLink,
            object: nil,
            userInfo: ["url": url]
        )
    }

}

// MARK: - AppDelegate

/// App delegate handling push notifications, permission monitoring, and quick actions.
///
/// Responsibilities:
/// - Registers for remote notifications (APNs)
/// - Handles silent push notifications for policy sync and heartbeat
/// - Monitors Screen Time authorization status changes
/// - Manages escalating compliance notifications
/// - Configures Home Screen quick actions based on school hours
class AppDelegate: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    /// Storage for Combine subscriptions
    private var cancellables = Set<AnyCancellable>()
    /// Tracks the last authorization status we processed, so we skip no-op changes.
    /// Initialized to current status so startup "Approved" events are ignored.
    private var lastProcessedAuthStatus: AuthorizationStatus = AuthorizationCenter.shared.authorizationStatus

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey : Any]? = nil) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        application.registerForRemoteNotifications()

        // MARK: - Register Notification Categories
        setupNotificationCategories()

        // MARK: - App-Level Permission Revocation Observer
        // This persists for the entire app lifecycle, even when views are deallocated
        setupAuthorizationObserver()

        // Listen for permission revoked notifications from anywhere in the app
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleScreenTimeRevokedNotification),
            name: .screenTimePermissionRevoked,
            object: nil
        )

        // MARK: - Home Screen Quick Actions (Long-Press Menu)
        // These show playful messaging when students long-press the app icon
        setupHomeScreenQuickActions(application)

        return true
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Refresh quick actions whenever app becomes active
        // This ensures the correct messages show based on current school hours
        setupHomeScreenQuickActions(application)

        // Cache permission states for extensions on every foreground activation.
        // Ensures fresh values after any Settings changes while app was backgrounded.
        Task {
            let notifCenter = UNUserNotificationCenter.current()
            let settings = await notifCenter.notificationSettings()
            let notifStatus: String
            switch settings.authorizationStatus {
            case .authorized: notifStatus = "authorized"
            case .provisional: notifStatus = "provisional"
            default: notifStatus = "denied"
            }
            UserDefaults.appGroup?.set(notifStatus, forKey: AppGroupConstants.cachedNotificationStatusKey)

            let locStatus: String
            switch LocationManager.shared.authorizationStatus {
            case .authorizedAlways: locStatus = "authorizedAlways"
            case .authorizedWhenInUse: locStatus = "authorizedWhenInUse"
            default: locStatus = "denied"
            }
            UserDefaults.appGroup?.set(locStatus, forKey: AppGroupConstants.cachedLocationStatusKey)

            // NOTE: Screen Time auth status is NOT cached here. PolicyEngine schedule
            // re-registration can flicker auth briefly on foreground. Only the debounced
            // Combine observer in handleAuthorizationStatusChange() writes this key.
        }

        // Check if Level 3 escalation notification fired while app was suspended.
        // The UNNotificationRequest fires on schedule, but we can't send the backend
        // report from a notification delivery callback — so we set an App Group flag
        // and check it here on the next foreground activation.
        checkPendingTeacherNotification()
    }

    /// Checks for and processes a pending Level 3 teacher notification.
    ///
    /// When the escalation manager schedules a Level 3 notification, it sets
    /// a flag in App Group UserDefaults. Since the app may be suspended when
    /// the notification fires, we check this flag on every foreground activation
    /// and send the backend report if needed.
    private func checkPendingTeacherNotification() {
        guard UserDefaults.appGroup?.bool(forKey: AppGroupConstants.pendingTeacherNotificationKey) == true else {
            return
        }

        // Only process if user is fully set up
        let tokenStorage = KeychainTokenStorageService()
        guard tokenStorage.getAccessToken() != nil,
              UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey) else {
            return
        }

        print("[ComplianceEscalation] Pending teacher notification — sending heartbeat")
        UserDefaults.appGroup?.set(false, forKey: AppGroupConstants.pendingTeacherNotificationKey)
        UserDefaults.appGroup?.removeObject(forKey: AppGroupConstants.escalationStartTimeKey)

        Task {
            let services = AppServices()
            try? await services.apiService.logComplianceEvent(eventType: "permissions_disabled_teacher_notified")
            // No reportViolation call — heartbeat path handles Non-Compliant status
            await HeartbeatScheduler.shared.sendHeartbeatNow(reason: "pending_violation_recovery")
        }
    }

    /// Registers notification categories with action buttons.
    private func setupNotificationCategories() {
        // Action: Fix Now - opens Settings
        let fixAction = UNNotificationAction(
            identifier: "FIX_NOW",
            title: "Fix Now",
            options: [.foreground]
        )

        // Compliance alert category with actions
        let complianceCategory = UNNotificationCategory(
            identifier: "COMPLIANCE_ALERT",
            actions: [fixAction],
            intentIdentifiers: [],
            options: [.customDismissAction]
        )

        UNUserNotificationCenter.current().setNotificationCategories([complianceCategory])
        print("AppDelegate: Notification categories registered")
    }

    /// Configures Home Screen quick actions (long-press menu) with context-aware messaging.
    ///
    /// During school hours: playful deterrent reminding students that removal is monitored.
    /// Outside school hours: lighthearted "you're free" messaging.
    /// Messages rotate daily to keep things fresh.
    private func setupHomeScreenQuickActions(_ application: UIApplication) {
        let (title, subtitle) = homeScreenQuickActionMessage()
        application.shortcutItems = [
            UIApplicationShortcutItem(
                type: "com.pawseapp.status",
                localizedTitle: title,
                localizedSubtitle: subtitle,
                icon: nil,
                userInfo: nil
            )
        ]
    }

    /// Returns the title and subtitle for the Home Screen quick action based on current school status.
    private func homeScreenQuickActionMessage() -> (String, String) {
        let dayOfYear = Calendar.current.ordinality(of: .day, in: .year, for: Date()) ?? 0

        // Check if we're within school hours
        let duringSchool: Bool = {
            guard let data = UserDefaults.appGroup?.data(forKey: AppGroupConstants.schoolHoursKey),
                  let schoolHours = try? JSONDecoder().decode(SchoolHours.self, from: data) else {
                return false
            }
            return schoolHours.isWithinSchoolHours(Date())
        }()

        if duringSchool {
            let messages: [(title: String, subtitle: String)] = [
                ("📚 Heads down, phones away", "Your future self will thank you"),
                ("🧠 Focus mode: ON", "Great things never came from scrolling TikTok"),
                ("📱 Pawse is active", "Less doom scrolling, more presence"),
                ("✏️ Lock in!", "The reels will still be there after class"),
                ("💡 Time to shine", "Put in the work now, flex later"),
                ("🎯 Eyes on the prize", "Stay focused — the bell will ring before you know it"),
                ("📖 You're on the clock", "Distractions can wait. Your grades can't."),
            ]
            let pick = messages[dayOfYear % messages.count]
            return (pick.title, pick.subtitle)
        } else {
            let messages: [(title: String, subtitle: String)] = [
                ("🎉 School's out!", "You're free to scroll — for now"),
                ("✌️ Off the clock", "No shields. Go wild (responsibly)."),
                ("😎 Free range", "No active shields — enjoy your freedom"),
                ("🕶️ After hours", "Goldie is chilling. You should too."),
                ("📵 Restrictions off", "Your phone is all yours. Don't stay up too late."),
                ("🎮 Your time now", "No shields active — do your thing"),
                ("💤 Goldie is napping", "No school, no restrictions. See you tomorrow!"),
            ]
            let pick = messages[dayOfYear % messages.count]
            return (pick.title, pick.subtitle)
        }
    }

    /// Handles Screen Time revoked notifications by starting escalation.
    ///
    /// Checks if escalation was already started by the Combine observer to avoid duplicates.
    @objc private func handleScreenTimeRevokedNotification(_ notification: Notification) {
        let source = notification.userInfo?["source"] as? String ?? "unknown"
        let escalationAlreadyStarted = notification.userInfo?["escalationStarted"] as? Bool ?? false

        print("AppDelegate: Received .screenTimePermissionRevoked from source: \(source), escalationStarted: \(escalationAlreadyStarted)")

        // If the Combine observer already started escalation, don't start again
        if escalationAlreadyStarted {
            print("AppDelegate: Escalation already started by Combine observer, skipping duplicate")
            return
        }

        // Quick check: if authorization is currently approved, this is a false alarm
        // from PolicyEngine schedule re-registration. Skip to avoid creating AppServices.
        let currentAuth = AuthorizationCenter.shared.authorizationStatus
        guard currentAuth != .approved else {
            print("AppDelegate: Authorization is actually approved — false alarm. Skipping.")
            return
        }

        // Only process if user is fully set up
        let tokenStorage = KeychainTokenStorageService()
        let isRegistered = tokenStorage.getAccessToken() != nil
        let isSetupComplete = UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey)

        guard isRegistered && isSetupComplete else {
            print("AppDelegate: Skipping screen time revoked handling - user not fully set up")
            return
        }

        // Start the escalating notification system instead of sending a single notification.
        // Dispatched to MainActor because @objc selectors run on arbitrary threads
        // and ComplianceEscalationManager is @MainActor-isolated.
        let services = AppServices()
        Task { @MainActor in
            ComplianceEscalationManager.shared.startEscalation(apiService: services.apiService)
            await HeartbeatScheduler.shared.sendHeartbeatNow(reason: "screen_time_disabled")
        }
    }

    /// Sets up Combine observer for real-time authorization status changes.
    ///
    /// Uses `debounce` to absorb transient authorization flickers caused by
    /// PolicyEngine schedule re-registration (startMonitoring briefly invalidates
    /// then restores authorization). Without debounce, each flicker triggers
    /// a full escalation start + cancel cycle with unnecessary AppServices creation.
    private func setupAuthorizationObserver() {
        AuthorizationCenter.shared.$authorizationStatus
            .dropFirst() // Skip initial value
            .debounce(for: .seconds(1), scheduler: DispatchQueue.main)
            .sink { [weak self] newStatus in
                self?.handleAuthorizationStatusChange(newStatus)
            }
            .store(in: &cancellables)

        print("AppDelegate: Authorization status observer set up.")
    }

    /// Responds to authorization status changes from the Combine observer.
    ///
    /// This is the AUTHORITATIVE handler for Screen Time status changes.
    /// It directly manages escalation without posting additional notifications
    /// to avoid duplicate escalation triggers.
    private func handleAuthorizationStatusChange(_ status: AuthorizationStatus) {
        print("AppDelegate: Authorization status changed to: \(status)")

        // Skip if status hasn't actually changed from what we last processed.
        // PolicyEngine schedule re-registration causes a debounced "Approved" event
        // on startup — since we initialize lastProcessedAuthStatus to the current
        // status, this no-ops instead of triggering a redundant full sync.
        guard status != lastProcessedAuthStatus else {
            print("AppDelegate: Authorization status unchanged (\(status)), skipping.")
            return
        }
        lastProcessedAuthStatus = status

        // Write to App Group immediately so extensions can detect revocation.
        let statusString = status == .approved ? "approved" : "denied"
        UserDefaults.appGroup?.set(statusString, forKey: AppGroupConstants.cachedScreenTimeStatusKey)

        // Only process compliance checks if user is fully set up
        let tokenStorage = KeychainTokenStorageService()
        let isRegistered = tokenStorage.getAccessToken() != nil
        let isSetupComplete = UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey)

        guard isRegistered && isSetupComplete else {
            print("AppDelegate: Skipping authorization change handling - user not fully set up")
            return
        }

        let services = AppServices()

        if status != .approved {
            print("AppDelegate: ALERT - Screen Time permissions revoked (Combine observer)!")

            // Start escalating notification system (MainActor-isolated).
            // Combine sink runs on DispatchQueue.main but is not formally @MainActor,
            // so we dispatch explicitly to satisfy actor isolation.
            Task { @MainActor in
                ComplianceEscalationManager.shared.startEscalation(apiService: services.apiService)
                await HeartbeatScheduler.shared.sendHeartbeatNow(reason: "screen_time_disabled")
            }

            // Mark enforcement state as invalidated — iOS wipes all DeviceActivity schedules
            // and ManagedSettings shields when Screen Time is revoked. The next policy sync
            // must skip the fast path and do a full re-registration.
            PolicyEngine.invalidateEnforcementState()

            // Post notification for UI update ONLY (DashboardViewModel updates viewState)
            // NOTE: handleScreenTimeRevokedNotification has a guard to prevent duplicate escalation
            NotificationCenter.default.post(name: .screenTimePermissionRevoked, object: nil, userInfo: ["source": "combine_observer", "escalationStarted": true])
        } else {
            print("AppDelegate: Screen Time permissions restored (Combine observer)!")

            // Cancel escalation immediately (lightweight, no daemon work)
            Task { @MainActor in
                ComplianceEscalationManager.shared.cancelEscalation(apiService: services.apiService)
            }

            // Delay heartbeat + policy sync by 3 seconds so the Screen Time daemon
            // has time to finish its own restoration work. Without this delay,
            // PolicyEngine's DeviceActivity re-registration (7-12 daemon calls) fires
            // simultaneously with iOS's internal Screen Time re-activation, causing
            // the Settings toggle to become unresponsive.
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 3_000_000_000) // 3 seconds
                await HeartbeatScheduler.shared.sendHeartbeatNow(reason: "screen_time_restored")
                NotificationCenter.default.post(name: .screenTimePermissionRestored, object: nil)
            }
        }
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let tokenParts = deviceToken.map { data in String(format: "%02.2hhx", data) }
        let token = tokenParts.joined()
        print("AppDelegate: Device Token: \(token.prefix(8))...")
        PushNotificationManager.shared.updatePushToken(token)

        // CRITICAL: Send push token to backend
        // This ensures the backend always has the latest token for sending notifications.
        // The token may arrive AFTER initial device registration during setup, so we must
        // send it separately whenever it's received/updated.
        Task {
            await sendPushTokenToBackend(token)
        }
    }

    /// Sends the APNs push token to the backend.
    ///
    /// Only sends if the user is already registered (has an access token).
    /// During initial setup, the token will be sent as part of device registration.
    /// This handles the case where the token arrives AFTER setup, or when Apple refreshes the token.
    private func sendPushTokenToBackend(_ token: String) async {
        let tokenStorage = KeychainTokenStorageService()

        // Only send if user is registered AND setup is complete.
        // During setup, the push token is included in the /api/auth/register call,
        // so sending it separately would 404 (no device enrollment yet).
        guard tokenStorage.getAccessToken() != nil,
              UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey) else {
            print("AppDelegate: Not sending push token yet — saving as pending for post-setup retry")
            UserDefaults.standard.set(token, forKey: "Pawse_PendingPushToken")
            return
        }

        print("AppDelegate: Sending push token to backend...")

        do {
            let services = AppServices()
            try await services.apiService.registerPushTokens(pushToken: token, liveActivityPushToken: nil)
            print("AppDelegate: Successfully registered push token with backend")
            // Clear any pending retry flag on success
            UserDefaults.standard.removeObject(forKey: "Pawse_PendingPushToken")
        } catch {
            print("AppDelegate: Failed to register push token with backend: \(error.localizedDescription)")
            // Save the token for retry on next app foreground.
            // Note: stored in UserDefaults (not Keychain) as a retry buffer.
            // APNs tokens are not auth credentials but are device identifiers.
            UserDefaults.standard.set(token, forKey: "Pawse_PendingPushToken")
        }
    }
    
    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        print("AppDelegate: Failed to register for remote notifications: \(error.localizedDescription)")
        
    }
    
    // MARK: - Remote Notification Handling

    /// Handles remote notifications including silent push for policy sync, heartbeat, and emergency override.
    func application(_ application: UIApplication, didReceiveRemoteNotification userInfo: [AnyHashable : Any], fetchCompletionHandler completionHandler: @escaping (UIBackgroundFetchResult) -> Void) {
        print("AppDelegate: Received remote notification.")

        // Check for action in payload (works for both silent and visible notifications)
        if let action = userInfo["action"] as? String {

            // EMERGENCY OVERRIDE - Immediately clear or restore shields
            // This is time-sensitive and bypasses normal policy sync for instant response
            if action == "EMERGENCY_OVERRIDE" {
                let overrideActive = userInfo["overrideActive"] as? Bool ?? false
                print("AppDelegate: EMERGENCY OVERRIDE received. Active: \(overrideActive)")

                Task {
                    if overrideActive {
                        // Immediately clear all shields - no API call needed
                        print("AppDelegate: Emergency mode ACTIVATED - clearing all shields immediately")
                        do {
                            let restrictionService = RestrictionService()
                            try await restrictionService.clearAllShields()
                            print("AppDelegate: All shields cleared for emergency override")
                        } catch {
                            print("AppDelegate: Failed to clear shields: \(error.localizedDescription)")
                        }
                    } else {
                        // Emergency ended - sync to restore normal restrictions
                        print("AppDelegate: Emergency mode DEACTIVATED - syncing to restore restrictions")
                        do {
                            try await PolicySynchronizer.shared.performSync()
                        } catch {
                            print("AppDelegate: Policy sync failed: \(error.localizedDescription)")
                        }
                    }

                    // Send heartbeat to confirm device received the push
                    await HeartbeatScheduler.shared.sendHeartbeatIfNeeded(reason: "emergency_override_push")

                    completionHandler(.newData)
                }
                return
            }

            // SERVER-INITIATED POLICY SYNC (from compliance heartbeat job)
            // Must use sendHeartbeatNow (forced) — sendHeartbeatIfNeeded would be
            // rate-limited if a recent heartbeat was sent, causing the backend to
            // think the device is unresponsive and escalate to Unverified.
            if action == "FORCE_POLICY_SYNC" {
                print("AppDelegate: Server-initiated policy sync. Syncing + forced heartbeat.")
                Task {
                    do {
                        try await PolicySynchronizer.shared.performSync(force: false)
                    } catch {
                        print("AppDelegate: Policy sync failed: \(error.localizedDescription)")
                    }
                    await HeartbeatScheduler.shared.sendHeartbeatNow(reason: "server_sync_push")
                    completionHandler(.newData)
                }
                return
            }

            // HEARTBEAT REQUEST
            if action == "REQUEST_HEARTBEAT" {
                print("AppDelegate: Heartbeat request from server. Triggering immediate heartbeat...")
                Task {
                    await HeartbeatScheduler.shared.sendHeartbeatNow(reason: "push_request")
                    completionHandler(.newData)
                }
                return
            }

        }

        // Check for silent notification (content-available)
        if let aps = userInfo["aps"] as? [String: AnyObject], aps["content-available"] as? Int == 1 {
            print("AppDelegate: Received a SILENT push notification - triggering policy sync.")
            Task {
                do {
                    try await PolicySynchronizer.shared.performSync(force: false)

                    // Always send a heartbeat after processing a silent push
                    // This confirms to the backend that the device is alive and responsive
                    await HeartbeatScheduler.shared.sendHeartbeatIfNeeded(reason: "silent_push_response")

                    completionHandler(.newData)
                } catch {
                    print("AppDelegate: Background sync failed with error: \(error.localizedDescription)")
                    completionHandler(.failed)
                }
            }
            return
        }

        // Not a recognized notification type
        completionHandler(.noData)
    }
    
    // MARK: - Foreground Notification Display

    /// Allows notifications to display as banners even when the app is open.
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        // This allows notifications to display as banners even when the app is open
        completionHandler([.banner, .sound, .badge])
    }

    /// Handles notification tap actions (Fix Now, escalation taps).
    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {

        let identifier = response.notification.request.identifier
        let actionIdentifier = response.actionIdentifier

        // Handle "Fix Now" action button
        if actionIdentifier == "FIX_NOW" {
            print("AppDelegate: 'Fix Now' action tapped. Opening Settings.")
            if let url = URL(string: UIApplication.openSettingsURLString) {
                UIApplication.shared.open(url)
            }
            completionHandler()
            return
        }

        // Handle taps on escalation notifications (pawse.escalation.1, .2, .3)
        if identifier.hasPrefix("pawse.escalation") {
            print("AppDelegate: Escalation notification tapped. Opening Settings for the user to fix permissions.")

            // Open the app's settings page where they can re-enable Screen Time Restrictions
            if let url = URL(string: UIApplication.openSettingsURLString) {
                UIApplication.shared.open(url)
            }
        }

        completionHandler()
    }
}
