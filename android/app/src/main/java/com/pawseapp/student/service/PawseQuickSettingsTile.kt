/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseQuickSettingsTile.kt
 * @description Quick Settings tile showing current period status in the notification shade.
 *              Reads from the same SharedPreferences that PolicySyncManager writes to for
 *              the home screen widget.
 * @module student/service
 */
package com.pawseapp.student.service

import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import android.util.Log
import com.pawseapp.student.MainActivity
import com.pawseapp.student.R
import com.pawseapp.student.util.Constants

/**
 * Quick Settings tile showing current period and restriction status.
 *
 * Reads from the `pawse_widget_prefs` SharedPreferences (same data source as
 * the Glance home screen widget, written by [PolicySyncManager.updateWidget]).
 *
 * Visual States:
 * - **STATE_ACTIVE** (blue): Restrictions are active ("Pawsed")
 * - **STATE_INACTIVE** (gray): No restrictions ("Free Time")
 *
 * Tapping the tile opens [MainActivity].
 */
class PawseQuickSettingsTile : TileService() {

    companion object {
        private const val TAG = "PawseQSTile"
    }

    /**
     * Called when the tile becomes visible in the Quick Settings panel.
     * Updates the tile to reflect current enforcement state.
     */
    override fun onStartListening() {
        super.onStartListening()
        updateTile()
    }

    /**
     * Called when the user taps the tile. Opens the Pawse app.
     */
    override fun onClick() {
        super.onClick()
        Log.d(TAG, "Tile tapped — opening Pawse")

        val intent = Intent(this, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startActivityAndCollapse(android.app.PendingIntent.getActivity(
                this, 0, intent,
                android.app.PendingIntent.FLAG_UPDATE_CURRENT or android.app.PendingIntent.FLAG_IMMUTABLE
            ))
        } else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(intent)
        }
    }

    /**
     * Reads the current enforcement state from SharedPreferences and updates
     * the tile's label, subtitle, icon, and active/inactive state.
     */
    private fun updateTile() {
        val tile = qsTile ?: return

        val prefs = getSharedPreferences(Constants.WIDGET_PREFS_NAME, MODE_PRIVATE)
        val isRestricted = prefs.getBoolean(Constants.WIDGET_KEY_IS_RESTRICTED, false)
        val statusText = prefs.getString(Constants.WIDGET_KEY_STATUS, "Pawse") ?: "Pawse"
        val contextText = prefs.getString(Constants.WIDGET_KEY_CONTEXT, "") ?: ""
        val endTime = prefs.getString(Constants.WIDGET_KEY_END_TIME, "") ?: ""
        val periodName = prefs.getString(Constants.WIDGET_KEY_PERIOD_NAME, "") ?: ""

        // Set tile label to period name or status
        tile.label = if (periodName.isNotEmpty()) periodName else statusText

        // Set subtitle with context and end time
        tile.subtitle = when {
            endTime.isNotEmpty() -> "Until $endTime"
            contextText.isNotEmpty() -> contextText
            else -> null
        }

        // Set active/inactive state
        tile.state = if (isRestricted) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE

        // Update icon
        tile.icon = Icon.createWithResource(this, R.drawable.ic_pawse_tile)

        tile.updateTile()
        Log.d(TAG, "Tile updated: ${tile.label} / ${tile.subtitle} / restricted=$isRestricted")
    }
}
