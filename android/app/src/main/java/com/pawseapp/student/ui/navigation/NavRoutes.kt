/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file NavRoutes.kt
 * @description Navigation route and tab definitions for the student app
 * @module student/ui/navigation
 */
package com.pawseapp.student.ui.navigation

/**
 * Top-level navigation routes for the app.
 *
 * @property route The string route used by the Navigation component
 */
sealed class NavRoutes(val route: String) {
    /** Onboarding/setup flow shown to new users. */
    data object Onboarding : NavRoutes("onboarding")

    /** Main app shell containing the bottom tab navigation. */
    data object Main : NavRoutes("main")
}

/**
 * Bottom navigation tab definitions within the main app shell.
 *
 * @property route The string route used by the Navigation component
 * @property label The user-visible tab label
 */
sealed class MainTab(val route: String, val label: String) {
    /** Student dashboard showing current restriction status. */
    data object Dashboard : MainTab("main/dashboard", "Home")

    /** Daily class schedule view. */
    data object Schedule : MainTab("main/schedule", "Schedule")

    /** App settings and account information. */
    data object Settings : MainTab("main/settings", "Settings")
}
