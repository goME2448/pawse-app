/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseLockScreenWidget.swift
 * @description Lock screen widgets (circular, rectangular, inline) showing
 *              period status and countdown on the iOS lock screen.
 * @module PawseWidget
 */

import WidgetKit
import SwiftUI

// MARK: - Lock Screen Widget Definition

/// Lock screen widget supporting circular, rectangular, and inline accessory families.
///
/// Shares the same `PawseWidgetProvider` and `PawseWidgetEntry` as home screen widgets.
/// Displays period name, countdown, and restriction status in compact lock screen formats.
struct PawseLockScreenWidget: Widget {
    let kind = "PawseLockScreenWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: PawseWidgetProvider()) { entry in
            LockScreenWidgetEntryView(entry: entry)
        }
        .configurationDisplayName("Pawse Lock Screen")
        .description("See your current period status on the lock screen.")
        .supportedFamilies([.accessoryRectangular, .accessoryInline])
    }
}

// MARK: - Lock Screen Entry View

/// Routes to the appropriate lock screen widget layout based on widget family.
struct LockScreenWidgetEntryView: View {
    var entry: PawseWidgetEntry
    @Environment(\.widgetFamily) var family

    var body: some View {
        switch family {
        case .accessoryInline:
            InlineWidgetView(entry: entry)
        case .accessoryRectangular:
            RectangularWidgetView(entry: entry)
        case .accessoryCircular:
            CircularWidgetView(entry: entry)
        default:
            InlineWidgetView(entry: entry)
        }
    }
}

// MARK: - Inline Widget

/// Single line of text for placement above or below the lock screen clock.
///
/// Formats: "Period Name · 22m left" (active) or "Pawse · Free Time" (inactive).
struct InlineWidgetView: View {
    let entry: PawseWidgetEntry

    var body: some View {
        if let endTime = entry.periodEndTime {
            ViewThatFits {
                Label {
                    Text("\(entry.periodName) · ") + Text(endTime, style: .timer)
                } icon: {
                    Image(systemName: entry.isRestricted ? "lock.fill" : "lock.open.fill")
                }
                Label {
                    Text(endTime, style: .timer)
                } icon: {
                    Image(systemName: entry.isRestricted ? "lock.fill" : "lock.open.fill")
                }
            }
        } else {
            Label("Pawse · \(entry.statusText)", systemImage: "lock.open.fill")
        }
    }
}

// MARK: - Rectangular Widget

/// Small card showing period name, status + countdown, and progress bar.
struct RectangularWidgetView: View {
    let entry: PawseWidgetEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(entry.periodName)
                .font(.system(size: 14, weight: .bold, design: .rounded))
                .lineLimit(1)
                .widgetAccentable()

            if let endTime = entry.periodEndTime {
                HStack(spacing: 4) {
                    Text(entry.statusText)
                        .font(.system(size: 11, weight: .medium, design: .rounded))
                        .foregroundStyle(.secondary)
                    Text("·")
                        .foregroundStyle(.secondary)
                    Text(endTime, style: .timer)
                        .font(.system(size: 11, weight: .medium, design: .rounded))
                        .monospacedDigit()
                }
            } else {
                Text(entry.statusText)
                    .font(.system(size: 11, weight: .medium, design: .rounded))
                    .foregroundStyle(.secondary)
            }

            if entry.periodStartTime != nil && entry.periodEndTime != nil {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        RoundedRectangle(cornerRadius: 1.5)
                            .fill(.quaternary)
                            .frame(height: 3)
                        RoundedRectangle(cornerRadius: 1.5)
                            .fill(.primary)
                            .frame(width: geo.size.width * entry.progress, height: 3)
                    }
                }
                .frame(height: 3)
            }
        }
        .containerBackground(.fill.tertiary, for: .widget)
    }
}

// MARK: - Circular Widget

/// Circular progress ring showing period completion with lock icon center.
struct CircularWidgetView: View {
    let entry: PawseWidgetEntry

    private var ringColor: Color {
        if entry.isEmergencyMode { return .red }
        if entry.isOffCampus { return .blue }
        if entry.hasException { return .cyan }
        return entry.isRestricted ? .orange : .green
    }

    var body: some View {
        if entry.periodStartTime != nil && entry.periodEndTime != nil {
            Gauge(value: entry.progress) {
                Image(systemName: entry.isRestricted ? "lock.fill" : "lock.open.fill")
                    .font(.system(size: 14))
            }
            .gaugeStyle(.accessoryCircularCapacity)
            .tint(ringColor)
        } else {
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: "lock.open.fill")
                    .font(.system(size: 16))
            }
        }
    }
}
