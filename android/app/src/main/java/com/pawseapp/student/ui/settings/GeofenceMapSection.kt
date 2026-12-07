/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file GeofenceMapSection.kt
 * @description Campus boundary map section for settings — shows geofence polygon and user location during school hours
 * @module student/ui/settings
 */
package com.pawseapp.student.ui.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.LocationOff
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInteropFilter
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.MapStyleOptions
import com.google.maps.android.compose.*
import com.pawseapp.student.data.model.GeoJSONGeometry
import com.pawseapp.student.ui.theme.NunitoFamily
import com.pawseapp.student.util.centroid
import com.pawseapp.student.util.toLatLngPolygons

/** Dark map style JSON for Google Maps — matches the app's dark purple theme. */
private val DARK_MAP_STYLE = """
[
  { "elementType": "geometry", "stylers": [{ "color": "#1d1d35" }] },
  { "elementType": "labels.text.fill", "stylers": [{ "color": "#8e8ea0" }] },
  { "elementType": "labels.text.stroke", "stylers": [{ "color": "#1d1d35" }] },
  { "featureType": "road", "elementType": "geometry", "stylers": [{ "color": "#2c2c4a" }] },
  { "featureType": "road", "elementType": "labels", "stylers": [{ "visibility": "off" }] },
  { "featureType": "water", "elementType": "geometry", "stylers": [{ "color": "#151528" }] },
  { "featureType": "poi", "stylers": [{ "visibility": "off" }] },
  { "featureType": "transit", "stylers": [{ "visibility": "off" }] },
  { "featureType": "administrative", "elementType": "geometry", "stylers": [{ "visibility": "off" }] }
]
""".trimIndent()

/**
 * Campus Boundary section for the Settings screen.
 *
 * During school hours: shows a Google Map with the geofence polygon and user's location.
 * Outside school hours: shows a "Location Inactive" placeholder with privacy reassurance.
 *
 * @param boundary The school's GeoJSON geometry for the geofence
 * @param isWithinSchoolHours Whether the current time is within school hours
 */
@Composable
fun GeofenceMapSection(
    boundary: GeoJSONGeometry,
    isWithinSchoolHours: Boolean
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        // Section label
        Text(
            text = "CAMPUS BOUNDARY",
            fontSize = 12.sp,
            fontWeight = FontWeight.SemiBold,
            color = Color.White.copy(alpha = 0.6f),
            letterSpacing = 1.sp,
            fontFamily = NunitoFamily,
            modifier = Modifier.padding(bottom = 8.dp)
        )

        if (isWithinSchoolHours) {
            // Live map with geofence polygon
            GeofenceMap(boundary = boundary)
        } else {
            // "Location Inactive" placeholder
            LocationInactivePlaceholder()
        }

        // Privacy disclaimer
        Spacer(modifier = Modifier.height(10.dp))
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.Center,
            modifier = Modifier.fillMaxWidth()
        ) {
            Icon(
                imageVector = Icons.Default.Lock,
                contentDescription = null,
                tint = Color.Green.copy(alpha = 0.7f),
                modifier = Modifier.size(14.dp)
            )
            Spacer(modifier = Modifier.width(6.dp))
            Text(
                text = "Your location is checked on-device only. We never track or store it.",
                fontSize = 11.sp,
                color = Color.White.copy(alpha = 0.5f),
                fontFamily = NunitoFamily
            )
        }
    }
}

/**
 * Google Map showing the geofence polygon with semi-transparent green fill
 * and the user's current location dot.
 */
@Composable
private fun GeofenceMap(boundary: GeoJSONGeometry) {
    val polygons = boundary.toLatLngPolygons()
    val center = boundary.centroid()

    if (center == null || polygons.isEmpty()) return

    val cameraPositionState = rememberCameraPositionState {
        position = CameraPosition.fromLatLngZoom(center, 15.5f)
    }

    val mapProperties = MapProperties(
        isMyLocationEnabled = true,
        mapStyleOptions = MapStyleOptions(DARK_MAP_STYLE),
        minZoomPreference = 13f,
        maxZoomPreference = 18f
    )

    val mapUiSettings = MapUiSettings(
        zoomControlsEnabled = false,
        myLocationButtonEnabled = false,
        mapToolbarEnabled = false,
        compassEnabled = false,
        tiltGesturesEnabled = false,
        rotationGesturesEnabled = false
    )

    // Intercept touch events so the parent scroll doesn't steal map gestures
    val view = LocalView.current

    @OptIn(ExperimentalComposeUiApi::class)
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(220.dp)
            .clip(RoundedCornerShape(12.dp))
            .pointerInteropFilter {
                // Tell the parent ScrollView to not intercept touch events while on the map
                view.parent?.requestDisallowInterceptTouchEvent(true)
                false // Don't consume — let the map handle it
            }
    ) {
        GoogleMap(
            modifier = Modifier.fillMaxSize(),
            cameraPositionState = cameraPositionState,
            properties = mapProperties,
            uiSettings = mapUiSettings
        ) {
            for (polygon in polygons) {
                Polygon(
                    points = polygon,
                    fillColor = Color.Green.copy(alpha = 0.15f),
                    strokeColor = Color.Green,
                    strokeWidth = 4f
                )
            }
        }
    }
}

/** Placeholder shown when school is out — reassures the student location is off. */
@Composable
private fun LocationInactivePlaceholder() {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(220.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(Color.Black.copy(alpha = 0.25f)),
        contentAlignment = Alignment.Center
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Icon(
                imageVector = Icons.Default.LocationOff,
                contentDescription = null,
                tint = Color.Green.copy(alpha = 0.6f),
                modifier = Modifier.size(32.dp)
            )
            Text(
                text = "Location Inactive",
                fontSize = 16.sp,
                fontWeight = FontWeight.Bold,
                color = Color.White,
                fontFamily = NunitoFamily
            )
            Text(
                text = "School is out — location checking is\ncompletely off. Enjoy your free time!",
                fontSize = 13.sp,
                color = Color.White.copy(alpha = 0.5f),
                fontFamily = NunitoFamily,
                textAlign = TextAlign.Center
            )
        }
    }
}
