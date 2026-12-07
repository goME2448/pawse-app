/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ComplianceCheckScreen.kt
 * @description Full-screen compliance check UI shown when required permissions are broken
 * @module student/ui/dashboard
 */
package com.pawseapp.student.ui.dashboard

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.pawseapp.student.ui.components.pawseBackground
import com.pawseapp.student.ui.theme.NunitoFamily
import com.pawseapp.student.util.ComplianceIssue

private val OrangeAccent = Color(0xFFFF9500)

/**
 * Full-screen compliance check screen matching the iOS ComplianceCheckView.
 * Shows a list of broken permissions with individual fix buttons and a retry button.
 */
@Composable
fun ComplianceCheckScreen(
    issues: Set<ComplianceIssue>,
    onRetry: () -> Unit
) {
    val context = LocalContext.current

    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground()
    ) {
        // Dark overlay
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(Color.Black.copy(alpha = 0.2f))
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 24.dp, vertical = 48.dp)
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            Spacer(modifier = Modifier.height(32.dp))

            // Orange shield icon
            Icon(
                imageVector = Icons.Default.Shield,
                contentDescription = "Compliance",
                tint = OrangeAccent,
                modifier = Modifier.size(80.dp)
            )

            Spacer(modifier = Modifier.height(20.dp))

            Text(
                text = "Action Required",
                fontSize = 36.sp,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                fontFamily = NunitoFamily,
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(8.dp))

            Text(
                text = "Please fix the following issues IMMEDIATELY.",
                fontSize = 16.sp,
                color = Color.White.copy(alpha = 0.7f),
                fontFamily = NunitoFamily,
                textAlign = TextAlign.Center
            )

            Spacer(modifier = Modifier.height(28.dp))

            // Issue cards
            issues.forEach { issue ->
                ComplianceIssueCard(
                    issue = issue,
                    onFix = {
                        context.startActivity(issue.fixIntent(context))
                    }
                )
                Spacer(modifier = Modifier.height(12.dp))
            }

            Spacer(modifier = Modifier.height(24.dp))

            // Retry button
            Button(
                onClick = onRetry,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(52.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = Color(0xFF38A169)
                ),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text(
                    text = "I've Fixed It, Retry Checks",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = NunitoFamily,
                    color = Color.White
                )
            }

            Spacer(modifier = Modifier.height(32.dp))
        }
    }
}

/** Returns the appropriate Material icon for each compliance issue. */
private fun iconForIssue(issue: ComplianceIssue): ImageVector = when (issue) {
    ComplianceIssue.ACCESSIBILITY_DISABLED -> Icons.Default.Accessibility
    ComplianceIssue.OVERLAY_REVOKED -> Icons.Default.Layers
    ComplianceIssue.LOCATION_DOWNGRADED -> Icons.Default.LocationOff
    ComplianceIssue.BATTERY_OPTIMIZED -> Icons.Default.BatteryAlert
    ComplianceIssue.NOTIFICATIONS_DENIED -> Icons.Default.NotificationsOff
}

/**
 * A single compliance issue card with icon, title, description, and fix button.
 */
@Composable
private fun ComplianceIssueCard(
    issue: ComplianceIssue,
    onFix: () -> Unit
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .background(
                Color.Black.copy(alpha = 0.25f),
                RoundedCornerShape(12.dp)
            )
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically
    ) {
        // Icon box
        Box(
            modifier = Modifier
                .size(40.dp)
                .background(
                    OrangeAccent.copy(alpha = 0.2f),
                    RoundedCornerShape(10.dp)
                ),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = iconForIssue(issue),
                contentDescription = issue.title,
                tint = OrangeAccent,
                modifier = Modifier.size(22.dp)
            )
        }

        Spacer(modifier = Modifier.width(14.dp))

        // Text content
        Column(modifier = Modifier.weight(1f)) {
            Text(
                text = issue.title,
                fontSize = 17.sp,
                fontWeight = FontWeight.SemiBold,
                color = Color.White,
                fontFamily = NunitoFamily
            )
            Text(
                text = issue.description,
                fontSize = 13.sp,
                color = Color.White.copy(alpha = 0.7f),
                fontFamily = NunitoFamily,
                lineHeight = 18.sp
            )
        }

        Spacer(modifier = Modifier.width(10.dp))

        // Fix button
        Button(
            onClick = onFix,
            colors = ButtonDefaults.buttonColors(
                containerColor = OrangeAccent
            ),
            shape = RoundedCornerShape(8.dp),
            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
        ) {
            Text(
                text = issue.buttonText,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold,
                fontFamily = NunitoFamily,
                color = Color.White
            )
        }
    }
}
