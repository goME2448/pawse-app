/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file GeofenceTransitionReceiver.kt
 * @description BroadcastReceiver for GeofencingClient enter/exit transitions
 * @module student/service
 */
package com.pawseapp.student.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.util.Log
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingEvent
import com.pawseapp.student.data.repository.GeofenceManager
import com.pawseapp.student.data.repository.PolicySyncManager
import dagger.hilt.EntryPoint
import dagger.hilt.InstallIn
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.components.SingletonComponent
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/**
 * Receives GeofencingClient transition broadcasts (enter/exit the bounding circle).
 * Delegates to [GeofenceManager] for point-in-polygon re-evaluation and triggers
 * a forced policy sync via [PolicySyncManager].
 */
class GeofenceTransitionReceiver : BroadcastReceiver() {

    @EntryPoint
    @InstallIn(SingletonComponent::class)
    interface GeofenceReceiverEntryPoint {
        fun geofenceManager(): GeofenceManager
        fun policySyncManager(): PolicySyncManager
    }

    companion object {
        private const val TAG = "GeofenceTransition"
    }

    override fun onReceive(context: Context, intent: Intent) {
        val geofencingEvent = GeofencingEvent.fromIntent(intent)
        if (geofencingEvent == null) {
            Log.w(TAG, "Null GeofencingEvent")
            return
        }
        if (geofencingEvent.hasError()) {
            Log.e(TAG, "GeofencingEvent error: ${geofencingEvent.errorCode}")
            return
        }

        val transition = geofencingEvent.geofenceTransition
        val entering = transition == Geofence.GEOFENCE_TRANSITION_ENTER
        Log.w(TAG, "Geofence transition: type=$transition, entering=$entering")

        val entryPoint = EntryPointAccessors.fromApplication(
            context.applicationContext,
            GeofenceReceiverEntryPoint::class.java
        )

        entryPoint.geofenceManager().handleGeofenceTransition(entering)

        // Force a policy sync to pick up the new campus status
        val pendingResult = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                entryPoint.policySyncManager().syncAndEnforce(force = true)
            } catch (e: Exception) {
                Log.e(TAG, "Failed to sync after geofence transition", e)
            } finally {
                pendingResult.finish()
            }
        }
    }
}
