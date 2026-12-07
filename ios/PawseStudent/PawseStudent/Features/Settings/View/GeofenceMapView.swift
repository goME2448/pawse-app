/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file GeofenceMapView.swift
 * @description Live map showing the school geofence boundary and student's current location.
 *              Includes on/off campus status badge and privacy disclaimer.
 * @module Features/Settings/View
 */

import SwiftUI
import MapKit

// MARK: - GeofenceMapView

/// Displays a live map with the school's geofence boundary and the student's location.
///
/// Shows:
/// - Polygon overlay of the campus boundary (green fill + stroke)
/// - Student's live location via UserAnnotation
/// - On/off campus status badge
/// - Privacy tooltip explaining location data stays on-device
struct GeofenceMapView: View {
    /// The geofence boundary geometry to render
    let boundary: GeoJSONGeometry

    /// Observes live on/off campus status from GeofenceManager
    @ObservedObject private var geofenceManager = GeofenceManager.shared

    /// Map camera position, initialized to center on the geofence
    @State private var cameraPosition: MapCameraPosition

    init(boundary: GeoJSONGeometry) {
        self.boundary = boundary

        // Center map on geofence with appropriate zoom
        if let center = boundary.centerCoordinate,
           let radius = boundary.boundingRadius {
            // Add padding so the polygon isn't edge-to-edge
            let span = radius * 3.0
            _cameraPosition = State(initialValue: .region(MKCoordinateRegion(
                center: center,
                latitudinalMeters: span,
                longitudinalMeters: span
            )))
        } else {
            _cameraPosition = State(initialValue: .automatic)
        }
    }

    var body: some View {
        VStack(spacing: 10) {
            // Map
            ZStack(alignment: .topTrailing) {
                Map(position: $cameraPosition) {
                    // Draw geofence polygon(s)
                    ForEach(Array(boundary.polygonCoordinates.enumerated()), id: \.offset) { _, coords in
                        MapPolygon(coordinates: coords)
                            .foregroundStyle(.green.opacity(0.15))
                            .stroke(.green, lineWidth: 2)
                    }

                    // Student's live location
                    UserAnnotation()
                }
                .mapStyle(.standard(pointsOfInterest: .excludingAll))
                .mapControls {
                    MapCompass()
                }
                .frame(height: 220)
                .cornerRadius(12)
                .overlay(
                    RoundedRectangle(cornerRadius: 12)
                        .stroke(Color.white.opacity(0.15), lineWidth: 1)
                )

                // On/off campus badge
                campusStatusBadge
                    .padding(8)
            }

            // Privacy disclaimer
            HStack(spacing: 6) {
                Image(systemName: "lock.shield.fill")
                    .font(.system(size: 12))
                    .foregroundColor(.green.opacity(0.7))

                Text("Your location is checked on-device only. We never track or store it.")
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundColor(.white.opacity(0.5))
            }
            .padding(.horizontal, 4)
        }
    }

    /// Badge showing current on/off campus status.
    @ViewBuilder
    private var campusStatusBadge: some View {
        if let onCampus = geofenceManager.isOnCampus {
            HStack(spacing: 5) {
                Circle()
                    .fill(onCampus ? Color.green : Color.orange)
                    .frame(width: 8, height: 8)

                Text(onCampus ? "On Campus" : "Off Campus")
                    .font(.system(size: 12, weight: .semibold, design: .rounded))
                    .foregroundColor(.white)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(.ultraThinMaterial)
            .cornerRadius(20)
        }
    }
}
