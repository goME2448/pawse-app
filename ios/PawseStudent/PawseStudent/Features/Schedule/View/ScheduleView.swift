/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ScheduleView.swift
 * @description Timeline-style schedule view showing the day's periods
 *              with current period indicator and restriction status.
 * @module Features/Schedule/View
 */

import SwiftUI

// MARK: - ScheduleView

/// Timeline-style view displaying the day's schedule with period status.
///
/// Shows all periods for the current school day in a vertical timeline format:
/// - Completed periods show a green checkmark
/// - Current period is highlighted with a glowing indicator
/// - Future periods show a simple dot
///
/// Each row displays:
/// - Period start time
/// - Period name (class, lunch, passing, etc.)
/// - Restriction status (locked/free)
/// - Duration in minutes
///
/// Features pull-to-refresh and auto-scrolls to the current period on load.
struct ScheduleView: View {
    /// ViewModel managing schedule data and state
    @ObservedObject var viewModel: ScheduleViewModel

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
            .overlay(Color.black.opacity(0.2))

            // Content
            switch viewModel.viewState {
            case .loading:
                loadingView
            case .loaded:
                if let schedule = viewModel.schedule {
                    timelineView(schedule: schedule, now: viewModel.trustedCurrentDate)
                } else {
                    errorView(message: "Schedule data is missing.")
                }
            case .afterSchool:
                afterSchoolView
            case .error(let message):
                errorView(message: message)
            }
        }
        .navigationTitle(navigationTitle)
        .navigationBarTitleDisplayMode(.inline)
        .toolbarColorScheme(.dark, for: .navigationBar)
        .refreshable {
            await viewModel.fetchSchedule(for: viewModel.trustedCurrentDate)
        }
        .onAppear {
            // Schedule is populated by .policyDidUpdate notification from PolicySynchronizer.
            // No need to fetch independently — cache or notification will fill it.
        }
    }

    // MARK: - Navigation Title

    /// Formatted date string for navigation bar (e.g., "Monday, Jan 15")
    private var navigationTitle: String {
        guard let date = viewModel.schedule?.date else { return "Schedule" }
        let formatter = DateFormatter()
        formatter.dateFormat = "EEEE, MMM d"
        return formatter.string(from: date)
    }

    // MARK: - Loading View

    /// Loading state with spinner while fetching schedule data
    private var loadingView: some View {
        VStack(spacing: 16) {
            ProgressView()
                .scaleEffect(1.5)
                .tint(.white)
            Text("Loading schedule...")
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.7))
        }
    }

    // MARK: - Error View

    /// Error state view with retry button.
    /// - Parameter message: The error message to display
    private func errorView(message: String) -> some View {
        VStack(spacing: 20) {
            Image(systemName: "calendar.badge.exclamationmark")
                .font(.system(size: 50))
                .foregroundStyle(.orange)

            Text("Couldn't Load Schedule")
                .font(.title3.weight(.semibold))
                .foregroundStyle(.white)

            Text(message)
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.7))
                .multilineTextAlignment(.center)
                .padding(.horizontal, 40)

            Button {
                Task {
                    await viewModel.fetchSchedule(for: viewModel.trustedCurrentDate)
                }
            } label: {
                Label("Try Again", systemImage: "arrow.clockwise")
                    .font(.headline)
            }
            .buttonStyle(.borderedProminent)
            .tint(.orange)
        }
    }

    // MARK: - After School View

    /// View shown when all periods for the day are complete
    private var afterSchoolView: some View {
        VStack(spacing: 16) {
            Image(systemName: "sun.max.fill")
                .font(.system(size: 60))
                .foregroundStyle(.yellow)

            Text("School's Out!")
                .font(.title.weight(.semibold))
                .foregroundStyle(.white)

            Text("Your schedule for today is complete.")
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.7))
        }
    }

    // MARK: - Timeline View

    /// Main timeline display showing all periods with visual indicators.
    /// Auto-scrolls to current period on appear.
    /// - Parameters:
    ///   - schedule: The daily schedule with period data
    ///   - now: Current trusted time for determining period status
    private func timelineView(schedule: DailySchedule, now: Date) -> some View {
        let timeFormatter = schedule.timeFormatter()

        return ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 0) {
                    ForEach(Array(schedule.periods.enumerated()), id: \.element.id) { index, period in
                        let isCurrent = now >= period.startTime && now < period.endTime
                        let isPast = now >= period.endTime
                        let isLast = index == schedule.periods.count - 1

                        TimelineRow(
                            period: period,
                            timeFormatter: timeFormatter,
                            isCurrent: isCurrent,
                            isPast: isPast,
                            isLast: isLast,
                            now: now
                        )
                        .id(period.id)
                    }

                    // End of day indicator
                    if let lastPeriod = schedule.periods.last {
                        EndOfDayRow(
                            endTime: lastPeriod.endTime,
                            timeFormatter: timeFormatter,
                            isComplete: now >= lastPeriod.endTime
                        )
                    }
                }
                .padding(.vertical, 28)
            }
            .onAppear {
                // Scroll to current period
                if let currentId = schedule.periods.first(where: {
                    now >= $0.startTime && now < $0.endTime
                })?.id {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                        withAnimation(.easeOut(duration: 0.4)) {
                            proxy.scrollTo(currentId, anchor: .center)
                        }
                    }
                }
            }
        }
    }
}

// MARK: - TimelineRow

/// Individual row in the schedule timeline displaying a single period.
///
/// Visual states:
/// - Past: Green checkmark, dimmed text
/// - Current: Glowing accent dot, "NOW" badge, full opacity
/// - Future: Simple dot, slightly dimmed text
///
/// Row height scales with period duration (longer periods = taller rows).
struct TimelineRow: View {
    /// The period information to display
    let period: PeriodInfo
    /// Formatter using school timezone
    let timeFormatter: DateFormatter
    /// Whether this is the currently active period
    let isCurrent: Bool
    /// Whether this period has already ended
    let isPast: Bool
    /// Whether this is the last period (no trailing line)
    let isLast: Bool
    /// Current time for progress calculation
    let now: Date

    /// Progress through the current period (0.0 to 1.0)
    private var periodProgress: CGFloat {
        guard isCurrent else { return 0 }
        let total = period.endTime.timeIntervalSince(period.startTime)
        let elapsed = now.timeIntervalSince(period.startTime)
        guard total > 0 else { return 0 }
        return CGFloat(min(max(elapsed / total, 0), 1))
    }

    /// Whether this period type has restrictions applied
    private var isRestricted: Bool {
        switch period.periodType {
        case .classPeriod, .studyHall, .assembly:
            return true
        default:
            return false
        }
    }

    /// Calculated row height based on period duration.
    /// Longer periods get proportionally taller rows:
    /// - 5 min passing ≈ 70pt
    /// - 50 min class ≈ 135pt
    /// - 80 min block ≈ 180pt
    private var rowHeight: CGFloat {
        let minutes = period.duration / 60
        // Base height + scaled by duration
        // 5 min passing ≈ 70pt, 50 min class ≈ 135pt, 80 min block ≈ 180pt
        let height = 60 + (minutes * 1.5)
        return max(70, min(height, 200)) // Clamp between 70-200pt
    }

    /// Color for the timeline node and current period accents
    private var accentColor: Color {
        if isCurrent {
            return isRestricted ? .orange : .green
        }
        return isPast ? .white.opacity(0.3) : .white.opacity(0.6)
    }

    /// Formatted start time string for display
    private var timeString: String {
        timeFormatter.string(from: period.startTime)
    }

    var body: some View {
        HStack(alignment: .top, spacing: 20) {
            // Time column - wider to prevent wrapping
            Text(timeString)
                .font(.system(size: 15, weight: .medium, design: .monospaced))
                .foregroundStyle(isCurrent ? .white : .white.opacity(0.6))
                .frame(width: 85, alignment: .trailing)

            // Timeline node and line
            VStack(spacing: 0) {
                // Node - checkmark for past, glowing dot for current, simple dot for future
                ZStack {
                    if isPast {
                        // Green checkmark for completed periods
                        Image(systemName: "checkmark.circle.fill")
                            .font(.system(size: 18))
                            .foregroundStyle(.green)
                    } else if isCurrent {
                        // Glowing dot for current period
                        Circle()
                            .fill(accentColor)
                            .frame(width: 16, height: 16)
                            .shadow(color: accentColor, radius: 8)
                    } else {
                        // Simple dot for future periods
                        Circle()
                            .fill(.white.opacity(0.4))
                            .frame(width: 12, height: 12)
                    }
                }
                .frame(width: 24, height: 24)

                // Line connecting to next period (or end-of-day indicator)
                GeometryReader { lineGeometry in
                    ZStack(alignment: .top) {
                        // Background line (unfilled portion)
                        Rectangle()
                            .fill(isPast ? .green.opacity(0.4) : .white.opacity(0.25))
                            .frame(width: 2)

                        // Progress fill for current period
                        if isCurrent {
                            Rectangle()
                                .fill(accentColor)
                                .frame(width: 2, height: lineGeometry.size.height * periodProgress)
                        }
                    }
                }
                .frame(width: 2)
                .frame(maxHeight: .infinity)

            }
            .frame(width: 24)

            // Period content
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 10) {
                    Text(period.periodName)
                        .font(.system(size: 18, weight: isCurrent ? .semibold : .medium))
                        .foregroundStyle(isPast ? .white.opacity(0.5) : .white)

                    if isCurrent {
                        Text("NOW")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundStyle(.white)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 3)
                            .background(accentColor)
                            .clipShape(Capsule())
                    }
                }

                HStack(spacing: 16) {
                    // Restriction status
                    HStack(spacing: 5) {
                        Image(systemName: isRestricted ? "lock.fill" : "lock.open.fill")
                            .font(.system(size: 12))
                        Text(isRestricted ? "Shielded" : "Free")
                            .font(.system(size: 14))
                    }
                    .foregroundStyle(isPast ? .white.opacity(0.4) : (isRestricted ? .orange : .green))

                    // Duration
                    let minutes = Int(period.duration / 60)
                    Text("\(minutes) min")
                        .font(.system(size: 14))
                        .foregroundStyle(.white.opacity(isPast ? 0.3 : 0.5))
                }
            }
            Spacer()
        }
        .frame(minHeight: rowHeight)
        .padding(.horizontal, 24)
    }
}

// MARK: - EndOfDayRow

/// Terminal indicator showing the end of the school day.
///
/// Displays:
/// - End time on the left (matching period time column)
/// - Terminating dot in the timeline column
/// - "End of Day" label on the right
struct EndOfDayRow: View {
    /// The end time of the last period
    let endTime: Date
    /// Formatter using school timezone
    let timeFormatter: DateFormatter
    /// Whether all periods are complete (day is over)
    let isComplete: Bool

    /// Formatted end time string for display
    private var timeString: String {
        timeFormatter.string(from: endTime)
    }

    var body: some View {
        HStack(alignment: .center, spacing: 20) {
            // Time column
            Text(timeString)
                .font(.system(size: 15, weight: .medium, design: .monospaced))
                .foregroundStyle(isComplete ? .white.opacity(0.6) : .white.opacity(0.4))
                .frame(width: 85, alignment: .trailing)

            // Timeline terminating dot
            Circle()
                .fill(isComplete ? .green : .white.opacity(0.4))
                .frame(width: 10, height: 10)
                .frame(width: 24)

            // End of day label
            Text("School's Out!")
                .font(.system(size: 16, weight: .medium))
                .foregroundStyle(isComplete ? .white.opacity(0.6) : .white.opacity(0.4))

            Spacer()
        }
        .padding(.horizontal, 24)
        .padding(.top, 4)
    }
}

// MARK: Previews
#if DEBUG
struct ScheduleView_Previews: PreviewProvider {
    static let services = createPreviewServices()

    static var previews: some View {
        NavigationView {
            ScheduleView(viewModel: createPreviewViewModel(
                state: .loading,
                apiService: services.apiService
            ))
        }
        .previewDisplayName("Loading State (Static API)")

        NavigationView {
            // This will use the static data from APIService.fetchSchedule
            ScheduleView(viewModel: ScheduleViewModel(apiService: services.apiService))
        }
        .previewDisplayName("Loaded State (Static API)")

        NavigationView {
            ScheduleView(viewModel: createPreviewViewModel(
                state: .error(message: "Failed to connect. (Preview)"),
                apiService: services.apiService
            ))
        }
        .previewDisplayName("Error State (UI Preview)")
    }

    static func createPreviewViewModel(state: ScheduleViewState, apiService: APIServiceProtocol) -> ScheduleViewModel {
        let vm = ScheduleViewModel(apiService: apiService)
        // Similar to DashboardView, forcing state can be tricky if VM fetches on init.
        if state != .loading {
            vm.viewState = state
            if state == .loaded {
                // vm.schedule = ScheduleViewModel.createMockScheduleForPreview(using: apiService)
                // The real APIService will provide its static schedule, so this might not be needed
                // or could be used if the static data from APIService is nil initially.
            } else {
                vm.schedule = nil
            }
        }
        return vm
    }
}
#endif
