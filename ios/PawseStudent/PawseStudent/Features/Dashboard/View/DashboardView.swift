/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DashboardView.swift
 * @description Main dashboard showing current period, restriction status,
 *              and allowed apps with pull-to-refresh policy sync.
 * @module Features/Dashboard/View
 */

import SwiftUI

// MARK: - DashboardView

/// Main dashboard displaying current period status and restriction state.
///
/// The dashboard is the primary view students see after onboarding. It shows:
/// - Current restriction status (restricted, allowed, exception)
/// - Current period context (class, lunch, passing time, etc.)
/// - Time remaining in current period with progress bar
/// - Last sync time for policy updates
///
/// Features pull-to-refresh for manual policy sync and handles multiple view states
/// including loading, loaded, error, and compliance fix required.
struct DashboardView: View {
    /// ViewModel managing dashboard state and policy sync
    @ObservedObject var viewModel: DashboardViewModel

    /// Creates a new dashboard view.
    /// - Parameter viewModel: The DashboardViewModel instance
    init(viewModel: DashboardViewModel) {
        self.viewModel = viewModel
    }

    var body: some View {
        Group {
            switch viewModel.viewState {
            case .loading:
                loadingView
            case .loaded(let state):
                dashboardContentView(state: state)
            case .awaitingComplianceFix(let issues):
                ComplianceCheckView(viewModel: viewModel, issues: issues)
            case .error(let message):
                errorView(message: message)
            }
        }
        .navigationBarHidden(true)
    }
    
    // MARK: - Loading/Error

    /// Loading state view with spinner and gradient background
    private var loadingView: some View {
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
                .edgesIgnoringSafeArea(.all)
                .overlay(Color.black.opacity(0.2))
            
            VStack {
                Spacer()
                ProgressView("Loading Schedule...")
                    .progressViewStyle(CircularProgressViewStyle())
                    .scaleEffect(1.5)
                    .font(.system(size: 18, weight: .medium, design: .rounded))
                    .foregroundColor(.white)
                Spacer()
            }
        }
    }
    
    /// Error state view with retry button.
    /// - Parameter message: The error message to display
    private func errorView(message: String) -> some View {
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
                .edgesIgnoringSafeArea(.all)
                .overlay(Color.black.opacity(0.2))
            
            VStack(spacing: 20) {
                Spacer()
                Image(systemName: "exclamationmark.arrow.triangle.2.circlepath")
                    .resizable()
                    .scaledToFit()
                    .frame(width: 60, height: 60)
                    .foregroundColor(.orange)
                
                Text("Load Failed")
                    .font(.system(size: 28, weight: .medium, design: .rounded))
                    .foregroundColor(.white)
                
                Text(message)
                    .font(.system(size: 16, weight: .medium, design: .rounded))
                    .foregroundColor(.white.opacity(0.8))
                    .multilineTextAlignment(.center)
                    .padding(.horizontal)
                
                Button {
                    Task {
                        await viewModel.forceFullSync()
                    }
                } label: {
                    Label("Retry", systemImage: "arrow.clockwise")
                }
                .buttonStyle(.bordered)
                .tint(.orange)
                .font(.headline.bold())
                .padding(.top)
                
                Spacer()
            }
            .padding()
        }
    }
    
    // MARK: - Dashboard

    /// Main dashboard content showing current period and restriction status.
    /// - Parameter state: The current app state with period and restriction info
    private func dashboardContentView(state: AppState) -> some View {
        // Check for emergency override - show special themed view
        if case .emergencyOverride = state.context {
            return AnyView(emergencyModeView(state: state))
        }

        return AnyView(normalDashboardView(state: state))
    }

    /// Emergency mode view with red theming and alarm icon.
    private func emergencyModeView(state: AppState) -> some View {
        ZStack {
            // Red emergency gradient background
            LinearGradient(
                colors: [
                    Color(red: 0.4, green: 0.05, blue: 0.05),
                    Color(red: 0.6, green: 0.1, blue: 0.1),
                    Color(red: 0.5, green: 0.08, blue: 0.08)
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            .edgesIgnoringSafeArea(.all)

            VStack(spacing: 20) {
                Spacer()

                // Alarm emoji instead of Goldie
                Text("🚨")
                    .font(.system(size: 120))
                    .shadow(color: .black.opacity(0.3), radius: 10, y: 5)

                Text("Emergency Mode")
                    .font(.system(size: 42, weight: .bold, design: .rounded))
                    .foregroundColor(.white)
                    .multilineTextAlignment(.center)

                Text("All Shields Lifted")
                    .font(.system(size: 24, weight: .medium, design: .rounded))
                    .foregroundColor(.white.opacity(0.9))
                    .multilineTextAlignment(.center)

                Text("All shields are off until the emergency is cleared")
                    .font(.system(size: 16, weight: .regular, design: .rounded))
                    .foregroundColor(.white.opacity(0.7))
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 40)
                    .padding(.top, 10)

                Spacer()

                syncTimeFooter(state: state)

                Spacer()
            }
            .padding(.vertical)
        }
    }

    /// Normal dashboard view for non-emergency states.
    /// Uses ScrollView + minHeight so content centers on large screens
    /// and scrolls on smaller ones (SE2) when banners are visible.
    private func normalDashboardView(state: AppState) -> some View {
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
                .overlay(state.statusColor.opacity(0.15)) // Tint overlay
                .animation(.easeInOut, value: state.statusColor)

            GeometryReader { geo in
                ScrollView(showsIndicators: false) {
                    VStack(spacing: 16) {
                        Spacer(minLength: 0)

                        // Button wrapping ensures tap works inside ScrollView
                        Button {
                            viewModel.cycleGoldieExpression(for: state)
                        } label: {
                            Image(viewModel.goldieExpression(for: state))
                                .resizable()
                                .scaledToFit()
                                .frame(height: 150)
                                .scaleEffect(viewModel.goldieBounce ? 1.15 : 1.0)
                                .animation(.spring(response: 0.3, dampingFraction: 0.5), value: viewModel.goldieBounce)
                                .shadow(color: .black.opacity(0.2), radius: 10, y: 5)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Goldie mascot — tap to change expression")

                        Text(state.statusText)
                            .font(.system(size: 38, weight: .bold, design: .rounded))
                            .foregroundColor(.white)
                            .multilineTextAlignment(.center)

                        // Show exception details if available
                        if let exceptionDetail = state.exceptionDetailText {
                            Text(exceptionDetail)
                                .font(.system(size: 18, weight: .medium, design: .rounded))
                                .foregroundColor(.white.opacity(0.9))
                                .multilineTextAlignment(.center)
                                .padding(.horizontal)
                        }

                        Text(state.contextText)
                            .font(.system(size: 22, weight: .medium, design: .rounded))
                            .foregroundColor(.white.opacity(0.8))
                            .accessibilityLabel("Context: \(state.contextText)")
                            .multilineTextAlignment(.center)

                        timingInfoSection(state: state)
                            .frame(height: 60)
                            .transition(.opacity.animation(.easeInOut))

                        progressBar(state: state)

                        Spacer(minLength: 0)

                        syncTimeFooter(state: state)
                    }
                    .padding(.vertical)
                    .frame(minHeight: geo.size.height)
                }
                .refreshable {
                    await viewModel.pullToRefresh()
                }
            }

            // Notification bell icon — top trailing corner
            VStack {
                HStack {
                    Spacer()
                    notificationBellButton
                        .padding(.trailing, 20)
                        .padding(.top, 8)
                }
                Spacer()
            }
        }
        .sheet(isPresented: $viewModel.showNotificationInbox) {
            NotificationInboxView(viewModel: viewModel)
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
        }
    }
    
    // MARK: - Notification Bell

    /// Bell icon button with red badge for unread notification count.
    private var notificationBellButton: some View {
        Button {
            viewModel.showNotificationInbox = true
        } label: {
            ZStack(alignment: .topTrailing) {
                Image(systemName: "bell.fill")
                    .font(.system(size: 20))
                    .foregroundColor(.white.opacity(0.8))
                    .frame(width: 36, height: 36)

                // Red badge with unread count
                if viewModel.unreadNotificationCount > 0 {
                    Text("\(viewModel.unreadNotificationCount)")
                        .font(.system(size: 11, weight: .bold))
                        .foregroundColor(.white)
                        .frame(minWidth: 16, minHeight: 16)
                        .background(Color.red)
                        .clipShape(Circle())
                        .offset(x: 4, y: -2)
                }
            }
        }
        .accessibilityLabel("Notifications, \(viewModel.unreadNotificationCount) unread")
    }

    // MARK: - Timing

    /// Displays period end time and countdown.
    /// Uses school timezone for accurate time display.
    /// - Parameter state: The current app state
    @ViewBuilder
    private func timingInfoSection(state: AppState) -> some View {
        // Use the school's timezone for displaying times
        let formatter = state.timeFormatter()

        VStack {
            // This Text view is always present, using a placeholder to maintain its place in the layout.
            Text(state.periodEndTime.map { "Until \(formatter.string(from: $0))" } ?? " ")
                .font(.system(size: 20, weight: .medium, design: .rounded))
                .foregroundColor(.white.opacity(0.8))
                .accessibilityLabel(state.periodEndTime.map { "Current period ends at \(formatter.string(from: $0))" } ?? "")
            
            // This Text view is also always present for layout stability.
            Text(!viewModel.remainingTimeString.isEmpty ? "(\(viewModel.remainingTimeString) remaining)" : " ")
                .font(.system(size: 16, weight: .medium, design: .rounded))
                .foregroundColor(.secondary)
                .accessibilityLabel(viewModel.remainingTimeString.isEmpty ? "" : "\(viewModel.remainingTimeString) remaining")
        }
        .padding(.top, 5)
        .frame(minHeight: 60) // Give the container a stable minimum height to prevent it from collapsing.
    }
    
    // MARK: - Progress Bar

    /// Visual progress indicator showing how far through the current period.
    /// Only displays when both start and end times are available.
    /// - Parameter state: The current app state with progress value
    @ViewBuilder
    private func progressBar(state: AppState) -> some View {
        if state.periodStartTime != nil && state.periodEndTime != nil {
            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    Rectangle()
                        .fill(Color.gray.opacity(0.3))
                        .frame(height: 10)
                        .cornerRadius(5)

                    Rectangle()
                        .fill(state.statusColor)
                        .frame(width: geometry.size.width * CGFloat(state.progress), height: 10)
                        .cornerRadius(5)
                }
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Period Progress")
                .accessibilityValue(String(format: "%.0f percent complete", state.progress * 100))
            }
            .frame(height: 10)
            .padding(.horizontal, 40)
            .padding(.top, 10)
        } else {
            Spacer().frame(height: 10).padding(.top, 10)
        }
    }
    
    // MARK: - Time Footer

    /// Footer showing last policy sync time.
    /// Provides transparency about data freshness.
    /// - Parameter state: The current app state with sync timestamp
    @ViewBuilder
    private func syncTimeFooter(state: AppState) -> some View {
        if let syncTime = state.lastSyncTime {
            Text("Last updated: \(syncTime, style: .time)")
                .font(.caption)
                .foregroundColor(.secondary)
                .padding(.bottom, 10)
                .accessibilityLabel("Data last updated at \(syncTime, style: .time)")
        } else {
             Spacer().frame(height: 10).padding(.bottom, 10)
        }
    }
}

// MARK: - Previews
#if DEBUG
struct DashboardView_Previews: PreviewProvider {
    static let services = createPreviewServices()

    static var previews: some View {
        DashboardView(viewModel: createPreviewViewModel(
            state: .loading,
            apiService: services.apiService,
            restrictionService: services.restrictionService
        ))
        .previewDisplayName("Loading (Real API)")

        // Preview in Loaded State (Restricted) - This will now make a REAL API call
        // The createSimulatedStateForPreview will be overridden by the real API call in VM's init
        // So, to preview specific loaded states, we'd need to mock the API response or
        // ensure the backend returns the desired state.
        // For now, let's see what the real API returns.
        DashboardView(viewModel: DashboardViewModel( // Directly init VM for real call
            apiService: services.apiService,
            restrictionService: services.restrictionService
        ))
        .previewDisplayName("Loaded (Real API Call)")


        // Preview in Error State - Harder to force with real API without stopping backend
        // We can still set the VM's state directly for previewing the UI
        DashboardView(viewModel: createPreviewViewModel(
            state: .error(message: "Could not connect. (Preview)"),
            apiService: services.apiService,
            restrictionService: services.restrictionService
        ))
        .previewDisplayName("Error (UI Preview)")
    }

    // createPreviewViewModel helper remains useful for setting initial UI states
    static func createPreviewViewModel(state: ViewState, apiService: APIServiceProtocol, restrictionService: RestrictionServiceProtocol) -> DashboardViewModel {
        let vm = DashboardViewModel(apiService: apiService, restrictionService: restrictionService)
        // If we want to force a state for UI preview *without* the VM's initial fetch overriding it,
        // we might need to prevent the VM's initial fetch in preview mode, or set state *after* it.
        // For now, let's assume the VM's initial fetch will run.
        // If state is .loading, the VM's fetch will take over.
        // If state is .error, we can set it, but the VM might try to fetch again.
        // This highlights why mocks are good for forcing specific UI states.
        if state != .loading { // Only set if not loading, as VM will set to loading then fetch
            vm.viewState = state
            if case .loaded(let appState) = state, let endTime = appState.periodEndTime {
                let remaining = endTime.timeIntervalSince(Date())
                vm.remainingTimeString = vm.formatTimeInterval(remaining > 0 ? remaining : 0)
            } else {
                vm.remainingTimeString = ""
            }
        }
        return vm
    }
}
#endif


