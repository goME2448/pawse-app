/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseNavHost.kt
 * @description Root navigation host that routes between onboarding and main app flows
 * @module student/ui/navigation
 */
package com.pawseapp.student.ui.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import com.pawseapp.student.data.repository.AuthRepository
import com.pawseapp.student.ui.onboarding.SetupScreen

/**
 * Root-level navigation host for the Pawse Student app.
 *
 * Determines the start destination based on authentication state: if the user
 * is logged in and setup is complete, navigates to the main app; otherwise,
 * shows the onboarding flow.
 *
 * On launch, validates the session with the backend to detect enrollment resets.
 * Also observes [AuthRepository.sessionInvalidated] to navigate back to onboarding
 * if a token refresh fails or enrollment is revoked mid-session.
 *
 * @param navController The [NavHostController] managing back-stack navigation
 * @param authRepository Repository used to check login and setup-complete status
 */
@Composable
fun PawseNavHost(
    navController: NavHostController,
    authRepository: AuthRepository
) {
    val startDestination = if (authRepository.isLoggedIn() && authRepository.isSetupComplete()) {
        NavRoutes.Main.route
    } else {
        NavRoutes.Onboarding.route
    }

    // Validate session on launch if already logged in
    LaunchedEffect(Unit) {
        if (authRepository.isLoggedIn() && authRepository.isSetupComplete()) {
            authRepository.validateSession()
        }
    }

    // Observe session invalidation events (enrollment reset, token refresh failure)
    LaunchedEffect(Unit) {
        authRepository.sessionInvalidated.collect {
            navController.navigate(NavRoutes.Onboarding.route) {
                popUpTo(0) { inclusive = true }
            }
        }
    }

    NavHost(
        navController = navController,
        startDestination = startDestination
    ) {
        composable(NavRoutes.Onboarding.route) {
            SetupScreen(
                onSetupComplete = {
                    navController.navigate(NavRoutes.Main.route) {
                        popUpTo(NavRoutes.Onboarding.route) { inclusive = true }
                    }
                }
            )
        }

        composable(NavRoutes.Main.route) {
            MainNavigation()
        }
    }
}
