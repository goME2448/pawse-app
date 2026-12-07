/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseWidget.kt
 * @description Glance home screen widget with Goldie mascot, status accent bar, countdown, and emergency mode
 * @module student/widget
 */
package com.pawseapp.student.widget

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.GlanceTheme
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.actionStartActivity
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.provideContent
import androidx.glance.background
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxHeight
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextStyle
import androidx.glance.unit.ColorProvider
import com.pawseapp.student.MainActivity
import com.pawseapp.student.R
import com.pawseapp.student.util.Constants

// ── Color palette ────────────────────────────────────────────────────
private val BgDarkPurple = android.graphics.Color.parseColor("#1A1A40")
private val BgEmergency = android.graphics.Color.parseColor("#4A0000")
private val AccentRestricted = android.graphics.Color.parseColor("#FF3B30")
private val AccentAllowed = android.graphics.Color.parseColor("#34C759")
private val AccentException = android.graphics.Color.parseColor("#FF9500")
private val AccentOffCampus = android.graphics.Color.parseColor("#007AFF")
private val AccentDefault = android.graphics.Color.parseColor("#6B5CE7")
private val White = android.graphics.Color.parseColor("#FFFFFF")
private val WhiteDim = android.graphics.Color.parseColor("#B3FFFFFF")
private val WhiteFaint = android.graphics.Color.parseColor("#80FFFFFF")

class PawseWidget : GlanceAppWidget() {

    companion object {
        /** Triggers an update for all widget instances. Called by PolicySyncManager after each sync. */
        suspend fun updateAll(context: Context) {
            val manager = GlanceAppWidgetManager(context)
            val widget = PawseWidget()
            manager.getGlanceIds(PawseWidget::class.java).forEach { glanceId ->
                widget.update(context, glanceId)
            }
        }
    }

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val prefs = context.getSharedPreferences(Constants.WIDGET_PREFS_NAME, Context.MODE_PRIVATE)
        val statusText = prefs.getString(Constants.WIDGET_KEY_STATUS, "No Active Shields") ?: "No Active Shields"
        val contextText = prefs.getString(Constants.WIDGET_KEY_CONTEXT, "") ?: ""
        val endTime = prefs.getString(Constants.WIDGET_KEY_END_TIME, "") ?: ""
        val remainingSeconds = prefs.getLong(Constants.WIDGET_KEY_REMAINING_SECONDS, 0L)
        val isRestricted = prefs.getBoolean(Constants.WIDGET_KEY_IS_RESTRICTED, false)

        provideContent {
            GlanceTheme {
                WidgetContent(
                    statusText = statusText,
                    contextText = contextText,
                    endTime = endTime,
                    remainingSeconds = remainingSeconds,
                    isRestricted = isRestricted
                )
            }
        }
    }
}

@Composable
private fun WidgetContent(
    statusText: String,
    contextText: String,
    endTime: String,
    remainingSeconds: Long,
    isRestricted: Boolean
) {
    val isEmergency = contextText.contains("Emergency", ignoreCase = true)
    val isOffCampus = contextText.contains("Off Campus", ignoreCase = true)
    val isException = statusText.contains("Exception", ignoreCase = true)
    val isNoSchool = contextText.contains("No School", ignoreCase = true)
    val isOutsideHours = contextText.contains("Outside School", ignoreCase = true)

    val openApp = actionStartActivity<MainActivity>()

    if (isEmergency) {
        EmergencyWidget(onClick = openApp)
        return
    }

    // Accent bar color based on status
    val accentColor = when {
        isRestricted -> AccentRestricted
        isException -> AccentException
        isOffCampus -> AccentOffCampus
        isNoSchool || isOutsideHours -> AccentDefault
        else -> AccentAllowed
    }

    // Goldie expression based on status
    val goldieRes = when {
        isRestricted -> R.drawable.goldie_serious
        isException -> R.drawable.goldie_wink
        isOffCampus -> R.drawable.goldie_happy
        isNoSchool -> R.drawable.goldie_sleepy
        isOutsideHours -> R.drawable.goldie_happy
        else -> R.drawable.goldie_happy
    }

    // Countdown text
    val countdownText = when {
        remainingSeconds <= 0 && endTime.isNotEmpty() -> "Ended"
        remainingSeconds >= 3600 -> "${remainingSeconds / 3600}h ${(remainingSeconds % 3600) / 60}m left"
        remainingSeconds > 0 -> "${remainingSeconds / 60}m left"
        else -> null
    }

    Row(
        modifier = GlanceModifier
            .fillMaxSize()
            .cornerRadius(16.dp)
            .background(ColorProvider(BgDarkPurple))
            .clickable(openApp)
    ) {
        // Status accent bar — left edge colored strip
        Box(
            modifier = GlanceModifier
                .width(5.dp)
                .fillMaxHeight()
                .cornerRadius(16.dp)
                .background(ColorProvider(accentColor))
        ) {}

        // Content: Goldie + text
        Row(
            modifier = GlanceModifier
                .fillMaxSize()
                .padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            // Goldie mascot
            Image(
                provider = ImageProvider(goldieRes),
                contentDescription = "Goldie",
                modifier = GlanceModifier.size(52.dp)
            )

            Spacer(modifier = GlanceModifier.width(10.dp))

            // Status info
            Column(
                modifier = GlanceModifier.defaultWeight(),
                verticalAlignment = Alignment.CenterVertically
            ) {
                // Primary status
                Text(
                    text = statusText,
                    style = TextStyle(
                        color = ColorProvider(White),
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold
                    ),
                    maxLines = 1
                )

                // Period context
                if (contextText.isNotEmpty()) {
                    Spacer(modifier = GlanceModifier.height(2.dp))
                    Text(
                        text = contextText,
                        style = TextStyle(
                            color = ColorProvider(WhiteDim),
                            fontSize = 12.sp
                        ),
                        maxLines = 1
                    )
                }

                // End time + countdown on a single line
                if (endTime.isNotEmpty() || countdownText != null) {
                    Spacer(modifier = GlanceModifier.height(2.dp))
                    val timeText = buildString {
                        if (endTime.isNotEmpty()) append("Until $endTime")
                        if (countdownText != null) {
                            if (isNotEmpty()) append(" \u00b7 ")
                            append(countdownText)
                        }
                    }
                    Text(
                        text = timeText,
                        style = TextStyle(
                            color = ColorProvider(
                                if (countdownText == "Ended") AccentRestricted else WhiteFaint
                            ),
                            fontSize = 11.sp
                        ),
                        maxLines = 1
                    )
                }
            }
        }
    }
}

/** Emergency override widget — red gradient, centered alarm emoji. */
@Composable
private fun EmergencyWidget(onClick: androidx.glance.action.Action) {
    Column(
        modifier = GlanceModifier
            .fillMaxSize()
            .cornerRadius(16.dp)
            .background(ColorProvider(BgEmergency))
            .clickable(onClick)
            .padding(16.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text(
            text = "\uD83D\uDEA8",
            style = TextStyle(fontSize = 32.sp)
        )
        Spacer(modifier = GlanceModifier.height(4.dp))
        Text(
            text = "Emergency Mode",
            style = TextStyle(
                color = ColorProvider(White),
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold
            )
        )
        Spacer(modifier = GlanceModifier.height(2.dp))
        Text(
            text = "All Shields Lifted",
            style = TextStyle(
                color = ColorProvider(WhiteDim),
                fontSize = 12.sp
            )
        )
    }
}
