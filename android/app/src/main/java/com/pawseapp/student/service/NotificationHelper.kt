/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file NotificationHelper.kt
 * @description Utility object for creating notification channels and building foreground notifications
 * @module student/service
 */
package com.pawseapp.student.service

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import com.pawseapp.student.MainActivity
import com.pawseapp.student.R
import com.pawseapp.student.util.Constants

/**
 * Singleton helper for managing Android notifications in the Pawse student app.
 * Handles notification channel creation and building persistent foreground service notifications.
 */
object NotificationHelper {

    /**
     * Creates the notification channel required for the foreground service.
     * Uses low importance to minimize user distraction while maintaining persistent presence.
     *
     * @param context Application or service context for accessing the [NotificationManager].
     */
    fun createChannel(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)

        val foregroundChannel = NotificationChannel(
            Constants.NOTIFICATION_CHANNEL_ID,
            Constants.NOTIFICATION_CHANNEL_NAME,
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Shows current period status"
            setShowBadge(false)
        }
        manager.createNotificationChannel(foregroundChannel)

        val complianceChannel = NotificationChannel(
            Constants.COMPLIANCE_CHANNEL_ID,
            "Compliance Alerts",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Urgent alerts when required permissions are disabled"
            setShowBadge(true)
        }
        manager.createNotificationChannel(complianceChannel)

        val alertsChannel = NotificationChannel(
            Constants.ALERTS_CHANNEL_ID,
            "Location Alerts",
            NotificationManager.IMPORTANCE_DEFAULT
        ).apply {
            description = "Notifications for campus enter/exit transitions"
            setShowBadge(false)
        }
        manager.createNotificationChannel(alertsChannel)
    }

    /**
     * Builds an ongoing, silent foreground notification for the Pawse service.
     * Tapping the notification opens [MainActivity].
     *
     * @param context Application or service context.
     * @param title The notification title (e.g., current period name).
     * @param text The notification body text (e.g., restriction status).
     * @return A built [android.app.Notification] ready for use with [Service.startForeground].
     */
    fun buildForegroundNotification(
        context: Context,
        title: String,
        text: String
    ): android.app.Notification {
        val tapIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            context, 0, tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(context, Constants.NOTIFICATION_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(text)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setSilent(true)
            .build()
    }

    /**
     * Builds a high-priority compliance notification for escalation alerts.
     * Auto-cancels on tap and uses BigTextStyle for longer descriptions.
     */
    fun buildComplianceNotification(
        context: Context,
        title: String,
        body: String,
        notificationId: Int
    ): android.app.Notification {
        val tapIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            context, notificationId, tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(context, Constants.COMPLIANCE_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setContentIntent(pendingIntent)
            .setAutoCancel(true)
            .build()
    }

    /**
     * Builds a default-priority alert notification for geofence transitions.
     * Auto-cancels on tap.
     */
    fun buildAlertNotification(
        context: Context,
        title: String,
        body: String
    ): android.app.Notification {
        val tapIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            context, 0, tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(context, Constants.ALERTS_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setContentIntent(pendingIntent)
            .setAutoCancel(true)
            .build()
    }
}
