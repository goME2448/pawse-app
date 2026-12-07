/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Theme.kt
 * @description Compose MaterialTheme configuration - always dark purple theme
 * @module student/ui/theme
 */
package com.pawseapp.student.ui.theme

import android.app.Activity
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat

/** Always-dark color scheme using the Pawse brand palette. */
private val PawseColorScheme = darkColorScheme(
    primary = PawsePurpleLight,
    onPrimary = Color.White,
    primaryContainer = PawsePurpleDark,
    secondary = PawseGold,
    background = GradientTop,
    surface = GradientTop,
    onBackground = Color.White,
    onSurface = Color.White,
    surfaceVariant = Color.White.copy(alpha = 0.1f),
    onSurfaceVariant = Color.White.copy(alpha = 0.7f)
)

/**
 * Root Compose theme for the Pawse Student app.
 *
 * Always uses the dark purple theme to match the iOS app's design.
 * Tints the system status bar to the gradient top color.
 *
 * @param content The composable content tree to theme
 */
@Composable
fun PawseStudentTheme(
    content: @Composable () -> Unit
) {
    val view = LocalView.current
    if (!view.isInEditMode) {
        SideEffect {
            val window = (view.context as Activity).window
            window.statusBarColor = android.graphics.Color.TRANSPARENT
            window.navigationBarColor = android.graphics.Color.TRANSPARENT
            WindowCompat.setDecorFitsSystemWindows(window, false)
            WindowCompat.getInsetsController(window, view).isAppearanceLightStatusBars = false
            WindowCompat.getInsetsController(window, view).isAppearanceLightNavigationBars = false
        }
    }

    MaterialTheme(
        colorScheme = PawseColorScheme,
        typography = PawseTypography,
        content = content
    )
}
