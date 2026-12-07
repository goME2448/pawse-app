/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseLiveActivityLiveActivity.swift
 * @description Live Activity widget for displaying current period status on lock screen and Dynamic Island.
 * @module PawseLiveActivity
 */

import ActivityKit
import WidgetKit
import SwiftUI

// MARK: - Activity Attributes

/// Attributes for the Pawse Live Activity.
///
/// The Live Activity displays current period information on:
/// - **Lock Screen**: Full view with Goldie mascot, period name, timer, and progress bar
/// - **Dynamic Island (Expanded)**: Period name, lock status icon, and time remaining
/// - **Dynamic Island (Compact)**: Lock icon and time only
/// - **Dynamic Island (Minimal)**: Just the lock icon
struct PawseLiveActivityAttributes: ActivityAttributes {

    /// Dynamic content state that updates throughout the period.
    public struct ContentState: Codable, Hashable {
        /// Display name of the current period.
        var periodName: String

        /// Formatted time remaining (e.g., "23m", "1h 5m").
        var timeRemaining: String

        /// When the period started.
        var startTime: Date

        /// When the period ends.
        var endTime: Date

        /// Whether restrictions are currently active.
        var isRestricted: Bool

        /// Status text (e.g., "Pawsed", "Free Time").
        var statusText: String

        /// Teacher name for class periods.
        var teacherName: String?

        /// Period number (e.g., "3rd Period").
        var periodNumber: String?

        /// Name of the applied policy.
        var policyName: String?

        /// Active exception description (if any).
        var activeException: String?

        /// Whether this is an emergency override mode.
        var isEmergencyMode: Bool = false

        /// Whether the student is currently off campus.
        var isOffCampus: Bool = false

        /// Progress through the current period (0.0 to 1.0).
        var progress: Double {
            // Don't calculate progress for emergency mode
            guard !isEmergencyMode else { return 0 }
            let now = Date()
            let total = endTime.timeIntervalSince(startTime)
            let elapsed = now.timeIntervalSince(startTime)
            guard total > 0 else { return 0 }
            return min(max(elapsed / total, 0), 1)
        }
    }

    /// Student's display name (static for the activity's lifetime).
    var studentName: String

    /// School name (static for the activity's lifetime).
    var schoolName: String
}

// MARK: - Content State Helpers

extension PawseLiveActivityAttributes.ContentState {

    /// Creates a content state for a restricted period.
    ///
    /// - Parameters:
    ///   - periodName: Display name of the period.
    ///   - periodNumber: Period number string.
    ///   - teacherName: Teacher's name.
    ///   - startTime: When the period started.
    ///   - endTime: When the period ends.
    ///   - policyName: Name of the applied policy.
    ///   - activeException: Description of active exception (if any).
    /// - Returns: A content state configured for restricted mode.
    static func restricted(
        periodName: String,
        periodNumber: String?,
        teacherName: String?,
        startTime: Date,
        endTime: Date,
        policyName: String?,
        activeException: String? = nil
    ) -> Self {
        Self(
            periodName: periodName,
            timeRemaining: formatTime(until: endTime),
            startTime: startTime,
            endTime: endTime,
            isRestricted: true,
            statusText: "Pawsed",
            teacherName: teacherName,
            periodNumber: periodNumber,
            policyName: policyName,
            activeException: activeException
        )
    }

    /// Creates a content state for an unrestricted period.
    ///
    /// - Parameters:
    ///   - periodName: Display name of the period (e.g., "Lunch").
    ///   - startTime: When the period started.
    ///   - endTime: When the period ends.
    /// - Returns: A content state configured for free time.
    static func unrestricted(periodName: String, startTime: Date, endTime: Date) -> Self {
        Self(
            periodName: periodName,
            timeRemaining: formatTime(until: endTime),
            startTime: startTime,
            endTime: endTime,
            isRestricted: false,
            statusText: "Free Time",
            teacherName: nil,
            periodNumber: nil,
            policyName: nil,
            activeException: nil
        )
    }

    /// Creates a content state for a period with an active exception.
    ///
    /// - Parameters:
    ///   - periodName: Display name of the period.
    ///   - periodNumber: Period number string.
    ///   - teacherName: Teacher's name.
    ///   - startTime: When the period started.
    ///   - endTime: When the period ends.
    ///   - exceptionDescription: Description of the exception (e.g., "Texting access granted").
    /// - Returns: A content state configured for exception mode.
    static func exception(
        periodName: String,
        periodNumber: String?,
        teacherName: String?,
        startTime: Date,
        endTime: Date,
        exceptionDescription: String
    ) -> Self {
        Self(
            periodName: periodName,
            timeRemaining: formatTime(until: endTime),
            startTime: startTime,
            endTime: endTime,
            isRestricted: false,
            statusText: "Exception Active",
            teacherName: teacherName,
            periodNumber: periodNumber,
            policyName: nil,
            activeException: exceptionDescription
        )
    }

    /// Creates a content state for emergency override mode.
    ///
    /// Emergency mode shows a special UI with red tint and no timer.
    /// All restrictions are lifted until the emergency is cleared.
    ///
    /// - Returns: A content state configured for emergency override mode.
    static func emergencyOverride() -> Self {
        let now = Date()
        return Self(
            periodName: "Emergency Mode",
            timeRemaining: "",
            startTime: now,
            endTime: now.addingTimeInterval(24 * 60 * 60), // Placeholder, not displayed
            isRestricted: false,
            statusText: "All Shields Lifted",
            teacherName: nil,
            periodNumber: nil,
            policyName: nil,
            activeException: nil,
            isEmergencyMode: true
        )
    }

    /// Creates a content state for when student is off campus.
    ///
    /// Shows unrestricted status while preserving period information
    /// so the student knows when the period ends.
    ///
    /// - Parameters:
    ///   - periodName: Display name of the current period.
    ///   - periodNumber: Period number string.
    ///   - startTime: When the period started.
    ///   - endTime: When the period ends.
    /// - Returns: A content state configured for off-campus mode.
    static func offCampus(
        periodName: String,
        periodNumber: String?,
        startTime: Date,
        endTime: Date
    ) -> Self {
        Self(
            periodName: periodName,
            timeRemaining: formatTime(until: endTime),
            startTime: startTime,
            endTime: endTime,
            isRestricted: false,
            statusText: "Off Campus",
            teacherName: nil,
            periodNumber: periodNumber,
            policyName: nil,
            activeException: nil,
            isEmergencyMode: false,
            isOffCampus: true
        )
    }

    /// Formats the time remaining until end time.
    private static func formatTime(until endTime: Date) -> String {
        let remaining = endTime.timeIntervalSince(Date())
        guard remaining > 0 else { return "0m" }
        let minutes = Int(remaining / 60)
        return minutes < 60 ? "\(minutes)m" : "\(minutes / 60)h \(minutes % 60)m"
    }
}

// MARK: - Live Activity Widget

/// The Live Activity widget configuration.
struct PawseLiveActivityLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: PawseLiveActivityAttributes.self) { context in
            // Lock Screen / Banner view
            LockScreenLiveActivityView(context: context)
        } dynamicIsland: { context in
            DynamicIsland {
                // Expanded region - Leading (Goldie mascot)
                DynamicIslandExpandedRegion(.leading) {
                    if context.state.isEmergencyMode {
                        Text("🚨")
                            .font(.title2)
                    } else {
                        Image(goldieDIExpanded(for: context.state))
                            .resizable()
                            .scaledToFit()
                            .frame(width: 36, height: 36)
                    }
                }

                // Expanded region - Trailing (countdown timer)
                DynamicIslandExpandedRegion(.trailing) {
                    if context.state.isEmergencyMode {
                        Text("SOS")
                            .font(.subheadline)
                            .fontWeight(.heavy)
                            .foregroundStyle(.red)
                    } else {
                        Text(timerInterval: Date()...context.state.endTime, countsDown: true)
                            .font(.system(.subheadline, design: .rounded))
                            .fontWeight(.bold)
                            .monospacedDigit()
                            .foregroundStyle(.white)
                    }
                }

                // Expanded region - Center (period name + status)
                DynamicIslandExpandedRegion(.center) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(context.state.periodName)
                            .font(.subheadline)
                            .fontWeight(.semibold)
                            .lineLimit(1)
                            .foregroundStyle(.white)

                        HStack(spacing: 4) {
                            Circle()
                                .fill(expandedAccentColor(for: context.state))
                                .frame(width: 6, height: 6)
                            Text(context.state.statusText)
                                .font(.caption2)
                                .foregroundStyle(.white.opacity(0.7))
                        }
                    }
                }

                // Expanded region - Bottom (progress bar + details)
                DynamicIslandExpandedRegion(.bottom) {
                    if context.state.isEmergencyMode {
                        Text("All shields lifted until further notice")
                            .font(.caption2)
                            .foregroundStyle(.white.opacity(0.6))
                    } else {
                        VStack(spacing: 8) {
                            // Exception banner
                            if let exception = context.state.activeException {
                                HStack(spacing: 4) {
                                    Image(systemName: "checkmark.circle.fill")
                                        .font(.caption2)
                                        .foregroundStyle(.green)
                                    Text(exception)
                                        .font(.caption2)
                                        .foregroundStyle(.white.opacity(0.8))
                                    Spacer()
                                }
                            }

                            // Detail row: teacher/period on left, period number on right
                            if context.state.teacherName != nil || context.state.periodNumber != nil {
                                HStack {
                                    if let teacher = context.state.teacherName {
                                        Text(teacher)
                                            .font(.caption2)
                                            .foregroundStyle(.white.opacity(0.6))
                                    }
                                    Spacer()
                                    if let period = context.state.periodNumber {
                                        Text(period)
                                            .font(.caption2)
                                            .foregroundStyle(.white.opacity(0.6))
                                    }
                                }
                            }

                            // Progress bar
                            GeometryReader { geo in
                                ZStack(alignment: .leading) {
                                    RoundedRectangle(cornerRadius: 2.5)
                                        .fill(.white.opacity(0.15))
                                        .frame(height: 5)

                                    RoundedRectangle(cornerRadius: 2.5)
                                        .fill(expandedAccentColor(for: context.state))
                                        .frame(
                                            width: geo.size.width * context.state.progress,
                                            height: 5
                                        )
                                }
                            }
                            .frame(height: 5)
                        }
                    }
                }
            } compactLeading: {
                // Compact leading - Goldie icon
                if context.state.isEmergencyMode {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .foregroundStyle(.red)
                } else {
                    Image(goldieDITiny(for: context.state))
                        .resizable()
                        .scaledToFit()
                        .frame(width: 20, height: 20)
                }
            } compactTrailing: {
                // Compact trailing - countdown timer
                if context.state.isEmergencyMode {
                    Text("SOS")
                        .font(.caption2)
                        .fontWeight(.bold)
                        .foregroundStyle(.red)
                } else {
                    Text(timerInterval: Date()...context.state.endTime, countsDown: true, showsHours: false)
                        .monospacedDigit()
                        .foregroundStyle(.white)
                        .frame(width: 46)
                }
            } minimal: {
                // Minimal mode - Goldie only
                if context.state.isEmergencyMode {
                    Text("🚨").font(.system(size: 12))
                } else {
                    Image(goldieDITiny(for: context.state))
                        .resizable()
                        .scaledToFit()
                        .frame(width: 16, height: 16)
                }
            }
        }
    }
}

// MARK: - Lock Screen View

/// Full lock screen view for the Live Activity.
struct LockScreenLiveActivityView: View {
    let context: ActivityViewContext<PawseLiveActivityAttributes>

    /// Accent color based on restriction state.
    private var accentColor: Color {
        if context.state.isEmergencyMode {
            return .red
        }
        if context.state.isOffCampus {
            return .blue
        }
        return context.state.isRestricted ? .orange : .green
    }

    /// Goldie mascot image based on restriction state.
    private var goldieImageName: String {
        if context.state.isOffCampus { return "GoldieStickWidget" }
        if context.state.activeException != nil { return "GoldieWinkWidget" }
        return context.state.isRestricted ? "GoldieSeriousWidget" : "GoldieHappyWidget"
    }

    /// Background gradient based on mode.
    private var backgroundGradient: LinearGradient {
        if context.state.isEmergencyMode {
            return LinearGradient(
                colors: [
                    Color(red: 0.6, green: 0.1, blue: 0.1),
                    Color(red: 0.8, green: 0.2, blue: 0.2)
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
        }
        return LinearGradient(
            colors: [
                Color(red: 0.4, green: 0.3, blue: 0.9),
                Color(red: 0.6, green: 0.4, blue: 0.95)
            ],
            startPoint: .topLeading,
            endPoint: .bottomTrailing
        )
    }

    var body: some View {
        if context.state.isEmergencyMode {
            // Emergency mode: simplified layout with alarm emoji, no timer
            emergencyModeView
        } else {
            // Normal mode: full layout with Goldie, timer, progress bar
            normalModeView
        }
    }

    /// Emergency mode view - clean, urgent appearance.
    private var emergencyModeView: some View {
        HStack(spacing: 16) {
            // Left: Emergency icon
            Text("🚨")
                .font(.system(size: 44))

            // Center: Emergency info
            VStack(alignment: .leading, spacing: 4) {
                Text("Emergency Mode")
                    .font(.headline)
                    .fontWeight(.bold)
                    .foregroundStyle(.white)

                Text("All Shields Lifted")
                    .font(.subheadline)
                    .foregroundStyle(.white.opacity(0.9))
            }

            Spacer()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 16)
        .activityBackgroundTint(Color.clear)
        .background(backgroundGradient)
    }

    /// Normal mode view - full layout with all information.
    private var normalModeView: some View {
        VStack(spacing: 12) {
            // Top row: Goldie, period info, time
            HStack(spacing: 12) {
                // Left: Goldie mascot
                Image(goldieImageName)
                    .renderingMode(.original)
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .frame(width: 48, height: 48)

                // Center: Period info
                VStack(alignment: .leading, spacing: 4) {
                    Text(context.state.periodName)
                        .font(.headline)
                        .fontWeight(.bold)
                        .foregroundStyle(.white)
                        .lineLimit(2)
                        .minimumScaleFactor(0.7)

                    // Hide status line when exception banner is showing to avoid redundancy
                    if context.state.activeException == nil {
                        HStack(spacing: 6) {
                            Circle()
                                .fill(accentColor)
                                .frame(width: 6, height: 6)
                            Text(context.state.statusText)
                                .font(.subheadline)
                                .foregroundStyle(.white.opacity(0.8))
                        }
                    }
                }

                Spacer()

                // Right: Real-time countdown with seconds
                Text(timerInterval: Date()...context.state.endTime, countsDown: true)
                    .font(.system(size: 20, weight: .bold, design: .rounded))
                    .monospacedDigit()
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.trailing)
            }

            // Exception banner (if active)
            if let exception = context.state.activeException {
                HStack(spacing: 8) {
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundStyle(.green)
                    Text(exception)
                        .font(.caption)
                        .fontWeight(.medium)
                        .foregroundStyle(.white)
                    Spacer()
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(
                    RoundedRectangle(cornerRadius: 8)
                        .fill(.white.opacity(0.15))
                )
            }

            // Progress bar
            GeometryReader { geo in
                ZStack(alignment: .leading) {
                    RoundedRectangle(cornerRadius: 3)
                        .fill(.white.opacity(0.2))
                        .frame(height: 6)

                    RoundedRectangle(cornerRadius: 3)
                        .fill(accentColor)
                        .frame(width: geo.size.width * context.state.progress, height: 6)
                }
            }
            .frame(height: 6)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 14)
        .activityBackgroundTint(Color.clear)
        .background(backgroundGradient)
    }
}

// MARK: - Dynamic Island Goldie Helpers

/// Returns the Goldie tiny asset name for compact/minimal Dynamic Island.
private func goldieDITiny(for state: PawseLiveActivityAttributes.ContentState) -> String {
    if state.isOffCampus { return "GoldieStickTiny" }
    if state.activeException != nil { return "GoldieWinkTiny" }
    return state.isRestricted ? "GoldieSeriousTiny" : "GoldieHappyTiny"
}

/// Returns the accent color for the expanded Dynamic Island.
private func expandedAccentColor(for state: PawseLiveActivityAttributes.ContentState) -> Color {
    if state.isEmergencyMode { return .red }
    if state.isOffCampus { return .blue }
    if state.activeException != nil { return .green }
    return state.isRestricted ? .orange : .green
}

/// Returns the larger Goldie asset name for expanded Dynamic Island.
private func goldieDIExpanded(for state: PawseLiveActivityAttributes.ContentState) -> String {
    if state.isOffCampus { return "GoldieStickWidget" }
    if state.activeException != nil { return "GoldieWinkWidget" }
    return state.isRestricted ? "GoldieSeriousWidget" : "GoldieHappyWidget"
}

// MARK: - Previews

#Preview("Restricted", as: .content, using: PawseLiveActivityAttributes(studentName: "Alex", schoolName: "Lincoln High")) {
    PawseLiveActivityLiveActivity()
} contentStates: {
    PawseLiveActivityAttributes.ContentState.restricted(
        periodName: "AP Chemistry",
        periodNumber: "3rd Period",
        teacherName: "Mr. Johnson",
        startTime: Date().addingTimeInterval(-30 * 60),
        endTime: Date().addingTimeInterval(23 * 60),
        policyName: "Standard Shields"
    )
}

#Preview("With Exception", as: .content, using: PawseLiveActivityAttributes(studentName: "Alex", schoolName: "Lincoln High")) {
    PawseLiveActivityLiveActivity()
} contentStates: {
    PawseLiveActivityAttributes.ContentState.restricted(
        periodName: "AP Chemistry",
        periodNumber: "3rd Period",
        teacherName: "Mr. Johnson",
        startTime: Date().addingTimeInterval(-30 * 60),
        endTime: Date().addingTimeInterval(23 * 60),
        policyName: "Standard Shields",
        activeException: "Calculator access granted"
    )
}

#Preview("Unrestricted", as: .content, using: PawseLiveActivityAttributes(studentName: "Alex", schoolName: "Lincoln High")) {
    PawseLiveActivityLiveActivity()
} contentStates: {
    PawseLiveActivityAttributes.ContentState.unrestricted(
        periodName: "Lunch",
        startTime: Date().addingTimeInterval(-10 * 60),
        endTime: Date().addingTimeInterval(35 * 60)
    )
}

#Preview("Long Class Name", as: .content, using: PawseLiveActivityAttributes(studentName: "Alex", schoolName: "Lincoln High")) {
    PawseLiveActivityLiveActivity()
} contentStates: {
    PawseLiveActivityAttributes.ContentState.restricted(
        periodName: "AP Advanced Placement World History",
        periodNumber: "5th Period",
        teacherName: "Mrs. Richardson-Montgomery",
        startTime: Date().addingTimeInterval(-20 * 60),
        endTime: Date().addingTimeInterval(30 * 60),
        policyName: "Standard Shields"
    )
}

#Preview("Emergency Mode", as: .content, using: PawseLiveActivityAttributes(studentName: "Alex", schoolName: "Lincoln High")) {
    PawseLiveActivityLiveActivity()
} contentStates: {
    PawseLiveActivityAttributes.ContentState.emergencyOverride()
}

#Preview("Off Campus", as: .content, using: PawseLiveActivityAttributes(studentName: "Alex", schoolName: "Lincoln High")) {
    PawseLiveActivityLiveActivity()
} contentStates: {
    PawseLiveActivityAttributes.ContentState.offCampus(
        periodName: "AP Chemistry",
        periodNumber: "3rd Period",
        startTime: Date().addingTimeInterval(-30 * 60),
        endTime: Date().addingTimeInterval(23 * 60)
    )
}
