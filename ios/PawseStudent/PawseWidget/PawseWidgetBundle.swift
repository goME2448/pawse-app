/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseWidgetBundle.swift
 * @description Entry point for the Pawse Widget extension. Registers home screen
 *              and Control Center widgets.
 * @module PawseWidget
 *
 * @note Live Activities are in the separate PawseLiveActivity extension.
 *       This extension handles home screen widgets and Control Center only.
 */

import WidgetKit
import SwiftUI

/// Main entry point for Pawse home screen and Control Center widgets.
///
/// Registers:
/// - `PawseHomeWidget`: Small, medium, and large home screen widgets showing period status
/// - `PawseLockScreenWidget`: Circular, rectangular, and inline lock screen widgets (iOS 16+)
/// - `PawseControlCenterWidget`: iOS 18+ Control Center status display (when available)
@main
struct PawseWidgetBundle: WidgetBundle {
    var body: some Widget {
        PawseHomeWidget()
        PawseLockScreenWidget()

        if #available(iOSApplicationExtension 18.0, *) {
            PawseControlCenterWidget()
        }
    }
}
