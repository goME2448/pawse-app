/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseWidgetProvider.swift
 * @description TimelineProvider, Entry, and Views for the Pawse home screen widget.
 *              Reads ScheduledPolicyResponse from App Group UserDefaults to display
 *              current period status, countdown, and restriction state.
 * @module PawseWidget
 */

import WidgetKit
import SwiftUI

// MARK: - App Group Constants (Widget-local copy)

/// App Group constants duplicated for widget extension (extensions compile separately).
private enum WidgetAppGroup {
    static let identifier = "group.com.LockInApp.DeviceActivityMonitor"
    static let scheduledPoliciesKey = "Pawse_ScheduledPolicies"
    static let isOnCampusKey = "Pawse_IsOnCampus"
}

// MARK: - Widget Entry

/// Timeline entry containing the data needed to render the widget.
struct PawseWidgetEntry: TimelineEntry {
    /// When this entry becomes current.
    let date: Date

    /// Name of the current or next period.
    let periodName: String

    /// Whether restrictions are active.
    let isRestricted: Bool

    /// Status text (e.g., "Pawsed", "Free Time", "No School").
    let statusText: String

    /// When the current period ends (for countdown timer).
    let periodEndTime: Date?

    /// When the current period started (for progress calculation).
    let periodStartTime: Date?

    /// Name of the next period (medium widget).
    let nextPeriodName: String?

    /// Whether this is a placeholder/preview entry.
    let isPlaceholder: Bool

    /// Whether the student is off campus.
    let isOffCampus: Bool

    /// Whether there is an emergency override.
    let isEmergencyMode: Bool

    /// Whether there is an active exception.
    let hasException: Bool

    /// All periods for the day (for large widget timeline)
    let allPeriods: [WidgetPeriodSummary]

    /// School hours start time string "HH:mm" (for timeline bounds)
    let schoolHoursStart: String?

    /// School hours end time string "HH:mm" (for timeline bounds)
    let schoolHoursEnd: String?

    /// School timezone identifier (for display formatting)
    let schoolTimezone: String?

    /// Exception reason text (for display)
    let exceptionReason: String?

    /// Progress through the current period (0.0 to 1.0).
    var progress: Double {
        guard let start = periodStartTime, let end = periodEndTime else { return 0 }
        let total = end.timeIntervalSince(start)
        let elapsed = date.timeIntervalSince(start)
        guard total > 0 else { return 0 }
        return min(max(elapsed / total, 0), 1)
    }

    /// Placeholder entry for widget gallery and loading states.
    static let placeholder = PawseWidgetEntry(
        date: .now,
        periodName: "3rd Period",
        isRestricted: true,
        statusText: "Pawsed",
        periodEndTime: .now.addingTimeInterval(1800),
        periodStartTime: .now.addingTimeInterval(-1800),
        nextPeriodName: "Lunch",
        isPlaceholder: true,
        isOffCampus: false,
        isEmergencyMode: false,
        hasException: false,
        allPeriods: [],
        schoolHoursStart: nil,
        schoolHoursEnd: nil,
        schoolTimezone: nil,
        exceptionReason: nil
    )
}

// MARK: - Timeline Provider

/// Provides timeline entries by reading policy data from App Group UserDefaults.
///
/// Generates entries for each period transition so the widget updates automatically
/// at period boundaries. Uses `.atEnd` reload policy to refresh when the last
/// entry expires.
struct PawseWidgetProvider: TimelineProvider {

    func placeholder(in context: Context) -> PawseWidgetEntry {
        .placeholder
    }

    func getSnapshot(in context: Context, completion: @escaping (PawseWidgetEntry) -> Void) {
        completion(currentEntry() ?? .placeholder)
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<PawseWidgetEntry>) -> Void) {
        var entries: [PawseWidgetEntry] = []
        let now = Date()

        guard let policies = loadPolicies() else {
            // No data — show diagnostic status and retry in 5 minutes
            let diagStatus = diagnosePolicyFailure()
            let entry = PawseWidgetEntry(
                date: now,
                periodName: "Pawse",
                isRestricted: false,
                statusText: diagStatus,
                periodEndTime: nil,
                periodStartTime: nil,
                nextPeriodName: nil,
                isPlaceholder: false,
                isOffCampus: false,
                isEmergencyMode: false,
                hasException: false,
                allPeriods: [],
                schoolHoursStart: nil,
                schoolHoursEnd: nil,
                schoolTimezone: nil,
                exceptionReason: nil
            )
            entries.append(entry)
            let timeline = Timeline(entries: entries, policy: .after(now.addingTimeInterval(300)))
            completion(timeline)
            return
        }

        // Handle no-school days
        if policies.noSchool == true {
            let entry = PawseWidgetEntry(
                date: now,
                periodName: "No School",
                isRestricted: false,
                statusText: "Day Off",
                periodEndTime: nil,
                periodStartTime: nil,
                nextPeriodName: nil,
                isPlaceholder: false,
                isOffCampus: false,
                isEmergencyMode: false,
                hasException: false,
                allPeriods: [],
                schoolHoursStart: policies.schoolHours.start,
                schoolHoursEnd: policies.schoolHours.end,
                schoolTimezone: policies.schoolHours.timezone,
                exceptionReason: nil
            )
            entries.append(entry)
            let timeline = Timeline(entries: entries, policy: .after(now.addingTimeInterval(3600)))
            completion(timeline)
            return
        }

        // Handle outside school hours
        if !policies.schoolHours.isWithinSchoolHours(now) {
            let entry = PawseWidgetEntry(
                date: now,
                periodName: "Pawse",
                isRestricted: false,
                statusText: "Outside School Hours",
                periodEndTime: nil,
                periodStartTime: nil,
                nextPeriodName: nil,
                isPlaceholder: false,
                isOffCampus: false,
                isEmergencyMode: false,
                hasException: false,
                allPeriods: [],
                schoolHoursStart: policies.schoolHours.start,
                schoolHoursEnd: policies.schoolHours.end,
                schoolTimezone: policies.schoolHours.timezone,
                exceptionReason: nil
            )
            entries.append(entry)
            let timeline = Timeline(entries: entries, policy: .after(now.addingTimeInterval(1800)))
            completion(timeline)
            return
        }

        let isOnCampus = UserDefaults(suiteName: WidgetAppGroup.identifier)?
            .bool(forKey: WidgetAppGroup.isOnCampusKey) ?? true
        let isOffCampus = !isOnCampus
        let isEmergency = policies.emergencyOverride
        let hasException = policies.activeException != nil
        let tz = policies.schoolHours.timezoneObject ?? .current

        let currentTimeString = timeString(from: now, timezone: tz)
        let allPeriods: [WidgetPeriodSummary] = policies.scheduledPolicies
            .sorted { $0.startTime < $1.startTime }
            .map { policy in
                WidgetPeriodSummary(
                    periodName: policy.periodName,
                    periodType: policy.periodType,
                    startTime: policy.startTime,
                    endTime: policy.endTime,
                    isRestricted: isEmergency ? false : policy.isRestricted,
                    isCurrent: policy.startTime <= currentTimeString && policy.endTime > currentTimeString
                )
            }

        // Generate an entry for the current state
        let currentPolicy = findCurrentPolicy(in: policies, at: now)
        let nextPolicy = findNextPolicy(in: policies, after: now)

        let entry = PawseWidgetEntry(
            date: now,
            periodName: currentPolicy?.periodName ?? "Free Time",
            isRestricted: isEmergency ? false : (isOffCampus ? false : (currentPolicy?.isRestricted ?? false)),
            statusText: statusText(for: currentPolicy, isOffCampus: isOffCampus, isEmergency: isEmergency, hasException: hasException),
            periodEndTime: currentPolicy?.endDate(on: policies.date, timezone: tz),
            periodStartTime: currentPolicy?.startDate(on: policies.date, timezone: tz),
            nextPeriodName: nextPolicy?.periodName,
            isPlaceholder: false,
            isOffCampus: isOffCampus,
            isEmergencyMode: isEmergency,
            hasException: hasException,
            allPeriods: allPeriods,
            schoolHoursStart: policies.schoolHours.start,
            schoolHoursEnd: policies.schoolHours.end,
            schoolTimezone: policies.schoolHours.timezone,
            exceptionReason: policies.activeException?.reason
        )
        entries.append(entry)

        // Generate minute-by-minute entries for the CURRENT period so the progress
        // bar advances smoothly. Text(date, style: .timer) updates live between
        // entries, but the progress bar is computed from entry.date which is frozen.
        if let currentEnd = currentPolicy?.endDate(on: policies.date, timezone: tz),
           let currentStart = currentPolicy?.startDate(on: policies.date, timezone: tz) {
            let intervalSeconds: TimeInterval = 60
            var tick = now.addingTimeInterval(intervalSeconds)
            while tick < currentEnd {
                let tickEntry = PawseWidgetEntry(
                    date: tick,
                    periodName: currentPolicy?.periodName ?? "Free Time",
                    isRestricted: isEmergency ? false : (isOffCampus ? false : (currentPolicy?.isRestricted ?? false)),
                    statusText: statusText(for: currentPolicy, isOffCampus: isOffCampus, isEmergency: isEmergency, hasException: hasException),
                    periodEndTime: currentEnd,
                    periodStartTime: currentStart,
                    nextPeriodName: nextPolicy?.periodName,
                    isPlaceholder: false,
                    isOffCampus: isOffCampus,
                    isEmergencyMode: isEmergency,
                    hasException: hasException,
                    allPeriods: allPeriods,
                    schoolHoursStart: policies.schoolHours.start,
                    schoolHoursEnd: policies.schoolHours.end,
                    schoolTimezone: policies.schoolHours.timezone,
                    exceptionReason: policies.activeException?.reason
                )
                entries.append(tickEntry)
                tick = tick.addingTimeInterval(intervalSeconds)
            }
        }

        // Generate entries for each future period transition
        let sortedPolicies = policies.scheduledPolicies.sorted { $0.startTime < $1.startTime }
        for (index, policy) in sortedPolicies.enumerated() {
            guard let transitionDate = policy.startDate(on: policies.date, timezone: tz),
                  transitionDate > now else { continue }

            let next = index + 1 < sortedPolicies.count ? sortedPolicies[index + 1] : nil

            let transitionEntry = PawseWidgetEntry(
                date: transitionDate,
                periodName: policy.periodName,
                isRestricted: isEmergency ? false : (isOffCampus ? false : policy.isRestricted),
                statusText: statusText(for: policy, isOffCampus: isOffCampus, isEmergency: isEmergency, hasException: hasException),
                periodEndTime: policy.endDate(on: policies.date, timezone: tz),
                periodStartTime: transitionDate,
                nextPeriodName: next?.periodName,
                isPlaceholder: false,
                isOffCampus: isOffCampus,
                isEmergencyMode: isEmergency,
                hasException: hasException,
                allPeriods: allPeriods,
                schoolHoursStart: policies.schoolHours.start,
                schoolHoursEnd: policies.schoolHours.end,
                schoolTimezone: policies.schoolHours.timezone,
                exceptionReason: policies.activeException?.reason
            )
            entries.append(transitionEntry)
        }

        let timeline = Timeline(entries: entries, policy: .atEnd)
        completion(timeline)
    }

    // MARK: - Helpers

    /// Diagnoses why loadPolicies() failed and returns a user-visible status string.
    private func diagnosePolicyFailure() -> String {
        guard let defaults = UserDefaults(suiteName: WidgetAppGroup.identifier) else {
            return "No App Group"
        }

        // Check if ANY Pawse keys exist in this UserDefaults
        let allKeys = defaults.dictionaryRepresentation().keys
        let pawseKeys = allKeys.filter { $0.hasPrefix("Pawse_") }
        print("PawseWidget: App Group has \(allKeys.count) total keys, \(pawseKeys.count) Pawse keys: \(pawseKeys.sorted())")

        guard let data = defaults.data(forKey: WidgetAppGroup.scheduledPoliciesKey) else {
            if pawseKeys.isEmpty {
                return "No Pawse Keys"
            }
            return "Key Missing (\(pawseKeys.count) others)"
        }

        // Data exists but decode failed — try to figure out why
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        do {
            _ = try decoder.decode(WidgetScheduledPolicyResponse.self, from: data)
            return "No Schedule" // Decoded fine, must be transient
        } catch let DecodingError.keyNotFound(key, _) {
            return "Missing: \(key.stringValue)"
        } catch let DecodingError.typeMismatch(type, context) {
            return "Type: \(context.codingPath.map(\.stringValue).joined(separator: "."))→\(type)"
        } catch let DecodingError.valueNotFound(type, context) {
            return "Null: \(context.codingPath.map(\.stringValue).joined(separator: "."))→\(type)"
        } catch {
            return "Err: \(String(describing: error).prefix(30))"
        }
    }

    private func loadPolicies() -> WidgetScheduledPolicyResponse? {
        guard let defaults = UserDefaults(suiteName: WidgetAppGroup.identifier) else {
            print("PawseWidget: CRITICAL - Cannot access App Group UserDefaults")
            return nil
        }
        guard let data = defaults.data(forKey: WidgetAppGroup.scheduledPoliciesKey) else {
            print("PawseWidget: No data found at key '\(WidgetAppGroup.scheduledPoliciesKey)'")
            return nil
        }
        print("PawseWidget: Found \(data.count) bytes of policy data")

        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        do {
            let response = try decoder.decode(WidgetScheduledPolicyResponse.self, from: data)
            print("PawseWidget: Successfully decoded \(response.scheduledPolicies.count) policies for \(response.date)")
            return response
        } catch {
            print("PawseWidget: DECODE ERROR - \(error)")
            // Diagnostic: try to read as raw JSON to see what keys exist
            if let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                print("PawseWidget: Raw JSON keys: \(json.keys.sorted())")
                if let policies = json["scheduled_policies"] as? [[String: Any]], let first = policies.first {
                    print("PawseWidget: First policy keys: \(first.keys.sorted())")
                }
            }
            return nil
        }
    }

    private func currentEntry() -> PawseWidgetEntry? {
        guard let policies = loadPolicies() else { return nil }
        let now = Date()
        let current = findCurrentPolicy(in: policies, at: now)
        let next = findNextPolicy(in: policies, after: now)
        let isOnCampus = UserDefaults(suiteName: WidgetAppGroup.identifier)?
            .bool(forKey: WidgetAppGroup.isOnCampusKey) ?? true
        let tz = policies.schoolHours.timezoneObject ?? .current

        return PawseWidgetEntry(
            date: now,
            periodName: current?.periodName ?? "Free Time",
            isRestricted: current?.isRestricted ?? false,
            statusText: statusText(for: current, isOffCampus: !isOnCampus, isEmergency: policies.emergencyOverride, hasException: policies.activeException != nil),
            periodEndTime: current?.endDate(on: policies.date, timezone: tz),
            periodStartTime: current?.startDate(on: policies.date, timezone: tz),
            nextPeriodName: next?.periodName,
            isPlaceholder: false,
            isOffCampus: !isOnCampus,
            isEmergencyMode: policies.emergencyOverride,
            hasException: policies.activeException != nil,
            allPeriods: [],  // currentEntry is for snapshots, no full timeline needed
            schoolHoursStart: policies.schoolHours.start,
            schoolHoursEnd: policies.schoolHours.end,
            schoolTimezone: policies.schoolHours.timezone,
            exceptionReason: policies.activeException?.reason
        )
    }

    private func findCurrentPolicy(in response: WidgetScheduledPolicyResponse, at date: Date) -> WidgetScheduledPolicy? {
        guard let tz = response.schoolHours.timezoneObject else { return nil }
        let timeString = timeString(from: date, timezone: tz)
        return response.scheduledPolicies.first { $0.startTime <= timeString && $0.endTime > timeString }
    }

    private func findNextPolicy(in response: WidgetScheduledPolicyResponse, after date: Date) -> WidgetScheduledPolicy? {
        guard let tz = response.schoolHours.timezoneObject else { return nil }
        let timeString = timeString(from: date, timezone: tz)
        return response.scheduledPolicies
            .sorted { $0.startTime < $1.startTime }
            .first { $0.startTime > timeString }
    }

    private func timeString(from date: Date, timezone: TimeZone) -> String {
        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm"
        formatter.timeZone = timezone
        return formatter.string(from: date)
    }

    private func statusText(for policy: WidgetScheduledPolicy?, isOffCampus: Bool, isEmergency: Bool, hasException: Bool) -> String {
        if isEmergency { return "Emergency Mode" }
        if isOffCampus { return "Off Campus" }
        if hasException { return "Exception Active" }
        guard let policy = policy else { return "Free Time" }
        if policy.isRestricted { return "Pawsed" }
        return "Free Time"
    }
}

// MARK: - Widget-Local Models (Extensions compile separately)

/// Minimal policy response for widget decoding.
private struct WidgetScheduledPolicyResponse: Codable {
    let scheduledPolicies: [WidgetScheduledPolicy]
    let activeException: WidgetActiveException?
    let emergencyOverride: Bool
    let schoolHours: WidgetSchoolHours
    let date: String
    let noSchool: Bool?

    enum CodingKeys: String, CodingKey {
        case scheduledPolicies = "scheduled_policies"
        case activeException = "active_exception"
        case emergencyOverride = "emergency_override"
        case schoolHours = "school_hours"
        case date
        case noSchool = "no_school"
    }
}

/// Minimal scheduled policy for widget decoding.
private struct WidgetScheduledPolicy: Codable {
    let periodName: String
    let periodType: String
    let startTime: String
    let endTime: String
    let isRestricted: Bool
    let policyName: String?
    let className: String?

    enum CodingKeys: String, CodingKey {
        case periodName = "period_name"
        case periodType = "period_type"
        case startTime = "start_time"
        case endTime = "end_time"
        case isRestricted = "is_restricted"
        case policyName = "policy_name"
        case className = "class_name"
    }

    func startDate(on dateString: String, timezone: TimeZone) -> Date? {
        return dateFrom(dateString: dateString, timeString: startTime, timezone: timezone)
    }

    func endDate(on dateString: String, timezone: TimeZone) -> Date? {
        return dateFrom(dateString: dateString, timeString: endTime, timezone: timezone)
    }

    private static let dateTimeFormatter: DateFormatter = {
        let formatter = DateFormatter()
        formatter.dateFormat = "yyyy-MM-dd HH:mm"
        return formatter
    }()

    private func dateFrom(dateString: String, timeString: String, timezone: TimeZone) -> Date? {
        let formatter = Self.dateTimeFormatter
        formatter.timeZone = timezone
        return formatter.date(from: "\(dateString) \(timeString)")
    }
}

/// Minimal active exception for widget decoding.
private struct WidgetActiveException: Codable {
    let type: String?
    let reason: String?
}

/// School hours with timezone for accurate time comparisons.
private struct WidgetSchoolHours: Codable {
    let start: String
    let end: String
    let timezone: String

    var timezoneObject: TimeZone? {
        TimeZone(identifier: timezone)
    }

    func isWithinSchoolHours(_ date: Date) -> Bool {
        guard let tz = timezoneObject else { return false }
        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm"
        formatter.timeZone = tz
        let currentTime = formatter.string(from: date)
        return currentTime >= start && currentTime < end
    }
}

/// Summary of a period for the large widget day timeline.
struct WidgetPeriodSummary {
    let periodName: String
    let periodType: String
    let startTime: String  // "HH:mm"
    let endTime: String    // "HH:mm"
    let isRestricted: Bool
    let isCurrent: Bool
}

// MARK: - Widget Helpers

/// Returns the Goldie expression asset name for the current widget state.
private func goldieWidgetImage(for entry: PawseWidgetEntry) -> String {
    if entry.isEmergencyMode { return "" }
    if entry.isOffCampus { return "GoldieStickWidget" }
    if entry.hasException { return "GoldieWinkWidget" }
    if entry.periodEndTime == nil && !entry.isPlaceholder { return "GoldieSleepyWidget" }
    return entry.isRestricted ? "GoldieSeriousWidget" : "GoldieHappyWidget"
}

/// Returns the accent color for the current state.
private func widgetAccentColor(for entry: PawseWidgetEntry) -> Color {
    if entry.isEmergencyMode { return .red }
    if entry.isOffCampus { return .blue }
    if entry.hasException { return .cyan }
    return entry.isRestricted ? .orange : .green
}

/// Standard purple gradient for widget backgrounds.
private let purpleGradient = LinearGradient(
    colors: [Color(red: 0.12, green: 0.06, blue: 0.22), Color(red: 0.18, green: 0.10, blue: 0.32)],
    startPoint: .topLeading,
    endPoint: .bottomTrailing
)

/// Red gradient for emergency mode.
private let emergencyGradient = LinearGradient(
    colors: [Color(red: 0.4, green: 0.05, blue: 0.05), Color(red: 0.6, green: 0.1, blue: 0.1)],
    startPoint: .topLeading,
    endPoint: .bottomTrailing
)

// MARK: - Widget Views

/// The home screen widget definition.
struct PawseHomeWidget: Widget {
    let kind = "PawseWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: PawseWidgetProvider()) { entry in
            PawseWidgetEntryView(entry: entry)
        }
        .configurationDisplayName("Pawse Status")
        .description("See your current period and restriction status at a glance.")
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

// MARK: - Widget Entry View

/// Root view that renders the appropriate layout based on widget family.
struct PawseWidgetEntryView: View {
    var entry: PawseWidgetEntry

    @Environment(\.widgetFamily) var family

    var body: some View {
        switch family {
        case .systemSmall:
            SmallWidgetView(entry: entry)
        case .systemMedium:
            MediumWidgetView(entry: entry)
        case .systemLarge:
            LargeWidgetView(entry: entry)
        default:
            SmallWidgetView(entry: entry)
        }
    }
}

// MARK: - Small Widget

struct SmallWidgetView: View {
    let entry: PawseWidgetEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                if entry.isEmergencyMode {
                    Text("\u{1F6A8}")
                        .font(.system(size: 28))
                } else {
                    Image(goldieWidgetImage(for: entry))
                        .resizable()
                        .scaledToFit()
                        .frame(width: 32, height: 32)
                }
                Spacer()
            }

            Spacer()

            Text(entry.periodName)
                .font(.system(size: 15, weight: .bold, design: .rounded))
                .foregroundColor(.white)
                .lineLimit(2)
                .minimumScaleFactor(0.7)

            Text(entry.statusText)
                .font(.system(size: 12, weight: .semibold, design: .rounded))
                .foregroundColor(widgetAccentColor(for: entry))

            if let endTime = entry.periodEndTime {
                Text(endTime, style: .timer)
                    .font(.system(size: 11, weight: .medium, design: .rounded))
                    .monospacedDigit()
                    .foregroundColor(.white.opacity(0.7))
            }

            if entry.periodStartTime != nil && entry.periodEndTime != nil {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        RoundedRectangle(cornerRadius: 2)
                            .fill(Color.white.opacity(0.2))
                            .frame(height: 4)
                        RoundedRectangle(cornerRadius: 2)
                            .fill(widgetAccentColor(for: entry))
                            .frame(width: geo.size.width * entry.progress, height: 4)
                    }
                }
                .frame(height: 4)
            }
        }
        .padding(12)
        .containerBackground(for: .widget) {
            (entry.isEmergencyMode ? emergencyGradient : purpleGradient)
        }
    }
}

// MARK: - Medium Widget

struct MediumWidgetView: View {
    let entry: PawseWidgetEntry

    var body: some View {
        VStack(spacing: 0) {
            // Top row: Goldie + Period name + Timer
            HStack(spacing: 10) {
                if entry.isEmergencyMode {
                    Text("\u{1F6A8}")
                        .font(.system(size: 32))
                } else {
                    Image(goldieWidgetImage(for: entry))
                        .resizable()
                        .scaledToFit()
                        .frame(width: 38, height: 38)
                }

                VStack(alignment: .leading, spacing: 2) {
                    Text(entry.periodName)
                        .font(.system(size: 18, weight: .bold, design: .rounded))
                        .foregroundColor(.white)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)

                    HStack(spacing: 5) {
                        Circle()
                            .fill(widgetAccentColor(for: entry))
                            .frame(width: 6, height: 6)
                        Text(entry.statusText)
                            .font(.system(size: 13, weight: .semibold, design: .rounded))
                            .foregroundColor(widgetAccentColor(for: entry))
                    }
                }

                Spacer()

                if let endTime = entry.periodEndTime {
                    Text(endTime, style: .timer)
                        .font(.system(size: 26, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .foregroundColor(.white)
                }
            }

            Spacer(minLength: 6)

            // Progress bar (full width)
            if entry.periodStartTime != nil && entry.periodEndTime != nil {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        RoundedRectangle(cornerRadius: 3)
                            .fill(Color.white.opacity(0.2))
                            .frame(height: 6)
                        RoundedRectangle(cornerRadius: 3)
                            .fill(widgetAccentColor(for: entry))
                            .frame(width: geo.size.width * entry.progress, height: 6)
                    }
                }
                .frame(height: 6)
            }

            Spacer(minLength: 4)

            // Bottom row: Exception or Next period
            HStack {
                if let reason = entry.exceptionReason {
                    HStack(spacing: 4) {
                        Image(systemName: "checkmark.circle.fill")
                            .font(.system(size: 10))
                            .foregroundColor(.green)
                        Text(reason)
                            .font(.system(size: 12, weight: .medium, design: .rounded))
                            .foregroundColor(.white.opacity(0.7))
                            .lineLimit(1)
                    }
                } else if let nextPeriod = entry.nextPeriodName {
                    HStack(spacing: 4) {
                        Text("Next:")
                            .font(.system(size: 12, weight: .medium, design: .rounded))
                            .foregroundColor(.white.opacity(0.5))
                        Text(nextPeriod)
                            .font(.system(size: 12, weight: .semibold, design: .rounded))
                            .foregroundColor(.white.opacity(0.7))
                    }
                }
                Spacer()
            }
        }
        .padding(14)
        .containerBackground(for: .widget) {
            (entry.isEmergencyMode ? emergencyGradient : purpleGradient)
        }
    }
}

// MARK: - Large Widget

struct LargeWidgetView: View {
    let entry: PawseWidgetEntry

    var body: some View {
        VStack(spacing: 0) {
            // Top: Current period info
            HStack(spacing: 12) {
                if entry.isEmergencyMode {
                    Text("\u{1F6A8}").font(.system(size: 36))
                } else {
                    Image(goldieWidgetImage(for: entry))
                        .resizable()
                        .scaledToFit()
                        .frame(width: 44, height: 44)
                }

                VStack(alignment: .leading, spacing: 3) {
                    Text(entry.periodName)
                        .font(.system(size: 16, weight: .bold, design: .rounded))
                        .foregroundColor(.white)
                        .lineLimit(1)

                    HStack(spacing: 6) {
                        Circle().fill(widgetAccentColor(for: entry)).frame(width: 6, height: 6)
                        Text(entry.statusText)
                            .font(.system(size: 11, weight: .semibold, design: .rounded))
                            .foregroundColor(widgetAccentColor(for: entry))
                    }
                }

                Spacer()

                if let endTime = entry.periodEndTime {
                    Text(endTime, style: .timer)
                        .font(.system(size: 18, weight: .bold, design: .rounded))
                        .monospacedDigit()
                        .foregroundColor(.white)
                }
            }
            .padding(.horizontal, 14)
            .padding(.top, 14)
            .padding(.bottom, 10)

            // Progress bar
            if entry.periodStartTime != nil && entry.periodEndTime != nil {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        RoundedRectangle(cornerRadius: 2)
                            .fill(Color.white.opacity(0.15))
                            .frame(height: 4)
                        RoundedRectangle(cornerRadius: 2)
                            .fill(widgetAccentColor(for: entry))
                            .frame(width: geo.size.width * entry.progress, height: 4)
                    }
                }
                .frame(height: 4)
                .padding(.horizontal, 14)
            }

            Divider()
                .background(Color.white.opacity(0.15))
                .padding(.vertical, 8)
                .padding(.horizontal, 14)

            // Day timeline
            if !entry.allPeriods.isEmpty {
                VStack(spacing: 0) {
                    ForEach(Array(entry.allPeriods.enumerated()), id: \.offset) { _, period in
                        TimelineRow(period: period, schoolTimezone: entry.schoolTimezone)
                    }
                }
                .padding(.horizontal, 14)
                .padding(.bottom, 10)
            } else {
                Spacer()
                Text("No schedule today")
                    .font(.system(size: 13, weight: .medium, design: .rounded))
                    .foregroundColor(.white.opacity(0.5))
                Spacer()
            }
        }
        .containerBackground(for: .widget) {
            (entry.isEmergencyMode ? emergencyGradient : purpleGradient)
        }
    }
}

/// Converts "HH:mm" (24h) to "h:mm a" (12h AM/PM), e.g. "14:20" → "2:20 PM".
private func formatTimeAMPM(_ time24: String) -> String {
    let parts = time24.split(separator: ":")
    guard parts.count == 2,
          let hour = Int(parts[0]),
          let minute = Int(parts[1]) else { return time24 }
    let period = hour >= 12 ? "PM" : "AM"
    let displayHour = hour == 0 ? 12 : (hour > 12 ? hour - 12 : hour)
    return String(format: "%d:%02d %@", displayHour, minute, period)
}

/// Single row in the large widget day timeline.
private struct TimelineRow: View {
    let period: WidgetPeriodSummary
    let schoolTimezone: String?

    private var rowColor: Color {
        if period.isCurrent { return period.isRestricted ? .orange : .green }
        return .white.opacity(0.4)
    }

    private var isPast: Bool {
        guard let tz = schoolTimezone.flatMap({ TimeZone(identifier: $0) }) else { return false }
        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm"
        formatter.timeZone = tz
        let now = formatter.string(from: Date())
        return period.endTime <= now
    }

    var body: some View {
        HStack(spacing: 10) {
            Text(formatTimeAMPM(period.startTime))
                .font(.system(size: 10, weight: .medium, design: .monospaced))
                .foregroundColor(.white.opacity(isPast ? 0.3 : 0.6))
                .frame(width: 52, alignment: .trailing)

            RoundedRectangle(cornerRadius: 2)
                .fill(rowColor)
                .frame(width: 4)

            Text(period.periodName)
                .font(.system(size: 12, weight: period.isCurrent ? .bold : .medium, design: .rounded))
                .foregroundColor(period.isCurrent ? .white : .white.opacity(isPast ? 0.35 : 0.7))
                .lineLimit(1)

            Spacer()
        }
        .padding(.vertical, 4)
        .padding(.horizontal, 6)
        .background(
            period.isCurrent
                ? RoundedRectangle(cornerRadius: 6).fill(Color.white.opacity(0.08))
                : nil
        )
    }
}

// MARK: - Previews

#Preview("Small - Restricted", as: .systemSmall) {
    PawseHomeWidget()
} timeline: {
    PawseWidgetEntry(
        date: .now,
        periodName: "3rd Period",
        isRestricted: true,
        statusText: "Pawsed",
        periodEndTime: .now.addingTimeInterval(1800),
        periodStartTime: .now.addingTimeInterval(-1800),
        nextPeriodName: "Lunch",
        isPlaceholder: false,
        isOffCampus: false,
        isEmergencyMode: false,
        hasException: false,
        allPeriods: [],
        schoolHoursStart: "08:00",
        schoolHoursEnd: "15:00",
        schoolTimezone: "America/New_York",
        exceptionReason: nil
    )
}

#Preview("Medium - Restricted", as: .systemMedium) {
    PawseHomeWidget()
} timeline: {
    PawseWidgetEntry(
        date: .now,
        periodName: "AP Chemistry",
        isRestricted: true,
        statusText: "Pawsed",
        periodEndTime: .now.addingTimeInterval(2400),
        periodStartTime: .now.addingTimeInterval(-600),
        nextPeriodName: "Lunch",
        isPlaceholder: false,
        isOffCampus: false,
        isEmergencyMode: false,
        hasException: false,
        allPeriods: [],
        schoolHoursStart: "08:00",
        schoolHoursEnd: "15:00",
        schoolTimezone: "America/New_York",
        exceptionReason: nil
    )
}

#Preview("Large - Restricted", as: .systemLarge) {
    PawseHomeWidget()
} timeline: {
    PawseWidgetEntry(
        date: .now,
        periodName: "AP Chemistry",
        isRestricted: true,
        statusText: "Pawsed",
        periodEndTime: .now.addingTimeInterval(2400),
        periodStartTime: .now.addingTimeInterval(-600),
        nextPeriodName: "Lunch",
        isPlaceholder: false,
        isOffCampus: false,
        isEmergencyMode: false,
        hasException: false,
        allPeriods: [
            WidgetPeriodSummary(periodName: "Advisory", periodType: "class", startTime: "08:00", endTime: "08:30", isRestricted: true, isCurrent: false),
            WidgetPeriodSummary(periodName: "1st Period", periodType: "class", startTime: "08:35", endTime: "09:25", isRestricted: true, isCurrent: false),
            WidgetPeriodSummary(periodName: "2nd Period", periodType: "class", startTime: "09:30", endTime: "10:20", isRestricted: true, isCurrent: false),
            WidgetPeriodSummary(periodName: "AP Chemistry", periodType: "class", startTime: "10:25", endTime: "11:15", isRestricted: true, isCurrent: true),
            WidgetPeriodSummary(periodName: "Lunch", periodType: "lunch", startTime: "11:15", endTime: "11:55", isRestricted: false, isCurrent: false),
            WidgetPeriodSummary(periodName: "4th Period", periodType: "class", startTime: "12:00", endTime: "12:50", isRestricted: true, isCurrent: false),
            WidgetPeriodSummary(periodName: "5th Period", periodType: "class", startTime: "12:55", endTime: "13:45", isRestricted: true, isCurrent: false),
            WidgetPeriodSummary(periodName: "6th Period", periodType: "class", startTime: "13:50", endTime: "14:40", isRestricted: true, isCurrent: false)
        ],
        schoolHoursStart: "08:00",
        schoolHoursEnd: "15:00",
        schoolTimezone: "America/New_York",
        exceptionReason: nil
    )
}

#Preview("Small - Free Time", as: .systemSmall) {
    PawseHomeWidget()
} timeline: {
    PawseWidgetEntry(
        date: .now,
        periodName: "Lunch",
        isRestricted: false,
        statusText: "Free Time",
        periodEndTime: .now.addingTimeInterval(1200),
        periodStartTime: .now.addingTimeInterval(-600),
        nextPeriodName: "4th Period",
        isPlaceholder: false,
        isOffCampus: false,
        isEmergencyMode: false,
        hasException: false,
        allPeriods: [],
        schoolHoursStart: "08:00",
        schoolHoursEnd: "15:00",
        schoolTimezone: "America/New_York",
        exceptionReason: nil
    )
}
