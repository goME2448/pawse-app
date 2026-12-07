/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file GeofenceManager.kt
 * @description Manages continuous GPS monitoring and campus presence detection via ray-casting point-in-polygon
 * @module student/data/repository
 */
package com.pawseapp.student.data.repository

import android.Manifest
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.content.pm.PackageManager
import android.location.Location
import android.os.Build
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import com.google.android.gms.location.FusedLocationProviderClient
import com.google.android.gms.location.Geofence
import com.google.android.gms.location.GeofencingClient
import com.google.android.gms.location.GeofencingRequest
import com.google.android.gms.location.LocationCallback
import com.google.android.gms.location.LocationRequest
import com.google.android.gms.location.LocationResult
import com.google.android.gms.location.LocationServices
import com.google.android.gms.location.Priority
import com.google.gson.Gson
import com.pawseapp.student.data.model.GeoJSONGeometry
import com.pawseapp.student.data.model.SchoolHours
import com.pawseapp.student.service.GeofenceTransitionReceiver
import com.pawseapp.student.util.Constants
import com.pawseapp.student.util.boundingRadius
import com.pawseapp.student.util.centroid
import com.pawseapp.student.util.containsPoint
import com.pawseapp.student.util.distanceToBoundary
import com.pawseapp.student.service.NotificationHelper
import dagger.hilt.android.qualifiers.ApplicationContext
import java.time.LocalTime
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Manages geofence state by running continuous GPS during school hours
 * and maintaining a GeofencingClient bounding circle as a wake trigger.
 *
 * On each location fix, performs a ray-casting point-in-polygon test against
 * the school's GeoJSON boundary. On enter/exit transitions, fires [onCampusTransitionListener]
 * so PolicySyncManager can re-evaluate enforcement.
 *
 * Conservative default: unknown location (null) is treated as on-campus.
 */
@Singleton
class GeofenceManager @Inject constructor(
    @ApplicationContext private val context: Context,
    private val timeRepository: TimeRepository,
    private val gson: Gson
) {
    companion object {
        private const val TAG = "GeofenceManager"
        private const val LOCATION_INTERVAL_MS = 10_000L
        private const val GEOFENCE_PREFS = "geofence_prefs"
    }

    init {
        // Ensure notification channels exist before first transition notification
        NotificationHelper.createChannel(context)
    }

    /** Current campus status. null = unknown (conservative: treated as on-campus). */
    @Volatile
    var isOnCampus: Boolean? = null
        private set

    /** Whether the most recent GPS fix came from a mock location provider. */
    @Volatile
    var isMockLocation: Boolean = false
        private set

    /** Whether a valid geo boundary has been configured. */
    @Volatile
    var isGeofenceConfigured: Boolean = false
        private set

    /** Callback fired on campus enter/exit transitions. Set by PolicySyncManager. */
    var onCampusTransitionListener: ((Boolean) -> Unit)? = null

    private val fusedClient: FusedLocationProviderClient by lazy {
        LocationServices.getFusedLocationProviderClient(context)
    }
    private val geofencingClient: GeofencingClient by lazy {
        LocationServices.getGeofencingClient(context)
    }

    private var currentBoundary: GeoJSONGeometry? = null
    private var currentSchoolHours: SchoolHours? = null
    private var isMonitoring = false

    private val prefs: SharedPreferences by lazy {
        context.getSharedPreferences(GEOFENCE_PREFS, Context.MODE_PRIVATE)
    }

    private val locationCallback = object : LocationCallback() {
        override fun onLocationResult(result: LocationResult) {
            val location = result.lastLocation ?: return
            processLocationUpdate(location)
        }
    }

    /**
     * Updates the geofence configuration with a new boundary and school hours.
     * Starts or stops continuous GPS monitoring based on the current time window.
     * Registers a GeofencingClient bounding circle for wake-up triggers.
     */
    fun updateConfiguration(boundary: GeoJSONGeometry?, schoolHours: SchoolHours?) {
        currentSchoolHours = schoolHours

        if (boundary == null) {
            Log.d(TAG, "No geo boundary — geofence disabled")
            isGeofenceConfigured = false
            stopMonitoring()
            return
        }

        currentBoundary = boundary
        isGeofenceConfigured = true

        // Cache boundary JSON for restore on restart
        prefs.edit()
            .putString(Constants.KEY_GEO_BOUNDARY, gson.toJson(boundary))
            .apply()

        // Register GeofencingClient bounding circle
        registerGeofencingClient(boundary)

        // Start continuous GPS if within monitoring window
        startMonitoringIfNeeded()
    }

    /**
     * Restores cached boundary and campus status from SharedPreferences.
     * Called on foreground service start to have state ready before the first GPS fix.
     */
    fun restoreFromCache() {
        val boundaryJson = prefs.getString(Constants.KEY_GEO_BOUNDARY, null)
        if (boundaryJson != null) {
            try {
                currentBoundary = gson.fromJson(boundaryJson, GeoJSONGeometry::class.java)
                isGeofenceConfigured = true
            } catch (e: Exception) {
                Log.w(TAG, "Failed to restore cached boundary", e)
            }
        }

        if (prefs.contains(Constants.KEY_IS_ON_CAMPUS)) {
            isOnCampus = prefs.getBoolean(Constants.KEY_IS_ON_CAMPUS, true)
            Log.d(TAG, "Restored cached campus status: isOnCampus=$isOnCampus")
        }

        // Start monitoring if we have a boundary and are in the window
        if (isGeofenceConfigured) {
            startMonitoringIfNeeded()
        }
    }

    /**
     * Handles a GeofencingClient transition event (enter/exit the bounding circle).
     * Updates campus status and fires the transition listener.
     */
    fun handleGeofenceTransition(entering: Boolean) {
        Log.w(TAG, "GeofencingClient transition: entering=$entering")
        // The bounding circle is a rough approximation. On exit, we know we're off campus.
        // On enter, we need a precise GPS fix to confirm — start monitoring.
        if (!entering) {
            updateCampusStatus(false)
        } else {
            // Entering bounding circle — need precise check
            startMonitoringIfNeeded()
        }
    }

    /** Stops continuous GPS updates. GeofencingClient bounding circle stays registered. */
    fun stopMonitoring() {
        if (isMonitoring) {
            fusedClient.removeLocationUpdates(locationCallback)
            isMonitoring = false
            Log.d(TAG, "Stopped continuous GPS monitoring")
        }
    }

    /** Starts continuous GPS if within the monitoring window and not already running. */
    private fun startMonitoringIfNeeded() {
        if (isMonitoring) return
        if (!isWithinMonitoringWindow()) {
            Log.d(TAG, "Outside monitoring window — skipping GPS start")
            return
        }
        if (!hasLocationPermission()) {
            Log.w(TAG, "Missing location permission — cannot start GPS")
            return
        }

        val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, LOCATION_INTERVAL_MS)
            .setMinUpdateDistanceMeters(Constants.GEOFENCE_DISTANCE_FILTER_M)
            .setWaitForAccurateLocation(false)
            .build()

        try {
            fusedClient.requestLocationUpdates(request, locationCallback, Looper.getMainLooper())
            isMonitoring = true
            Log.d(TAG, "Started continuous GPS monitoring (interval=${LOCATION_INTERVAL_MS}ms)")
        } catch (e: SecurityException) {
            Log.e(TAG, "SecurityException starting location updates", e)
        }
    }

    /**
     * Processes a single GPS fix with accuracy-aware boundary checking.
     *
     * If the point-in-polygon test says "off campus" but the accuracy circle
     * (blue halo) overlaps the boundary, the position is ambiguous — keep
     * the student on-campus to prevent rubber-banding at the edge.
     */
    private fun processLocationUpdate(location: Location) {
        if (location.accuracy > Constants.GEOFENCE_ACCURACY_THRESHOLD_M) {
            Log.d(TAG, "Ignoring inaccurate fix: accuracy=${location.accuracy}m")
            return
        }

        // Detect mock/spoofed location providers
        val mock = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            location.isMock
        } else {
            @Suppress("DEPRECATION")
            location.isFromMockProvider
        }
        if (mock != isMockLocation) {
            Log.w(TAG, "Mock location status changed: $isMockLocation -> $mock")
        }
        isMockLocation = mock

        val boundary = currentBoundary ?: return
        val rawOnCampus = boundary.containsPoint(location.latitude, location.longitude)

        val onCampus = if (!rawOnCampus) {
            // Point is outside the polygon — check if accuracy circle overlaps the boundary
            val distToBoundary = boundary.distanceToBoundary(location.latitude, location.longitude)
            if (distToBoundary < location.accuracy) {
                Log.d(TAG, "Accuracy circle overlaps boundary (dist=${distToBoundary}m, " +
                    "accuracy=${location.accuracy}m) — keeping on-campus")
                true
            } else {
                false
            }
        } else {
            true
        }

        Log.d(TAG, "Location fix: lat=${location.latitude}, lng=${location.longitude}, " +
            "accuracy=${location.accuracy}m, rawOnCampus=$rawOnCampus, onCampus=$onCampus")
        updateCampusStatus(onCampus)

        // Stop monitoring if we've drifted outside the time window
        if (!isWithinMonitoringWindow()) {
            Log.d(TAG, "Monitoring window ended — stopping GPS")
            stopMonitoring()
        }
    }

    /** Updates cached campus status, fires listener, and posts a notification on transition. */
    private fun updateCampusStatus(onCampus: Boolean) {
        val previous = isOnCampus
        isOnCampus = onCampus
        prefs.edit().putBoolean(Constants.KEY_IS_ON_CAMPUS, onCampus).apply()

        if (previous != onCampus) {
            Log.w(TAG, "Campus transition: $previous -> $onCampus")
            onCampusTransitionListener?.invoke(onCampus)

            // Post geofence transition notification
            val (title, body) = if (onCampus) {
                "Back on Campus" to "Welcome back! Restrictions may apply during class periods."
            } else {
                "Off Campus" to "You've left campus. Restrictions are lifted."
            }
            val notification = NotificationHelper.buildAlertNotification(context, title, body)
            val manager = context.getSystemService(android.app.NotificationManager::class.java)
            manager.notify(Constants.GEOFENCE_NOTIFICATION_ID, notification)
        }
    }

    /**
     * Returns true if the current time is within the GPS monitoring window:
     * from [Constants.GEOFENCE_MONITORING_START_HOUR] until school end + buffer.
     * Returns false on no-school days.
     */
    private fun isWithinMonitoringWindow(): Boolean {
        val schoolHours = currentSchoolHours ?: return false

        try {
            val zone = ZoneId.of(schoolHours.timezone)
            val now = if (timeRepository.isSynced) {
                timeRepository.nowZoned(zone)
            } else {
                ZonedDateTime.now(zone)
            }

            val formatter = DateTimeFormatter.ofPattern("HH:mm")
            val monitorStart = LocalTime.of(Constants.GEOFENCE_MONITORING_START_HOUR, 0)
            val schoolEnd = LocalTime.parse(schoolHours.end, formatter)
            val monitorEnd = schoolEnd.plusMinutes(Constants.GEOFENCE_POST_SCHOOL_BUFFER_MIN)
            val currentTime = now.toLocalTime()

            return !currentTime.isBefore(monitorStart) && currentTime.isBefore(monitorEnd)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to determine monitoring window", e)
            return false
        }
    }

    /** Registers a single GeofencingClient bounding circle around the school boundary centroid. */
    private fun registerGeofencingClient(boundary: GeoJSONGeometry) {
        if (!hasLocationPermission()) {
            Log.w(TAG, "Missing location permission — cannot register geofence")
            return
        }

        val center = boundary.centroid() ?: run {
            Log.w(TAG, "Cannot compute centroid — skipping GeofencingClient")
            return
        }
        val radius = (boundary.boundingRadius() ?: Constants.GEOFENCE_MIN_RADIUS_M)
            .coerceAtLeast(Constants.GEOFENCE_MIN_RADIUS_M)

        val geofence = Geofence.Builder()
            .setRequestId(Constants.GEOFENCE_REQUEST_ID)
            .setCircularRegion(center.latitude, center.longitude, radius)
            .setExpirationDuration(Geofence.NEVER_EXPIRE)
            .setTransitionTypes(Geofence.GEOFENCE_TRANSITION_ENTER or Geofence.GEOFENCE_TRANSITION_EXIT)
            .build()

        val request = GeofencingRequest.Builder()
            .setInitialTrigger(GeofencingRequest.INITIAL_TRIGGER_ENTER or GeofencingRequest.INITIAL_TRIGGER_EXIT)
            .addGeofence(geofence)
            .build()

        val intent = Intent(context, GeofenceTransitionReceiver::class.java).apply {
            action = Constants.ACTION_GEOFENCE_TRANSITION
        }
        val pendingIntent = PendingIntent.getBroadcast(
            context,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        try {
            geofencingClient.addGeofences(request, pendingIntent)
                .addOnSuccessListener {
                    Log.d(TAG, "GeofencingClient registered: center=(${center.latitude}, ${center.longitude}), radius=${radius}m")
                }
                .addOnFailureListener { e ->
                    Log.e(TAG, "Failed to register GeofencingClient", e)
                }
        } catch (e: SecurityException) {
            Log.e(TAG, "SecurityException registering geofence", e)
        }
    }

    /** Checks whether fine location permission is granted. */
    private fun hasLocationPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            context, Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
    }
}
