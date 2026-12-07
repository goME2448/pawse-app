/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file GeoJsonUtils.kt
 * @description Utility to extract LatLng polygon coordinates from GeoJSON geometry objects
 * @module student/util
 */
package com.pawseapp.student.util

import android.location.Location
import com.google.android.gms.maps.model.LatLng
import com.pawseapp.student.data.model.GeoJSONGeometry

/**
 * Extracts polygon rings as lists of [LatLng] from a [GeoJSONGeometry].
 *
 * Handles GeoJSON Polygon, MultiPolygon, and FeatureCollection types.
 * GeoJSON coordinates are [longitude, latitude] — this flips them to [LatLng].
 * Only the outer ring of each polygon is returned (holes are not rendered).
 *
 * Gson deserializes nested JSON arrays into ArrayList<ArrayList<...>> of Double,
 * so this function navigates that structure with safe casts.
 *
 * @return A list of polygon rings, each a list of [LatLng] points. Empty if parsing fails.
 */
fun GeoJSONGeometry.toLatLngPolygons(): List<List<LatLng>> {
    return when (type) {
        "Polygon" -> {
            // coordinates: [ [ [lng,lat], [lng,lat], ... ] ]
            val outerRing = extractRing(coordinates.firstOrNull())
            if (outerRing.isNotEmpty()) listOf(outerRing) else emptyList()
        }

        "MultiPolygon" -> {
            // coordinates: [ [ [ [lng,lat], ... ] ], [ [ [lng,lat], ... ] ] ]
            coordinates.mapNotNull { polygon ->
                val polygonCoords = polygon as? List<*> ?: return@mapNotNull null
                val outerRing = extractRing(polygonCoords.firstOrNull())
                outerRing.ifEmpty { null }
            }
        }

        "FeatureCollection" -> {
            // Recursively extract from nested features — but our model stores
            // this as a flat GeoJSONGeometry so coordinates may already be flattened.
            // Fall back to treating as Polygon.
            val outerRing = extractRing(coordinates.firstOrNull())
            if (outerRing.isNotEmpty()) listOf(outerRing) else emptyList()
        }

        else -> emptyList()
    }
}

/**
 * Computes the centroid of the first polygon ring for camera positioning.
 *
 * @return The geographic center, or null if no valid coordinates exist.
 */
fun GeoJSONGeometry.centroid(): LatLng? {
    val allPoints = toLatLngPolygons().flatten()
    if (allPoints.isEmpty()) return null

    val avgLat = allPoints.sumOf { it.latitude } / allPoints.size
    val avgLng = allPoints.sumOf { it.longitude } / allPoints.size
    return LatLng(avgLat, avgLng)
}

/**
 * Ray-casting point-in-polygon test. Returns true if the point (lat, lng) lies
 * inside any polygon ring of this geometry.
 *
 * Algorithm: cast a horizontal ray from the point to the right; count crossings
 * with polygon edges. Odd count = inside.
 *
 * @param lat Latitude of the test point.
 * @param lng Longitude of the test point.
 * @return True if the point is inside the geometry.
 */
fun GeoJSONGeometry.containsPoint(lat: Double, lng: Double): Boolean {
    val polygons = toLatLngPolygons()
    if (polygons.isEmpty()) return false
    return polygons.any { ring -> pointInRing(lat, lng, ring) }
}

/** Ray-casting test for a single ring. */
private fun pointInRing(lat: Double, lng: Double, ring: List<LatLng>): Boolean {
    var inside = false
    var j = ring.size - 1
    for (i in ring.indices) {
        val yi = ring[i].latitude
        val xi = ring[i].longitude
        val yj = ring[j].latitude
        val xj = ring[j].longitude

        if (((yi > lat) != (yj > lat)) &&
            (lng < (xj - xi) * (lat - yi) / (yj - yi) + xi)
        ) {
            inside = !inside
        }
        j = i
    }
    return inside
}

/**
 * Computes the maximum distance from the centroid to any polygon vertex.
 * Used as the radius for a bounding circle (GeofencingClient fallback).
 *
 * @return The bounding radius in meters, or null if no valid geometry.
 */
fun GeoJSONGeometry.boundingRadius(): Float? {
    val center = centroid() ?: return null
    val allPoints = toLatLngPolygons().flatten()
    if (allPoints.isEmpty()) return null

    var maxDistance = 0f
    val results = FloatArray(1)
    for (point in allPoints) {
        Location.distanceBetween(
            center.latitude, center.longitude,
            point.latitude, point.longitude,
            results
        )
        if (results[0] > maxDistance) maxDistance = results[0]
    }
    return maxDistance
}

/**
 * Computes the minimum distance in meters from a point to the nearest edge of
 * any polygon ring in this geometry. Used for accuracy-aware geofence decisions:
 * if the GPS accuracy radius exceeds this distance, the accuracy circle overlaps
 * the boundary and the position is ambiguous.
 *
 * @param lat Latitude of the test point.
 * @param lng Longitude of the test point.
 * @return Distance in meters to the nearest boundary edge, or [Float.MAX_VALUE] if no geometry.
 */
fun GeoJSONGeometry.distanceToBoundary(lat: Double, lng: Double): Float {
    val polygons = toLatLngPolygons()
    if (polygons.isEmpty()) return Float.MAX_VALUE

    var minDistance = Float.MAX_VALUE
    val results = FloatArray(1)

    for (ring in polygons) {
        for (i in ring.indices) {
            val a = ring[i]
            val b = ring[(i + 1) % ring.size]
            val dist = pointToSegmentDistance(lat, lng, a, b, results)
            if (dist < minDistance) minDistance = dist
        }
    }
    return minDistance
}

/**
 * Returns the distance in meters from point (lat, lng) to the closest point
 * on the line segment A–B. Projects the point onto the segment and clamps
 * to the segment endpoints.
 */
private fun pointToSegmentDistance(
    lat: Double, lng: Double,
    a: LatLng, b: LatLng,
    results: FloatArray
): Float {
    // Project point onto segment in simple 2D (lat/lng treated as planar — accurate enough for short segments)
    val dx = b.longitude - a.longitude
    val dy = b.latitude - a.latitude
    val lenSq = dx * dx + dy * dy

    val t = if (lenSq < 1e-12) 0.0
    else ((lng - a.longitude) * dx + (lat - a.latitude) * dy) / lenSq

    val clamped = t.coerceIn(0.0, 1.0)
    val closestLat = a.latitude + clamped * dy
    val closestLng = a.longitude + clamped * dx

    Location.distanceBetween(lat, lng, closestLat, closestLng, results)
    return results[0]
}

/**
 * Extracts a single ring of [LatLng] points from a Gson-deserialized coordinate array.
 * Each point is expected to be a list of at least 2 Doubles: [longitude, latitude].
 */
private fun extractRing(ring: Any?): List<LatLng> {
    val points = ring as? List<*> ?: return emptyList()
    return points.mapNotNull { point ->
        val coords = point as? List<*> ?: return@mapNotNull null
        val lng = (coords.getOrNull(0) as? Number)?.toDouble() ?: return@mapNotNull null
        val lat = (coords.getOrNull(1) as? Number)?.toDouble() ?: return@mapNotNull null
        LatLng(lat, lng)
    }
}
