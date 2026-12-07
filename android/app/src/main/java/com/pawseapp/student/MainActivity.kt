/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file MainActivity.kt
 * @description Main activity entry point that hosts the Compose navigation graph
 * @module student
 */
package com.pawseapp.student

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.navigation.compose.rememberNavController
import com.pawseapp.student.data.repository.AuthRepository
import com.pawseapp.student.ui.navigation.PawseNavHost
import com.pawseapp.student.ui.theme.PawseStudentTheme
import dagger.hilt.android.AndroidEntryPoint
import javax.inject.Inject

/**
 * Single-activity entry point for the Pawse student app.
 *
 * Uses Hilt for dependency injection and Jetpack Compose for the UI layer.
 * Hosts the [PawseNavHost] navigation graph inside the [PawseStudentTheme].
 */
@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    /** Injected auth repository used to determine initial navigation destination. */
    @Inject
    lateinit var authRepository: AuthRepository

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            PawseStudentTheme {
                val navController = rememberNavController()
                PawseNavHost(
                    navController = navController,
                    authRepository = authRepository
                )
            }
        }
    }
}
