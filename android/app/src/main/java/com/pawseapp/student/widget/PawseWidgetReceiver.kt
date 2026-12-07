/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseWidgetReceiver.kt
 * @description BroadcastReceiver for the Glance home screen widget
 * @module student/widget
 */
package com.pawseapp.student.widget

import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver

/**
 * Receiver that connects the Android widget framework to the Glance [PawseWidget].
 * Registered in AndroidManifest with APPWIDGET_UPDATE action.
 */
class PawseWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = PawseWidget()
}
