/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file BlockerActivity.kt
 * @description Full-screen overlay activity shown when a student opens a blocked app
 * @module student/ui/blocker
 */
package com.pawseapp.student.ui.blocker

import android.content.Intent
import androidx.activity.OnBackPressedCallback
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pawseapp.student.ui.components.MascotImage
import com.pawseapp.student.ui.components.MascotRes
import com.pawseapp.student.ui.components.pawseBackground
import com.pawseapp.student.ui.theme.PawseStudentTheme
import com.pawseapp.student.ui.theme.NunitoFamily

/**
 * Full-screen activity that overlays the screen when a blocked app is detected.
 *
 * This activity is launched by [AppBlockerAccessibilityService] when a student
 * opens a restricted app. It covers the entire screen with the app's dark theme
 * and a clear message that the app is blocked.
 *
 * - Back button: goes to home screen (never returns to the blocked app)
 * - Launched as singleInstance in its own task to avoid back-stack pollution
 */
class BlockerActivity : ComponentActivity() {

    companion object {
        const val EXTRA_BLOCKED_PACKAGE = "blocked_package"
    }

    private var blockedPackage: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        registerBackHandler()

        blockedPackage = intent?.getStringExtra(EXTRA_BLOCKED_PACKAGE)
        val appName = getAppName(blockedPackage)

        setContent {
            PawseStudentTheme {
                BlockerScreen(appName = appName)
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // Update blocked package if re-launched for a different app
        blockedPackage = intent.getStringExtra(EXTRA_BLOCKED_PACKAGE)
    }

    /**
     * Registers the back press handler in onCreate-like timing.
     * Goes to home screen instead of returning to the blocked app.
     */
    private fun registerBackHandler() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                goHome()
            }
        })
    }

    /**
     * Launches the home screen intent, effectively sending the user to the launcher.
     */
    private fun goHome() {
        val homeIntent = Intent(Intent.ACTION_MAIN).apply {
            addCategory(Intent.CATEGORY_HOME)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK
        }
        startActivity(homeIntent)
        finish()
    }

    /**
     * Resolves a human-readable app name from a package name.
     *
     * @param packageName The package name to resolve
     * @return The app label, or a formatted fallback if the package can't be resolved
     */
    private fun getAppName(packageName: String?): String {
        if (packageName == null) return "This app"
        return try {
            val pm = packageManager
            val appInfo = pm.getApplicationInfo(packageName, PackageManager.GET_META_DATA)
            pm.getApplicationLabel(appInfo).toString()
        } catch (e: PackageManager.NameNotFoundException) {
            // Fallback: extract last segment of package name and capitalize
            packageName.substringAfterLast('.').replaceFirstChar { it.uppercase() }
        }
    }
}

/**
 * Compose UI for the blocker overlay screen.
 *
 * @param appName Human-readable name of the blocked app
 */
@Composable
private fun BlockerScreen(appName: String) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground(),
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
            modifier = Modifier.padding(horizontal = 40.dp)
        ) {
            // Mascot image (Goldie with hat)
            MascotImage(drawableRes = MascotRes.restricted, size = 140.dp)

            Spacer(modifier = Modifier.height(32.dp))

            Text(
                text = "\uD83D\uDD12 PAWSED",
                fontSize = 28.sp,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                fontFamily = NunitoFamily
            )

            Spacer(modifier = Modifier.height(24.dp))

            Text(
                text = "Don't worry, you'll get access to $appName shortly. Hang in there and learn something new!",
                fontSize = 16.sp,
                fontWeight = FontWeight.Normal,
                color = Color.White.copy(alpha = 0.7f),
                fontFamily = NunitoFamily,
                textAlign = TextAlign.Center,
                lineHeight = 24.sp
            )

            Spacer(modifier = Modifier.height(48.dp))

            Text(
                text = "Press back to return home",
                fontSize = 14.sp,
                fontWeight = FontWeight.Medium,
                color = Color.White.copy(alpha = 0.4f),
                fontFamily = NunitoFamily
            )
        }
    }
}
