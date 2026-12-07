/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseFcmService.kt
 * @description Firebase Cloud Messaging service handling push token refresh and incoming messages
 * @module student/service
 */
package com.pawseapp.student.service

import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import com.pawseapp.student.data.repository.HeartbeatResponder
import com.pawseapp.student.data.repository.HeartbeatScheduler
import com.pawseapp.student.data.repository.PolicySyncManager
import com.pawseapp.student.util.Constants
import dagger.hilt.android.EntryPointAccessors
import dagger.hilt.components.SingletonComponent
import dagger.hilt.EntryPoint
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

/**
 * Firebase Cloud Messaging service for the Pawse student app.
 *
 * Handles two key responsibilities:
 * 1. Token refresh: logs when a new FCM token is generated. The token is
 *    sent to the backend during device registration (see AuthRepository)
 *    and automatically re-sent on each app launch via FirebaseMessaging.getInstance().token.
 * 2. Message handling: processes data messages from the backend
 *    (FORCE_POLICY_SYNC, REQUEST_HEARTBEAT, etc.)
 */
class PawseFcmService : FirebaseMessagingService() {

    /** Hilt entry point for accessing singletons from a non-injectable component. */
    @EntryPoint
    @dagger.hilt.InstallIn(SingletonComponent::class)
    interface FcmServiceEntryPoint {
        fun policySyncManager(): PolicySyncManager
        fun heartbeatResponder(): HeartbeatResponder
        fun heartbeatScheduler(): HeartbeatScheduler
        fun complianceApiService(): com.pawseapp.student.data.api.ComplianceApiService
        fun tokenManager(): com.pawseapp.student.data.local.TokenManager
    }

    companion object {
        private const val TAG = "PawseFcmService"
    }

    /**
     * Called when a new FCM registration token is generated.
     * The token is sent to the backend during device registration and
     * can also be refreshed by the app on launch.
     */
    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Log.d(TAG, "New FCM token received: ${token.take(16)}...")

        val entryPoint = EntryPointAccessors.fromApplication(
            applicationContext,
            FcmServiceEntryPoint::class.java
        )
        // Only send to backend if the user is already enrolled
        if (entryPoint.tokenManager().isLoggedIn()) {
            CoroutineScope(Dispatchers.IO).launch {
                try {
                    withTimeout(15_000L) {
                        val response = entryPoint.complianceApiService().registerPushToken(
                            mapOf("push_token" to token)
                        )
                        if (response.isSuccessful) {
                            Log.d(TAG, "FCM token refreshed on backend")
                        } else {
                            Log.w(TAG, "FCM token refresh failed: ${response.code()}")
                        }
                    }
                } catch (e: Exception) {
                    Log.e(TAG, "FCM token refresh error", e)
                }
            }
        }
    }

    /**
     * Called when a message is received from FCM.
     * Handles data-only messages dispatched by the backend.
     */
    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)

        val action = message.data["action"]
        Log.d(TAG, "FCM message received: action=$action")

        when (action) {
            Constants.FCM_ACTION_FORCE_POLICY_SYNC -> {
                Log.d(TAG, "Policy sync requested via push — triggering force sync + heartbeat")
                val entryPoint = EntryPointAccessors.fromApplication(
                    applicationContext,
                    FcmServiceEntryPoint::class.java
                )
                val syncManager = entryPoint.policySyncManager()
                CoroutineScope(Dispatchers.IO).launch {
                    try {
                        withTimeout(20_000L) {
                            syncManager.syncAndEnforce(force = true)
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, "FCM-triggered sync failed", e)
                    }
                    // Always send a forced heartbeat to confirm device is responsive.
                    // Must bypass rate limiting — if skipped, the backend will think
                    // the device is unresponsive and escalate to Unverified.
                    entryPoint.heartbeatScheduler().sendHeartbeatNow("server_sync_push")
                }
            }
            Constants.FCM_ACTION_EMERGENCY_OVERRIDE -> {
                val overrideActive = message.data["overrideActive"]?.toBoolean() ?: true
                Log.w(TAG, "Emergency override received: active=$overrideActive — fast-path clearing shields")
                val entryPoint = EntryPointAccessors.fromApplication(
                    applicationContext,
                    FcmServiceEntryPoint::class.java
                )
                val syncManager = entryPoint.policySyncManager()
                val heartbeatResponder = entryPoint.heartbeatResponder()
                CoroutineScope(Dispatchers.IO).launch {
                    try {
                        withTimeout(20_000L) {
                            syncManager.handleEmergencyOverride(overrideActive)
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, "Emergency override handling failed", e)
                    }
                    // Confirm receipt to backend
                    try {
                        withTimeout(10_000L) {
                            heartbeatResponder.sendHeartbeat()
                        }
                    } catch (e: Exception) {
                        Log.e(TAG, "Post-override heartbeat failed", e)
                    }
                }
            }
            Constants.FCM_ACTION_REQUEST_HEARTBEAT -> {
                Log.d(TAG, "Heartbeat requested via push — sending via scheduler (force)")
                val entryPoint = EntryPointAccessors.fromApplication(
                    applicationContext,
                    FcmServiceEntryPoint::class.java
                )
                entryPoint.heartbeatScheduler().sendHeartbeatNow("push_request")
            }
            else -> {
                Log.w(TAG, "Unknown FCM action: $action")
            }
        }
    }
}
