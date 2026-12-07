/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Color.kt
 * @description Pawse brand color palette and gradient definitions for the Compose theme
 * @module student/ui/theme
 */
package com.pawseapp.student.ui.theme

import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color

/** Primary brand purple used for buttons, headers, and accents. */
val PawsePurple = Color(0xFF6C3FC5)

/** Darker variant of brand purple for containers and emphasis. */
val PawsePurpleDark = Color(0xFF4A2B8A)

/** Lighter variant of brand purple for highlights and dark-theme primary. */
val PawsePurpleLight = Color(0xFF9B6FE8)

/** Brand gold used as the secondary accent color. */
val PawseGold = Color(0xFFFFB800)

/** Red indicating a restricted/blocked status. */
val StatusRestricted = Color(0xFFE53E3E)

/** Green indicating an allowed/compliant status. */
val StatusAllowed = Color(0xFF38A169)

/** Blue indicating an active exception override (matches iOS). */
val StatusException = Color(0xFF007AFF)

/** Light-theme surface/background color. */
val SurfaceLight = Color(0xFFF7F7FA)

/** Dark-theme surface/background color. */
val SurfaceDark = Color(0xFF1A1A2E)

/** On-surface content color for light theme. */
val OnSurfaceLight = Color(0xFF1A1A2E)

/** On-surface content color for dark theme. */
val OnSurfaceDark = Color(0xFFF7F7FA)

// --- iOS Brand Gradient Colors ---

/** iOS gradient top color. */
val GradientTop = Color(0xFF1A1A40)

/** iOS gradient middle color. */
val GradientMid = Color(0xFF2A1A3F)

/** iOS gradient bottom color. */
val GradientBottom = Color(0xFF301A35)

/** Reusable diagonal gradient brush matching the iOS websiteGradientBackground. */
val PawseGradient = Brush.verticalGradient(
    colors = listOf(GradientTop, GradientMid, GradientBottom)
)

/** Emergency red gradient for emergency override state. */
val EmergencyGradient = Brush.verticalGradient(
    colors = listOf(Color(0xFF4A0000), Color(0xFF2A0000), Color(0xFF1A0000))
)
