/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseLiveActivityBundle.swift
 * @description Widget bundle entry point for Live Activities.
 * @module PawseLiveActivity
 */

import WidgetKit
import SwiftUI

// MARK: - Widget Bundle

/// Entry point for the Pawse Live Activity widget bundle.
///
/// This bundle contains the Live Activity widget that displays on:
/// - Lock Screen during school hours
/// - Dynamic Island (iPhone 14 Pro and later)
///
/// ## Activation
/// The Live Activity is started by `LiveActivityManager` in the main app
/// when a school period begins. It updates automatically via the widget's
/// timer-based countdown and through explicit content state updates.
@main
struct PawseLiveActivityBundle: WidgetBundle {
    var body: some Widget {
        // Live Activity for Dynamic Island and Lock Screen
        PawseLiveActivityLiveActivity()
    }
}
