/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SettingsScreen.kt
 * @description Settings screen matching iOS design: gradient, TeacherOwl, dark cards, info rows
 * @module student/ui/settings
 */
package com.pawseapp.student.ui.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import com.pawseapp.student.BuildConfig
import com.pawseapp.student.R
import com.pawseapp.student.ui.components.MascotImage
import com.pawseapp.student.ui.components.pawseBackground
import com.pawseapp.student.ui.theme.NunitoFamily
import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.clickable
import androidx.compose.material.icons.filled.Description
import androidx.compose.material.icons.filled.ChevronRight
import androidx.compose.ui.platform.LocalContext

/**
 * Settings screen matching iOS design: purple gradient background, TeacherOwl mascot header,
 * dark semi-transparent account card with info rows.
 */
@Composable
fun SettingsScreen(
    viewModel: SettingsViewModel = hiltViewModel()
) {
    val profile by viewModel.profile.collectAsState()
    val geoBoundary by viewModel.geoBoundary.collectAsState()
    val isWithinSchoolHours by viewModel.isWithinSchoolHours.collectAsState()

    Box(
        modifier = Modifier
            .fillMaxSize()
            .pawseBackground()
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 24.dp)
                .padding(
                    top = WindowInsets.statusBars.asPaddingValues().calculateTopPadding() + 8.dp,
                    bottom = 110.dp
                )
                .verticalScroll(rememberScrollState()),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            // Goldie mascot header
            MascotImage(
                drawableRes = R.drawable.goldie_wink,
                size = 100.dp,
                contentDescription = "Settings Goldie mascot"
            )

            Spacer(modifier = Modifier.height(16.dp))

            // "Settings" heading
            Text(
                text = "Settings",
                fontSize = 28.sp,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                fontFamily = NunitoFamily
            )

            Spacer(modifier = Modifier.height(32.dp))

            // "YOUR ACCOUNT" section label
            Text(
                text = "YOUR ACCOUNT",
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = Color.White.copy(alpha = 0.6f),
                letterSpacing = 1.sp,
                fontFamily = NunitoFamily,
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 8.dp)
            )

            // Account card - dark semi-transparent
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(Color.Black.copy(alpha = 0.25f))
                    .padding(20.dp)
            ) {
                if (profile != null) {
                    Column {
                        // Name row
                        SettingsInfoRow(
                            label = "Name",
                            value = "${profile!!.firstName} ${profile!!.lastName}"
                        )

                        HorizontalDivider(
                            color = Color.White.copy(alpha = 0.2f),
                            modifier = Modifier.padding(vertical = 12.dp)
                        )

                        // Grade row
                        SettingsInfoRow(
                            label = "Grade",
                            value = if (profile!!.gradeLevel != null) "Grade ${profile!!.gradeLevel}" else "—"
                        )

                        HorizontalDivider(
                            color = Color.White.copy(alpha = 0.2f),
                            modifier = Modifier.padding(vertical = 12.dp)
                        )

                        // School row
                        SettingsInfoRow(
                            label = "School",
                            value = profile!!.schoolName ?: "—"
                        )
                    }
                } else {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(vertical = 24.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        CircularProgressIndicator(
                            color = Color.White.copy(alpha = 0.5f),
                            modifier = Modifier.size(24.dp),
                            strokeWidth = 2.dp
                        )
                    }
                }
            }

            // Campus Boundary map section (only visible if geofence data is cached)
            geoBoundary?.let { boundary ->
                Spacer(modifier = Modifier.height(24.dp))
                GeofenceMapSection(
                    boundary = boundary,
                    isWithinSchoolHours = isWithinSchoolHours
                )
            }

            // Legal
            Spacer(modifier = Modifier.height(24.dp))

            Text(
                text = "LEGAL",
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = Color.White.copy(alpha = 0.5f),
                letterSpacing = 1.sp,
                fontFamily = NunitoFamily,
                modifier = Modifier.padding(bottom = 8.dp)
            )

            val context = LocalContext.current
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(Color.Black.copy(alpha = 0.25f))
                    .clickable {
                        context.startActivity(
                            Intent(Intent.ACTION_VIEW, Uri.parse("https://www.pawseapp.com/online-notice"))
                        )
                    }
                    .padding(16.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                Icon(
                    Icons.Default.Description,
                    contentDescription = null,
                    tint = Color(0xFFAB47BC).copy(alpha = 0.8f),
                    modifier = Modifier.size(22.dp)
                )
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = "Online Notice",
                        fontSize = 15.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color.White,
                        fontFamily = NunitoFamily
                    )
                    Text(
                        text = "Privacy practices for children",
                        fontSize = 12.sp,
                        color = Color.White.copy(alpha = 0.5f),
                        fontFamily = NunitoFamily
                    )
                }
                Icon(
                    Icons.Default.ChevronRight,
                    contentDescription = null,
                    tint = Color.White.copy(alpha = 0.4f),
                    modifier = Modifier.size(18.dp)
                )
            }

            // Deterrent reminder
            Spacer(modifier = Modifier.height(16.dp))

            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color.Black.copy(alpha = 0.15f))
                    .padding(16.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.Top
            ) {
                Icon(
                    Icons.Default.Warning,
                    contentDescription = null,
                    tint = Color(0xFFFF9800).copy(alpha = 0.8f),
                    modifier = Modifier.size(16.dp)
                )
                Text(
                    text = "Removing Pawse from your device is monitored and automatically reported to your school.",
                    fontSize = 13.sp,
                    color = Color.White.copy(alpha = 0.5f),
                    fontFamily = NunitoFamily
                )
            }

            Spacer(modifier = Modifier.height(24.dp))

            // App version — sits right under the last section
            Text(
                text = "Pawse v${BuildConfig.VERSION_NAME}",
                fontSize = 13.sp,
                color = Color.White.copy(alpha = 0.4f),
                fontFamily = NunitoFamily
            )
        }
    }
}

/** A single label-value info row for the settings card. */
@Composable
private fun SettingsInfoRow(
    label: String,
    value: String
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically
    ) {
        Text(
            text = label,
            fontSize = 14.sp,
            color = Color.White.copy(alpha = 0.6f),
            fontFamily = NunitoFamily
        )
        Text(
            text = value,
            fontSize = 14.sp,
            fontWeight = FontWeight.SemiBold,
            color = Color.White,
            fontFamily = NunitoFamily
        )
    }
}
