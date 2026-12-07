/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file OpenPawseIntent.swift
 * @description AppIntent that opens the Pawse app when the Control Center widget is tapped.
 * @module PawseWidget
 */

import AppIntents

/// Intent that opens the Pawse app when executed.
///
/// Used by `PawseControlCenterWidget` to provide tap-to-open behavior.
/// The `openAppWhenRun` property ensures iOS opens the main app after execution.
@available(iOS 16.0, *)
struct OpenPawseIntent: AppIntent {
    static var title: LocalizedStringResource = "Open Pawse"
    static var description = IntentDescription("Opens the Pawse app to view your schedule.")

    /// Opens the Pawse app when this intent runs.
    static var openAppWhenRun: Bool = true

    func perform() async throws -> some IntentResult {
        return .result()
    }
}
