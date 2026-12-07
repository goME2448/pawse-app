/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file GeoJSON.swift
 * @description Models for GeoJSON geometry objects used in school geofencing.
 *              Supports Polygon, MultiPolygon, and FeatureCollection types.
 * @module Core/Models
 */

import Foundation
import CoreLocation

// MARK: - GeoJSONGeometry

/// Represents a GeoJSON geometry that can be a Polygon, MultiPolygon, or FeatureCollection.
///
/// Used for school campus boundary definitions. The backend stores boundaries
/// in GeoJSON format, and this model handles parsing and point-in-polygon testing
/// for geofence compliance.
///
/// ## Supported Types
/// - **Polygon**: Single boundary with optional holes
/// - **MultiPolygon**: Multiple separate campus areas
/// - **FeatureCollection**: Collection of polygon features
enum GeoJSONGeometry: Codable, Equatable {
    case polygon(Polygon)
    case multiPolygon(MultiPolygon)
    case featureCollection(FeatureCollection)

    // MARK: - Codable

    enum CodingKeys: String, CodingKey {
        case type
        case coordinates
        case features
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let type = try container.decode(String.self, forKey: .type)

        switch type {
        case "Polygon":
            let coordinates = try container.decode([[[Double]]].self, forKey: .coordinates)
            self = .polygon(Polygon(coordinates: coordinates))

        case "MultiPolygon":
            let coordinates = try container.decode([[[[Double]]]].self, forKey: .coordinates)
            self = .multiPolygon(MultiPolygon(coordinates: coordinates))

        case "FeatureCollection":
            let features = try container.decode([Feature].self, forKey: .features)
            self = .featureCollection(FeatureCollection(features: features))

        default:
            throw DecodingError.dataCorruptedError(
                forKey: .type,
                in: container,
                debugDescription: "Unknown GeoJSON type: \(type)"
            )
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)

        switch self {
        case .polygon(let polygon):
            try container.encode("Polygon", forKey: .type)
            try container.encode(polygon.coordinates, forKey: .coordinates)

        case .multiPolygon(let multiPolygon):
            try container.encode("MultiPolygon", forKey: .type)
            try container.encode(multiPolygon.coordinates, forKey: .coordinates)

        case .featureCollection(let collection):
            try container.encode("FeatureCollection", forKey: .type)
            try container.encode(collection.features, forKey: .features)
        }
    }

    // MARK: - Point-in-Polygon Testing

    /// Checks if a coordinate is inside any of the geometry's polygons.
    /// - Parameter coordinate: The location to test
    /// - Returns: `true` if the coordinate is inside the boundary
    func contains(coordinate: CLLocationCoordinate2D) -> Bool {
        switch self {
        case .polygon(let polygon):
            return polygon.contains(coordinate: coordinate)

        case .multiPolygon(let multiPolygon):
            return multiPolygon.contains(coordinate: coordinate)

        case .featureCollection(let collection):
            return collection.contains(coordinate: coordinate)
        }
    }

    // MARK: - Distance-to-Edge Calculation

    /// Calculates the minimum distance from a coordinate to any edge of the geometry.
    /// Used by GeofenceManager to determine NearBoundary vs. Settled tier.
    /// - Parameter coordinate: The location to measure from
    /// - Returns: Distance in meters to the nearest polygon edge
    func distanceToNearestEdge(from coordinate: CLLocationCoordinate2D) -> CLLocationDistance {
        switch self {
        case .polygon(let polygon):
            return polygon.distanceToNearestEdge(from: coordinate)
        case .multiPolygon(let multiPolygon):
            return multiPolygon.coordinates
                .map { Polygon(coordinates: $0).distanceToNearestEdge(from: coordinate) }
                .min() ?? .greatestFiniteMagnitude
        case .featureCollection(let collection):
            return collection.features
                .compactMap { $0.geometry.toPolygon()?.distanceToNearestEdge(from: coordinate) }
                .min() ?? .greatestFiniteMagnitude
        }
    }

    /// The center point of the geometry.
    /// Used as a fallback for region monitoring when detailed polygon isn't needed.
    var centerCoordinate: CLLocationCoordinate2D? {
        switch self {
        case .polygon(let polygon):
            return polygon.centerCoordinate

        case .multiPolygon(let multiPolygon):
            return multiPolygon.centerCoordinate

        case .featureCollection(let collection):
            return collection.centerCoordinate
        }
    }

    /// Extracts all outer ring coordinates as CLLocationCoordinate2D arrays for MapKit rendering.
    ///
    /// Returns one array per polygon (single polygon, multi-polygon polygons, or feature collection polygons).
    /// Coordinates are converted from GeoJSON `[lng, lat]` to `CLLocationCoordinate2D`.
    var polygonCoordinates: [[CLLocationCoordinate2D]] {
        switch self {
        case .polygon(let polygon):
            guard let outerRing = polygon.coordinates.first else { return [] }
            return [outerRing.map { CLLocationCoordinate2D(latitude: $0[1], longitude: $0[0]) }]

        case .multiPolygon(let multiPolygon):
            return multiPolygon.coordinates.compactMap { polygonCoords in
                guard let outerRing = polygonCoords.first else { return nil }
                return outerRing.map { CLLocationCoordinate2D(latitude: $0[1], longitude: $0[0]) }
            }

        case .featureCollection(let collection):
            return collection.features.compactMap { feature in
                guard let polygon = feature.geometry.toPolygon(),
                      let outerRing = polygon.coordinates.first else { return nil }
                return outerRing.map { CLLocationCoordinate2D(latitude: $0[1], longitude: $0[0]) }
            }
        }
    }

    /// The bounding radius from center that encompasses the entire geometry.
    /// Used for region monitoring fallback.
    var boundingRadius: CLLocationDistance? {
        guard let center = centerCoordinate else { return nil }

        switch self {
        case .polygon(let polygon):
            return polygon.boundingRadius(from: center)

        case .multiPolygon(let multiPolygon):
            return multiPolygon.boundingRadius(from: center)

        case .featureCollection(let collection):
            return collection.boundingRadius(from: center)
        }
    }
}

// MARK: - Polygon

/// A GeoJSON Polygon with an outer ring and optional holes.
///
/// Coordinates are stored in GeoJSON format: `[ring][point][longitude, latitude]`.
/// The first ring is the outer boundary; subsequent rings are holes.
struct Polygon: Codable, Equatable {
    /// Coordinates array: `[ring][point][lng, lat]`
    let coordinates: [[[Double]]]

    /// Checks if a coordinate is inside the polygon (accounting for holes).
    /// - Parameter coordinate: The location to test
    /// - Returns: `true` if inside the outer ring and not inside any holes
    func contains(coordinate: CLLocationCoordinate2D) -> Bool {
        guard let outerRing = coordinates.first else { return false }

        // Convert to CLLocationCoordinate2D array (note: GeoJSON is [lng, lat])
        let points = outerRing.map { CLLocationCoordinate2D(latitude: $0[1], longitude: $0[0]) }
        guard pointInPolygon(coordinate, polygon: points) else { return false }

        // Check if inside any holes (subsequent rings exclude points)
        for i in 1..<coordinates.count {
            let holePoints = coordinates[i].map { CLLocationCoordinate2D(latitude: $0[1], longitude: $0[0]) }
            if pointInPolygon(coordinate, polygon: holePoints) {
                return false
            }
        }

        return true
    }

    /// Calculates the centroid of the outer ring.
    var centerCoordinate: CLLocationCoordinate2D? {
        guard let outerRing = coordinates.first, !outerRing.isEmpty else { return nil }

        var sumLat: Double = 0
        var sumLng: Double = 0

        for point in outerRing {
            sumLng += point[0]
            sumLat += point[1]
        }

        return CLLocationCoordinate2D(
            latitude: sumLat / Double(outerRing.count),
            longitude: sumLng / Double(outerRing.count)
        )
    }

    /// Calculates the maximum distance from center to any vertex.
    /// - Parameter center: The center point to measure from
    /// - Returns: The bounding radius in meters
    func boundingRadius(from center: CLLocationCoordinate2D) -> CLLocationDistance {
        guard let outerRing = coordinates.first else { return 0 }

        let centerLocation = CLLocation(latitude: center.latitude, longitude: center.longitude)
        var maxDistance: CLLocationDistance = 0

        for point in outerRing {
            let pointLocation = CLLocation(latitude: point[1], longitude: point[0])
            let distance = centerLocation.distance(from: pointLocation)
            maxDistance = max(maxDistance, distance)
        }

        return maxDistance
    }

    /// Calculates the minimum distance from a coordinate to any edge of the outer ring.
    /// Uses point-to-line-segment distance for each polygon edge.
    /// Handles both closed rings (last vertex == first) and open rings by
    /// checking the closing edge when needed.
    /// - Parameter coordinate: The location to measure from
    /// - Returns: Distance in meters to the nearest edge
    func distanceToNearestEdge(from coordinate: CLLocationCoordinate2D) -> CLLocationDistance {
        guard let outerRing = coordinates.first, outerRing.count >= 3 else {
            return .greatestFiniteMagnitude
        }

        let pointLocation = CLLocation(latitude: coordinate.latitude, longitude: coordinate.longitude)
        var minDistance: CLLocationDistance = .greatestFiniteMagnitude

        for i in 0..<(outerRing.count - 1) {
            let a = CLLocation(latitude: outerRing[i][1], longitude: outerRing[i][0])
            let b = CLLocation(latitude: outerRing[i + 1][1], longitude: outerRing[i + 1][0])
            let dist = pointToSegmentDistance(point: pointLocation, segA: a, segB: b)
            minDistance = min(minDistance, dist)
        }

        // Handle open rings: if last vertex != first, check the closing edge
        let first = outerRing[0]
        let last = outerRing[outerRing.count - 1]
        if first[0] != last[0] || first[1] != last[1] {
            let a = CLLocation(latitude: last[1], longitude: last[0])
            let b = CLLocation(latitude: first[1], longitude: first[0])
            let dist = pointToSegmentDistance(point: pointLocation, segA: a, segB: b)
            minDistance = min(minDistance, dist)
        }

        return minDistance
    }
}

// MARK: - MultiPolygon

/// A GeoJSON MultiPolygon containing multiple separate polygon areas.
///
/// Useful for campuses with disconnected buildings or multiple locations.
struct MultiPolygon: Codable, Equatable {
    /// Coordinates array: `[polygon][ring][point][lng, lat]`
    let coordinates: [[[[Double]]]]

    /// Checks if a coordinate is inside any of the polygons.
    func contains(coordinate: CLLocationCoordinate2D) -> Bool {
        for polygonCoords in coordinates {
            let polygon = Polygon(coordinates: polygonCoords)
            if polygon.contains(coordinate: coordinate) {
                return true
            }
        }
        return false
    }

    /// Returns the average center across all polygons.
    ///
    /// For multi-building campuses, averaging all polygon centers produces
    /// a centroid that represents the entire campus rather than just the first polygon.
    var centerCoordinate: CLLocationCoordinate2D? {
        let allCenters = coordinates.compactMap { Polygon(coordinates: $0).centerCoordinate }
        guard !allCenters.isEmpty else { return nil }
        let avgLat = allCenters.map(\.latitude).reduce(0, +) / Double(allCenters.count)
        let avgLng = allCenters.map(\.longitude).reduce(0, +) / Double(allCenters.count)
        return CLLocationCoordinate2D(latitude: avgLat, longitude: avgLng)
    }

    /// Returns the maximum bounding radius across all polygons.
    func boundingRadius(from center: CLLocationCoordinate2D) -> CLLocationDistance {
        var maxRadius: CLLocationDistance = 0
        for polygonCoords in coordinates {
            let polygon = Polygon(coordinates: polygonCoords)
            let radius = polygon.boundingRadius(from: center)
            maxRadius = max(maxRadius, radius)
        }
        return maxRadius
    }
}

// MARK: - Feature

/// A GeoJSON Feature containing a geometry and optional properties.
struct Feature: Codable, Equatable {
    /// Feature type (always "Feature" for valid GeoJSON)
    let type: String

    /// The geometry contained in this feature
    let geometry: FeatureGeometry

    enum CodingKeys: String, CodingKey {
        case type
        case geometry
    }
}

// MARK: - FeatureGeometry

/// Geometry within a GeoJSON Feature.
///
/// Currently only Polygon geometries are supported for geofencing.
struct FeatureGeometry: Codable, Equatable {
    /// Geometry type (e.g., "Polygon")
    let type: String

    /// Polygon coordinates
    let coordinates: [[[Double]]]

    /// Converts to a Polygon if the type matches.
    /// - Returns: A Polygon instance, or nil if not a Polygon type
    func toPolygon() -> Polygon? {
        guard type == "Polygon" else { return nil }
        return Polygon(coordinates: coordinates)
    }
}

// MARK: - FeatureCollection

/// A GeoJSON FeatureCollection containing multiple features.
struct FeatureCollection: Codable, Equatable {
    /// Array of features in this collection
    let features: [Feature]

    /// Checks if a coordinate is inside any feature's polygon.
    func contains(coordinate: CLLocationCoordinate2D) -> Bool {
        for feature in features {
            if let polygon = feature.geometry.toPolygon(),
               polygon.contains(coordinate: coordinate) {
                return true
            }
        }
        return false
    }

    /// Returns the average center across all feature polygons.
    ///
    /// For feature collections with multiple buildings or areas, averaging
    /// all feature centers produces a representative centroid for the collection.
    var centerCoordinate: CLLocationCoordinate2D? {
        let allCenters = features.compactMap { $0.geometry.toPolygon()?.centerCoordinate }
        guard !allCenters.isEmpty else { return nil }
        let avgLat = allCenters.map(\.latitude).reduce(0, +) / Double(allCenters.count)
        let avgLng = allCenters.map(\.longitude).reduce(0, +) / Double(allCenters.count)
        return CLLocationCoordinate2D(latitude: avgLat, longitude: avgLng)
    }

    /// Returns the maximum bounding radius across all features.
    func boundingRadius(from center: CLLocationCoordinate2D) -> CLLocationDistance {
        var maxRadius: CLLocationDistance = 0
        for feature in features {
            if let polygon = feature.geometry.toPolygon() {
                let radius = polygon.boundingRadius(from: center)
                maxRadius = max(maxRadius, radius)
            }
        }
        return maxRadius
    }
}

// MARK: - Point-in-Polygon Algorithm

/// Ray casting algorithm for point-in-polygon test.
///
/// Casts a ray from the test point to infinity and counts how many
/// polygon edges it crosses. An odd count means the point is inside.
///
/// - Parameters:
///   - point: The coordinate to test
///   - polygon: Array of polygon vertices
/// - Returns: `true` if the point is inside the polygon
private func pointInPolygon(_ point: CLLocationCoordinate2D, polygon: [CLLocationCoordinate2D]) -> Bool {
    guard polygon.count >= 3 else { return false }

    var inside = false
    var j = polygon.count - 1

    for i in 0..<polygon.count {
        let xi = polygon[i].longitude
        let yi = polygon[i].latitude
        let xj = polygon[j].longitude
        let yj = polygon[j].latitude

        let intersect = ((yi > point.latitude) != (yj > point.latitude)) &&
                        (point.longitude < (xj - xi) * (point.latitude - yi) / (yj - yi) + xi)

        if intersect {
            inside = !inside
        }

        j = i
    }

    return inside
}

// MARK: - Point-to-Segment Distance

/// Calculates the shortest distance from a point to a line segment.
///
/// Uses an equirectangular projection to correct for longitude compression
/// at non-equatorial latitudes. Raw lat/lng degrees have different real-world
/// lengths — longitude degrees shrink by `cos(latitude)` — so the projection
/// parameter `t` is computed in approximate meter-space. The final distance
/// is computed via `CLLocation.distance(from:)` (Haversine), which is accurate.
///
/// - Parameters:
///   - point: The point to measure from
///   - segA: First endpoint of the segment
///   - segB: Second endpoint of the segment
/// - Returns: Distance in meters
private func pointToSegmentDistance(point: CLLocation, segA: CLLocation, segB: CLLocation) -> CLLocationDistance {
    let ax = segA.coordinate.longitude, ay = segA.coordinate.latitude
    let bx = segB.coordinate.longitude, by = segB.coordinate.latitude
    let px = point.coordinate.longitude, py = point.coordinate.latitude

    // Equirectangular correction: scale longitude deltas by cos(meanLatitude)
    // so the projection is computed in approximate meter-space.
    let meanLat = (ay + by) / 2.0
    let cosLat = cos(meanLat * .pi / 180.0)

    let dx = (bx - ax) * cosLat, dy = by - ay
    let lengthSquared = dx * dx + dy * dy

    // Degenerate segment (A == B)
    guard lengthSquared > 0 else {
        return point.distance(from: segA)
    }

    // Project point onto line in corrected space, clamped to [0, 1]
    let t = max(0, min(1, (((px - ax) * cosLat) * dx + (py - ay) * dy) / lengthSquared))

    // Interpolate back in raw degree-space for the closest point
    let closestLng = ax + t * (bx - ax)
    let closestLat = ay + t * (by - ay)
    let closestPoint = CLLocation(latitude: closestLat, longitude: closestLng)

    return point.distance(from: closestPoint)
}
