/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file GeofenceManager.swift
 * @description Manages geofence monitoring for on/off campus detection.
 * @module Core/Services/Compliance
 */

import Foundation
import CoreLocation
import Combine
import FamilyControls
import UserNotifications

// MARK: - GeofenceManager

/// Manages geofence monitoring for on/off campus detection.
///
/// Uses GeoJSON polygon data from the backend to determine if the device
/// is inside or outside the school's campus boundary.
///
/// ## Privacy
/// **CRITICAL**: Location data NEVER leaves the device. All point-in-polygon
/// checks are performed locally. The backend receives only an on/off campus
/// boolean — no GPS coordinates are transmitted.
///
/// ## Battery Optimization
/// - Only monitors during school hours (6 AM to end + 30 min buffer)
/// - GPS runs in short 15-second bursts only (verifying tier), then stops
/// - Uses `significantLocationChanges` for low-power wake events (survives force-quit)
/// - Region monitoring (tripwires + bounding circle) provides zero-battery campus detection
/// - Automatically stops outside monitoring window
///
/// ## Authorization
/// Requires "Always" location permission for background monitoring.
/// "When In Use" works for foreground-only checks.

/// Location accuracy tier for battery optimization.
/// GeofenceManager transitions between tiers based on campus proximity.
enum LocationTier: String {
    /// No continuous updates. Region monitoring only.
    case idle
    /// Brief high-accuracy burst to get a precise polygon fix (~15 seconds).
    case verifying
    /// Student confirmed deep inside campus or off-campus. No continuous updates.
    /// Relies on region monitoring for subsequent wake events.
    case settled
}

@MainActor
class GeofenceManager: NSObject, ObservableObject {

    /// Shared singleton instance.
    static let shared = GeofenceManager()

    // MARK: - Published State

    /// Whether the device is currently inside the school's geofence.
    /// `nil` means location hasn't been determined yet or geofence isn't configured.
    @Published private(set) var isOnCampus: Bool? = nil

    /// Timestamp of the last geofence status check.
    @Published private(set) var lastCheckTime: Date?

    /// Whether a geofence boundary is configured for this school.
    @Published private(set) var isGeofenceConfigured: Bool = false

    /// Current monitoring status.
    @Published private(set) var monitoringStatus: GeofenceMonitoringStatus = .idle

    // MARK: - Private Properties

    private let locationManager = CLLocationManager()
    private var geoBoundary: GeoJSONGeometry?
    private var cancellables = Set<AnyCancellable>()

    /// Timestamp when location monitoring started. Used to suppress rapid heartbeats
    /// from the initial location fix burst.
    private var monitoringStartTime: Date?

    // MARK: - Tiered Location State

    /// Current location accuracy tier.
    private(set) var currentTier: LocationTier = .idle

    /// Timer that ends the Verifying state after the burst duration.
    private var verifyingTimer: Timer?

    /// Timestamp of the last completed verification. Used to skip redundant
    /// GPS bursts when `startMonitoring()` is called multiple times in quick succession
    /// (e.g., policy syncs triggering `updateGeoBoundary()`).
    private var lastVerificationTime: Date?

    /// Minimum interval between verification bursts (seconds).
    /// Prevents policy syncs from restarting GPS unnecessarily.
    private let verificationCooldown: TimeInterval = 120.0

    /// Duration of the high-accuracy GPS burst (seconds).
    /// Modern GPS gets a fix in 5-10s; 15s is plenty for polygon determination.
    private let verifyingBurstDuration: TimeInterval = 15.0

    /// When true, the next startMonitoring() call defers the GPS burst by 20 seconds.
    /// Set after setup completes so the burst doesn't overlap with daemon scheduling.
    /// Region monitoring (zero battery) starts immediately regardless.
    var deferNextGPSBurst: Bool = true

    // MARK: - Hysteresis (Rubber-Banding Prevention)

    /// Number of consecutive off-campus polygon readings.
    private var offCampusConsecutiveCount: Int = 0

    /// Timestamp of the last off-campus reading (for spacing requirement).
    private var lastOffCampusReadingTime: Date?

    /// Required consecutive off-campus readings before transitioning.
    private let offCampusRequiredCount: Int = 3

    /// Minimum time between off-campus readings (seconds).
    private let offCampusReadingSpacing: TimeInterval = 2.0

    /// Ignore locations with accuracy worse than this (meters).
    /// 50m ensures we only act on reasonably accurate readings.
    private let accuracyThreshold: CLLocationAccuracy = 50.0

    /// Minimum movement to trigger a new check (meters).
    /// 10m provides responsive geofence detection for various campus sizes.
    private let distanceFilter: CLLocationDistance = 10.0

    /// Start monitoring this early to catch zero period students.
    private let monitoringStartHour: Int = 6

    /// Buffer after school ends before stopping monitoring (minutes).
    private let postSchoolBuffer: Int = 30

    /// Identifier prefix for CLCircularRegions used as tripwires.
    /// Region monitoring can wake a terminated app, unlike continuous location updates.
    private let regionIdentifierPrefix = "Pawse.Campus."

    /// Minimum radius for circular region (meters).
    /// iOS requires at least 100m for reliable region monitoring.
    /// Below this threshold, region events become inconsistent.
    private let minimumRegionRadius: CLLocationDistance = 100.0

    /// Maximum radius for tripwire circles (meters).
    /// Circles larger than this don't provide enough crossing opportunities.
    private let maximumTripwireRadius: CLLocationDistance = 250.0

    /// iOS allows 20 total monitored regions per app.
    /// We use 19 for tripwires + 1 for the bounding circle.
    private let maxTripwireSlots: Int = 19

    /// Tracks previous location authorization status to detect downgrades.
    /// Used to detect when user changes from "Always" to "When In Use" or less.
    private var previousAuthorizationStatus: CLAuthorizationStatus?

    // MARK: - Tripwire Configuration

    /// Configuration for dynamically-sized tripwires.
    private struct TripwireConfig {
        let radius: CLLocationDistance
        let spacing: CLLocationDistance
    }

    /// Calculates optimal tripwire configuration based on campus size.
    ///
    /// Scales tripwire size dynamically:
    /// - Small campuses → smaller, tightly-packed tripwires (more crossings per area)
    /// - Large campuses → larger, more spread out tripwires (covers the area)
    ///
    /// Always aims to use all 19 available slots. For very small campuses where
    /// the ideal radius falls below iOS's 100m minimum, we use the minimum radius
    /// which naturally results in fewer tripwires (acceptable for small areas).
    ///
    /// - Parameter boundingRadius: The radius of the campus bounding circle (meters).
    /// - Returns: Optimal radius and spacing for tripwire circles.
    private func calculateTripwireConfig(boundingRadius: CLLocationDistance) -> TripwireConfig {
        // For a circular area, spacing to fit N points evenly:
        // D = R * sqrt(π / N)
        // We want 19 tripwires to use all available slots
        let idealSpacing = boundingRadius * sqrt(.pi / Double(maxTripwireSlots))

        // Radius = half the spacing (circles just touching = maximum boundary crossings)
        let idealRadius = idealSpacing / 2.0

        // Clamp to iOS reliability bounds
        let clampedRadius = min(max(idealRadius, minimumRegionRadius), maximumTripwireRadius)

        // Recalculate spacing based on clamped radius
        let finalSpacing = clampedRadius * 2.0

        print("[GeofenceManager] Tripwire config for \(Int(boundingRadius))m campus: radius=\(Int(clampedRadius))m, spacing=\(Int(finalSpacing))m")

        return TripwireConfig(radius: clampedRadius, spacing: finalSpacing)
    }

    // MARK: - Initialization

    private override init() {
        super.init()
        setupLocationManager()
        loadCachedState()
    }

    private func setupLocationManager() {
        // Seed previous status before setting delegate so we always have a baseline.
        // Without this, previousAuthorizationStatus stays nil if the delegate callback
        // is delayed or skipped, causing authorization downgrades to go undetected.
        previousAuthorizationStatus = locationManager.authorizationStatus
        locationManager.delegate = self
        locationManager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        locationManager.distanceFilter = distanceFilter
        locationManager.allowsBackgroundLocationUpdates = true
        // Removed: pausesLocationUpdatesAutomatically = false
        // Removed: showsBackgroundLocationIndicator = true
    }

    private func loadCachedState() {
        // Don't start any location services during onboarding — this prevents
        // the system location prompt from appearing before the app's own
        // location permission step.
        guard UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey) else {
            print("[GeofenceManager] Setup not complete — skipping cached state load")
            return
        }

        // Load cached on-campus status
        if let userDefaults = UserDefaults.appGroup {
            let cachedStatus = userDefaults.object(forKey: AppGroupConstants.isOnCampusKey) as? Bool
            isOnCampus = cachedStatus
        }

        // Load cached geofence boundary
        if let boundary = loadGeoBoundary() {
            geoBoundary = boundary
            isGeofenceConfigured = true

            DispatchQueue.main.async {
                self.startMonitoring()
                // Re-register circular region in case app was terminated
                // This ensures region monitoring persists across app launches
                self.registerCircularRegion(from: boundary)
            }
        }
    }

    // MARK: - Public Interface

    /// Updates the geofence boundary from policy response.
    ///
    /// - Parameter boundary: The GeoJSON geometry representing the school boundary.
    func updateGeoBoundary(_ boundary: GeoJSONGeometry?) {
        // Skip if boundary hasn't changed — avoids redundant GPS burst + region re-registration
        if boundary == geoBoundary {
            // Still ensure monitoring is active if a boundary is configured
            if boundary != nil && monitoringStatus != .monitoring && monitoringStatus != .monitoringForegroundOnly {
                startMonitoring()
            }
            return
        }

        geoBoundary = boundary
        isGeofenceConfigured = boundary != nil

        saveGeoBoundary(boundary)

        if let boundary = boundary {
            print("[GeofenceManager] Geofence updated. Starting monitoring...")
            startMonitoring()
            registerCircularRegion(from: boundary)
        } else {
            print("[GeofenceManager] No geofence configured. Stopping monitoring.")
            stopMonitoring()
            stopCircularRegionMonitoring()
            isOnCampus = nil
        }
    }

    // MARK: - Circular Region Monitoring (Tripwires)

    /// Registers CLCircularRegions as tripwires inside the campus boundary.
    ///
    /// Creates a grid of dynamically-sized circles inside the polygon. As the student
    /// moves around campus (class to class, lunch, etc.), they'll cross these circles
    /// and trigger wake events - even if the app was force-quit.
    ///
    /// Circle size scales with campus size:
    /// - Small campus (200m) → ~100m radius circles, tightly packed
    /// - Large campus (1km) → ~200m radius circles, spread out
    ///
    /// This is more effective than a single bounding circle because it provides
    /// multiple opportunities to detect Screen Time tampering throughout the day.
    ///
    /// - Parameter boundary: The GeoJSON geometry representing the school boundary.
    private func registerCircularRegion(from boundary: GeoJSONGeometry) {
        // Remove any existing regions first
        stopCircularRegionMonitoring()

        // Check if we can monitor regions
        guard CLLocationManager.isMonitoringAvailable(for: CLCircularRegion.self) else {
            print("[GeofenceManager] Region monitoring not available on this device")
            return
        }

        // Calculate dynamic tripwire configuration based on campus size
        guard let boundingRadius = boundary.boundingRadius else {
            print("[GeofenceManager] Cannot determine campus size - falling back to bounding circle")
            registerBoundingCircle(from: boundary)
            return
        }

        let config = calculateTripwireConfig(boundingRadius: boundingRadius)

        // Generate tripwire circles inside the polygon
        let tripwirePoints = generateTripwirePoints(for: boundary, config: config)

        if tripwirePoints.isEmpty {
            print("[GeofenceManager] No tripwire points generated - falling back to bounding circle")
            registerBoundingCircle(from: boundary)
            return
        }

        // Reserve 1 slot for the bounding circle (highest priority)
        let tripwireSlots = availableRegionSlots - 1
        guard tripwireSlots > 0 else {
            print("[GeofenceManager] No region slots available for tripwires (limit reached by external regions)")
            registerBoundingCircle(from: boundary)
            return
        }

        // Limit tripwires to available slots
        let registrablePoints = Array(tripwirePoints.prefix(tripwireSlots))

        // Register each tripwire circle with dynamic radius
        var registeredCount = 0
        for (index, point) in registrablePoints.enumerated() {
            let region = CLCircularRegion(
                center: point,
                radius: config.radius,
                identifier: "\(regionIdentifierPrefix)tripwire.\(index)"
            )

            region.notifyOnEntry = true
            region.notifyOnExit = true

            locationManager.startMonitoring(for: region)
            registeredCount += 1
        }

        // Also register a bounding circle for entry/exit detection
        registerBoundingCircle(from: boundary)

        print("[GeofenceManager] Registered \(registeredCount) tripwire circles (radius: \(Int(config.radius))m) + bounding circle (total monitored: \(locationManager.monitoredRegions.count)/20)")
    }

    /// Registers a bounding circle that encompasses the entire campus.
    ///
    /// Used to detect when the student arrives at or leaves school.
    /// The bounding circle has the highest priority — if the region limit is
    /// reached, tripwire regions are removed to make room.
    private func registerBoundingCircle(from boundary: GeoJSONGeometry) {
        guard let center = boundary.centerCoordinate,
              let radius = boundary.boundingRadius else {
            print("[GeofenceManager] Cannot create bounding circle - missing center or radius")
            return
        }

        // Ensure we have a slot for the bounding circle (highest priority)
        let currentCount = locationManager.monitoredRegions.count
        if currentCount >= 20 {
            // Remove tripwire regions to make room — bounding circle is critical
            print("[GeofenceManager] Region limit reached (\(currentCount)/20) - evicting tripwire to make room for bounding circle")
            removeOldestTripwireRegion()
        }

        let effectiveRadius = max(radius, minimumRegionRadius)
        let clampedRadius = min(effectiveRadius, 5000.0)

        let region = CLCircularRegion(
            center: center,
            radius: clampedRadius,
            identifier: "\(regionIdentifierPrefix)boundary"
        )

        region.notifyOnEntry = true
        region.notifyOnExit = true

        locationManager.startMonitoring(for: region)
        print("[GeofenceManager] Registered bounding circle: center=(\(center.latitude), \(center.longitude)), radius=\(clampedRadius)m (total: \(locationManager.monitoredRegions.count)/20)")
    }

    /// Generates a grid of tripwire points inside the polygon.
    ///
    /// Creates points at regular intervals (based on config.spacing) that fall
    /// inside the campus boundary. Uses all available slots (19) for maximum
    /// crossing opportunities.
    ///
    /// Circle centers are inset by the tripwire radius to ensure the entire
    /// circle stays within the campus boundary (no overlap outside).
    ///
    /// - Parameters:
    ///   - boundary: The polygon to fill with tripwire points.
    ///   - config: Dynamic configuration with spacing based on campus size.
    /// - Returns: Array of coordinates for tripwire circle centers.
    private func generateTripwirePoints(for boundary: GeoJSONGeometry, config: TripwireConfig) -> [CLLocationCoordinate2D] {
        guard let center = boundary.centerCoordinate,
              let boundingRadius = boundary.boundingRadius else {
            return []
        }

        // Shrink the search area by tripwire radius so circles don't extend outside
        let safeRadius = boundingRadius - config.radius
        guard safeRadius > 0 else {
            // Campus is too small for any tripwires - bounding circle will suffice
            print("[GeofenceManager] Campus too small for interior tripwires (radius \(Int(boundingRadius))m < tripwire \(Int(config.radius))m)")
            return []
        }

        var points: [CLLocationCoordinate2D] = []

        // Convert spacing to approximate degrees (rough conversion)
        // 1 degree latitude ≈ 111km, 1 degree longitude varies by latitude
        let latSpacing = config.spacing / 111_000.0
        let lonSpacing = config.spacing / (111_000.0 * cos(center.latitude * .pi / 180))

        // Calculate grid bounds based on safe radius (inset by tripwire radius)
        let latRange = safeRadius / 111_000.0
        let lonRange = safeRadius / (111_000.0 * cos(center.latitude * .pi / 180))

        // Generate grid points
        var lat = center.latitude - latRange
        while lat <= center.latitude + latRange {
            var lon = center.longitude - lonRange
            while lon <= center.longitude + lonRange {
                let point = CLLocationCoordinate2D(latitude: lat, longitude: lon)

                // Only include points inside the polygon (double-check for irregular shapes)
                // The inset grid ensures circles don't overlap outside, but polygon
                // may have concave areas where grid points still fall outside
                if boundary.contains(coordinate: point) {
                    points.append(point)
                }

                lon += lonSpacing
            }
            lat += latSpacing
        }

        // Limit to maxTripwireSlots (reserve 1 for bounding circle)
        let maxPoints = maxTripwireSlots
        if points.count > maxPoints {
            // Evenly sample to reduce count while maintaining coverage
            let stride = points.count / maxPoints
            points = points.enumerated().compactMap { index, point in
                index % stride == 0 ? point : nil
            }
            if points.count > maxPoints {
                points = Array(points.prefix(maxPoints))
            }
        }

        print("[GeofenceManager] Generated \(points.count) tripwire points inside polygon (spacing: \(Int(config.spacing))m)")
        return points
    }

    /// Stops monitoring all campus-related regions.
    ///
    /// Removes ALL regions with the Pawse identifier prefix, including stale
    /// regions from prior app sessions. This prevents region buildup across
    /// launches that could push past the iOS 20-region limit.
    private func stopCircularRegionMonitoring() {
        var stoppedCount = 0
        for region in locationManager.monitoredRegions {
            if region.identifier.hasPrefix(regionIdentifierPrefix) {
                locationManager.stopMonitoring(for: region)
                stoppedCount += 1
            }
        }
        if stoppedCount > 0 {
            print("[GeofenceManager] Stopped monitoring \(stoppedCount) region(s)")
        }
    }

    /// Number of monitored regions NOT owned by Pawse (registered by other frameworks).
    ///
    /// Used to calculate available region slots. iOS enforces a hard limit of
    /// 20 monitored regions per app across all frameworks.
    private var nonPawseRegionCount: Int {
        locationManager.monitoredRegions.filter { !$0.identifier.hasPrefix(regionIdentifierPrefix) }.count
    }

    /// Maximum number of regions Pawse can register, accounting for regions
    /// owned by other frameworks.
    ///
    /// iOS allows 20 total regions per app. We subtract any non-Pawse regions
    /// and reserve 1 slot for the bounding circle (highest priority).
    private var availableRegionSlots: Int {
        let iosLimit = 20
        let externalCount = nonPawseRegionCount
        let available = iosLimit - externalCount
        return max(available, 0)
    }

    /// Removes the least-important Pawse tripwire region to free a slot.
    ///
    /// Tripwire regions are expendable — the bounding circle (`.boundary` suffix)
    /// is never removed because it provides the critical campus entry/exit detection.
    ///
    /// - Returns: `true` if a region was removed, `false` if no expendable regions exist.
    @discardableResult
    private func removeOldestTripwireRegion() -> Bool {
        // Find tripwire regions (NOT the bounding circle)
        let tripwires = locationManager.monitoredRegions.filter {
            $0.identifier.hasPrefix(regionIdentifierPrefix) && !$0.identifier.hasSuffix(".boundary")
        }

        guard let victim = tripwires.first else {
            print("[GeofenceManager] No expendable tripwire regions to remove")
            return false
        }

        locationManager.stopMonitoring(for: victim)
        print("[GeofenceManager] Removed tripwire region '\(victim.identifier)' to free slot")
        return true
    }

    /// Starts location monitoring for geofence checks.
    ///
    /// Activates significant location changes (survives force-quit, very low battery)
    /// and initiates a GPS verification burst for an initial polygon check.
    /// The verification burst respects a cooldown to avoid redundant GPS usage.
    func startMonitoring() {
        guard isGeofenceConfigured else {
            print("[GeofenceManager] Cannot start - no geofence configured")
            monitoringStatus = .noGeofence
            return
        }

        guard isWithinMonitoringWindow() else {
            print("[GeofenceManager] Outside monitoring window - skipping to save battery")
            monitoringStatus = .idle
            currentTier = .idle
            locationManager.stopMonitoringSignificantLocationChanges()
            isOnCampus = nil
            return
        }

        let authStatus = locationManager.authorizationStatus

        switch authStatus {
        case .authorizedAlways:
            monitoringStatus = .monitoring
            locationManager.startMonitoringSignificantLocationChanges()
            // Defer GPS burst on initial startup to avoid overlapping with daemon work.
            // Region monitoring (hardware-accelerated, zero battery) starts immediately.
            // The GPS burst runs 20 seconds later when the device has settled.
            if deferNextGPSBurst {
                deferNextGPSBurst = false
                DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
                    self?.transitionToVerifying()
                }
            } else {
                transitionToVerifying()
            }
            print("[GeofenceManager] Started monitoring (always authorization, significant changes active)")

        case .authorizedWhenInUse:
            monitoringStatus = .monitoringForegroundOnly
            locationManager.startMonitoringSignificantLocationChanges()
            if deferNextGPSBurst {
                deferNextGPSBurst = false
                DispatchQueue.main.asyncAfter(deadline: .now() + 20) { [weak self] in
                    self?.transitionToVerifying()
                }
            } else {
                transitionToVerifying()
            }
            print("[GeofenceManager] Started monitoring (when-in-use only, significant changes active)")

        case .denied, .restricted:
            monitoringStatus = .unauthorized
            currentTier = .idle
            print("[GeofenceManager] Location permission denied or restricted")

        case .notDetermined:
            monitoringStatus = .unauthorized
            currentTier = .idle
            print("[GeofenceManager] Location permission not yet requested")

        @unknown default:
            monitoringStatus = .unauthorized
            currentTier = .idle
            print("[GeofenceManager] Unknown authorization status")
        }
    }

    /// Stops location monitoring.
    ///
    /// Stops both continuous GPS and significant location changes.
    /// Does NOT stop circular region monitoring, which should persist
    /// to wake the app when entering/exiting school. Use `stopCircularRegionMonitoring()`
    /// to stop region monitoring (e.g., when geofence is removed).
    func stopMonitoring() {
        locationManager.stopUpdatingLocation()
        locationManager.stopMonitoringSignificantLocationChanges()
        verifyingTimer?.invalidate()
        verifyingTimer = nil
        currentTier = .idle
        offCampusConsecutiveCount = 0
        lastOffCampusReadingTime = nil
        monitoringStatus = .idle
        print("[GeofenceManager] Stopped location monitoring (region monitoring still active)")
    }

    // MARK: - Tier Transitions

    /// Transitions to the Verifying tier for a brief high-accuracy GPS burst.
    ///
    /// Includes a cooldown guard: if a verification completed within the last
    /// `verificationCooldown` seconds, the burst is skipped to avoid unnecessary
    /// GPS usage from repeated `startMonitoring()` calls (e.g., policy syncs).
    ///
    /// - Parameter force: If `true`, bypasses the cooldown (used for boundary region events).
    private func transitionToVerifying(force: Bool = false) {
        guard currentTier != .verifying else { return }

        // Skip if we verified recently (unless forced by a boundary region event)
        if !force, let lastVerification = lastVerificationTime,
           Date().timeIntervalSince(lastVerification) < verificationCooldown {
            print("[GeofenceManager] Skipping verification — last completed \(Int(Date().timeIntervalSince(lastVerification)))s ago (cooldown: \(Int(verificationCooldown))s)")
            return
        }

        let previousTier = currentTier
        currentTier = .verifying

        locationManager.desiredAccuracy = kCLLocationAccuracyBest
        locationManager.distanceFilter = 5.0

        if previousTier == .idle || previousTier == .settled {
            monitoringStartTime = Date()
            locationManager.startUpdatingLocation()
        }

        // Auto-transition to settled after the burst duration
        verifyingTimer?.invalidate()
        verifyingTimer = Timer.scheduledTimer(withTimeInterval: verifyingBurstDuration, repeats: false) { [weak self] _ in
            Task { @MainActor in
                self?.resolveVerifyingState()
            }
        }

        print("[GeofenceManager] Tier → verifying (from \(previousTier.rawValue), force: \(force))")
    }

    /// Transitions to the Settled tier — stops continuous updates.
    ///
    /// In this tier, GPS is completely off. The app relies on region monitoring
    /// (tripwires + bounding circle) and significant location changes for wake events.
    private func transitionToSettled() {
        currentTier = .settled
        lastVerificationTime = Date()
        verifyingTimer?.invalidate()
        verifyingTimer = nil

        locationManager.stopUpdatingLocation()
        locationManager.desiredAccuracy = kCLLocationAccuracyHundredMeters

        // If off-campus, stop SLC to save battery. The bounding circle region monitor
        // is hardware-accelerated (zero battery) and will fire didEnterRegion when the
        // student returns to campus. SLC is only needed while on-campus to provide
        // wake events for Screen Time checks via tripwire crossings.
        if isOnCampus == false {
            locationManager.stopMonitoringSignificantLocationChanges()
            print("[GeofenceManager] Tier → settled (GPS + SLC off — off-campus, relying on bounding circle for re-entry)")
        } else {
            print("[GeofenceManager] Tier → settled (GPS off, SLC + region monitoring active)")
        }
    }

    /// Called when the verifying GPS burst timer expires.
    /// Always transitions to settled — no more indefinite GPS tiers.
    private func resolveVerifyingState() {
        guard currentTier == .verifying else { return }
        transitionToSettled()
    }

    /// Requests "Always" location permission (call during onboarding).
    func requestAlwaysAuthorization() {
        locationManager.requestAlwaysAuthorization()
    }

    /// Forces an immediate location check.
    func checkLocationNow() {
        guard isGeofenceConfigured else { return }
        locationManager.requestLocation()
    }

    /// Tests if a coordinate is on campus (for debugging).
    ///
    /// - Parameter coordinate: The coordinate to test.
    /// - Returns: `true` if on campus, `false` if off, `nil` if no boundary configured.
    func isCoordinateOnCampus(_ coordinate: CLLocationCoordinate2D) -> Bool? {
        guard let boundary = geoBoundary else { return nil }
        return boundary.contains(coordinate: coordinate)
    }

    // MARK: - Private Methods

    private func processLocationUpdate(_ location: CLLocation) {
        if !isWithinMonitoringWindow() {
            print("[GeofenceManager] Exited monitoring window - stopping")
            stopMonitoring()
            currentTier = .idle
            isOnCampus = nil
            return
        }

        guard location.horizontalAccuracy > 0 &&
              location.horizontalAccuracy <= accuracyThreshold else {
            print("[GeofenceManager] Ignoring inaccurate location (accuracy: \(location.horizontalAccuracy)m)")
            return
        }

        guard let boundary = geoBoundary else {
            print("[GeofenceManager] No geofence to check against")
            return
        }

        let wasOnCampus = isOnCampus
        let nowOnCampus = boundary.contains(coordinate: location.coordinate)

        // Hysteresis: resist on→off transitions to prevent rubber-banding
        if wasOnCampus == true && !nowOnCampus {
            let now = Date()
            if let lastReading = lastOffCampusReadingTime,
               now.timeIntervalSince(lastReading) < offCampusReadingSpacing {
                return
            }
            lastOffCampusReadingTime = now
            offCampusConsecutiveCount += 1

            if offCampusConsecutiveCount < offCampusRequiredCount {
                print("[GeofenceManager] Off-campus reading \(offCampusConsecutiveCount)/\(offCampusRequiredCount) — holding on-campus")
                return
            }
            print("[GeofenceManager] Off-campus confirmed after \(offCampusRequiredCount) consecutive readings")
            offCampusConsecutiveCount = 0
            lastOffCampusReadingTime = nil
        } else if nowOnCampus {
            offCampusConsecutiveCount = 0
            lastOffCampusReadingTime = nil
        }

        isOnCampus = nowOnCampus
        lastCheckTime = Date()
        saveCampusStatus(nowOnCampus)
        print("[GeofenceManager] isOnCampus = \(nowOnCampus)")

        // During verifying burst, the polygon check above has updated isOnCampus.
        // The burst timer will transition to settled when it expires — no need to
        // manually transition here. This keeps the burst running its full duration
        // for the most accurate determination.

        if wasOnCampus != nowOnCampus {
            handleGeofenceTransition(wasOnCampus: wasOnCampus, nowOnCampus: nowOnCampus)
        }
    }

    private func handleGeofenceTransition(wasOnCampus: Bool?, nowOnCampus: Bool) {
        if nowOnCampus {
            print("[GeofenceManager] ENTERED campus geofence")
        } else {
            print("[GeofenceManager] EXITED campus geofence")
        }

        // Only send notification for actual transitions (not initial determination)
        // When wasOnCampus is nil, this is the first location fix - not a "transition"
        if wasOnCampus != nil {
            sendGeofenceNotification(enteredCampus: nowOnCampus)
        } else {
            print("[GeofenceManager] Initial location determination - skipping notification")
        }

        // Notify UI of geofence status change
        NotificationCenter.default.post(
            name: .geofenceStatusChanged,
            object: nil,
            userInfo: ["isOnCampus": nowOnCampus]
        )

        // Only trigger policy re-evaluation for actual transitions, not initial determination.
        // The initial sync is already running via DashboardViewModel.forceFullSync().
        if wasOnCampus != nil {
            Task {
                NotificationCenter.default.post(name: .forcePolicySync, object: nil)
            }
        }
    }

    /// Sends a local notification when geofence status changes.
    ///
    /// - Parameter enteredCampus: `true` if entering campus, `false` if leaving.
    private func sendGeofenceNotification(enteredCampus: Bool) {
        let content = UNMutableNotificationContent()

        if enteredCampus {
            content.title = "Back on Campus"
            content.body = "📝 Welcome back! Ready to get to work?"
            content.sound = .default
        } else {
            content.title = "Off Campus"
            content.body = "👋 Looks like you left campus. Stay safe!"
            content.sound = .default
        }

        // Use a unique identifier so we can replace previous geofence notifications
        let request = UNNotificationRequest(
            identifier: "geofence-status-\(enteredCampus ? "enter" : "exit")",
            content: content,
            trigger: nil // Deliver immediately
        )

        UNUserNotificationCenter.current().add(request) { error in
            if let error = error {
                print("[GeofenceManager] Failed to send notification: \(error.localizedDescription)")
            } else {
                print("[GeofenceManager] Sent geofence notification: \(enteredCampus ? "entered" : "exited") campus")
            }
        }
    }

    // MARK: - Screen Time Authorization Check

    /// Tracks when we last posted a revoked notification, to debounce.
    private var lastRevokedNotificationTime: Date?

    /// Checks Screen Time authorization status on location updates.
    ///
    /// This provides near-real-time detection of Screen Time being disabled,
    /// even when the app is backgrounded. Since location updates fire when
    /// the student moves (~50m), we can catch permission revocation quickly.
    ///
    /// Includes debounce (minimum 5s between notifications) and a double-check
    /// to avoid false positives from transient AuthorizationCenter states.
    ///
    /// Only runs if setup is complete to avoid false positives during onboarding.
    private func checkScreenTimeAuthorization() {
        // Only check if setup is complete
        guard UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey) else {
            return
        }

        let status = AuthorizationCenter.shared.authorizationStatus
        if status != .approved {
            // Debounce: don't fire more than once every 5 seconds
            if let lastTime = lastRevokedNotificationTime,
               Date().timeIntervalSince(lastTime) < 5.0 {
                return
            }

            // Double-check after a brief delay to filter transient states
            Task {
                try? await Task.sleep(nanoseconds: 500_000_000) // 500ms
                let recheckedStatus = AuthorizationCenter.shared.authorizationStatus
                if recheckedStatus != .approved {
                    print("[GeofenceManager] Screen Time not approved after recheck (status: \(recheckedStatus)) - triggering escalation")
                    await MainActor.run {
                        self.lastRevokedNotificationTime = Date()
                    }
                    NotificationCenter.default.post(
                        name: .screenTimePermissionRevoked,
                        object: nil,
                        userInfo: ["source": "location_callback"]
                    )
                } else {
                    print("[GeofenceManager] Screen Time status was transient false alarm - now approved")
                }
            }
        }
    }

    /// Checks Screen Time status and sends a local notification if disabled.
    ///
    /// This is called when region monitoring wakes the app (even from terminated state).
    /// Since the app may have been force-quit, we can't rely on the normal escalation
    /// system. Instead, we send a local notification directly.
    ///
    /// - Parameter reason: A description of what triggered this check (for logging).
    private func checkScreenTimeAndNotifyIfNeeded(reason: String) {
        // Only check if setup is complete
        guard UserDefaults.standard.bool(forKey: AppGroupConstants.setupCompletedKey) else {
            print("[GeofenceManager] Skipping Screen Time check - setup not complete")
            return
        }

        let status = AuthorizationCenter.shared.authorizationStatus

        if status != .approved {
            print("[GeofenceManager] Screen Time not approved when \(reason) - sending local notification")

            // Send local notification since the app may have been terminated
            // and the normal escalation system wouldn't have been running
            let content = UNMutableNotificationContent()
            content.title = "Pawse Needs Attention"
            content.body = "App shields are disabled. Please open the app to re-enable them."
            content.sound = .default
            content.interruptionLevel = .timeSensitive

            let request = UNNotificationRequest(
                identifier: "screentime-region-alert-\(Date().timeIntervalSince1970)",
                content: content,
                trigger: nil
            )

            UNUserNotificationCenter.current().add(request) { error in
                if let error = error {
                    print("[GeofenceManager] Failed to send Screen Time alert: \(error.localizedDescription)")
                } else {
                    print("[GeofenceManager] Sent Screen Time alert notification")
                }
            }

            // Also post to NotificationCenter in case the app is running
            NotificationCenter.default.post(
                name: .screenTimePermissionRevoked,
                object: nil,
                userInfo: ["source": "region_monitoring"]
            )
        } else {
            print("[GeofenceManager] Screen Time approved when \(reason) - all good")
        }
    }

    // MARK: - Monitoring Window

    /// Checks if current time is within the monitoring window.
    ///
    /// Returns `false` (skip monitoring) when:
    /// - Today is a no-school day (holiday, weekend, etc.) per the school calendar
    /// - No bell schedule periods exist for today
    /// - Current time is outside 6:00 AM to school_hours_end + 30 min buffer
    ///
    /// Falls back to time-window-only check if no cached schedule data is available
    /// (e.g., first launch before initial sync).
    private func isWithinMonitoringWindow() -> Bool {
        guard let userDefaults = UserDefaults.appGroup,
              let data = userDefaults.data(forKey: AppGroupConstants.schoolHoursKey),
              let schoolHours = try? JSONDecoder().decode(SchoolHours.self, from: data),
              let timezone = schoolHours.timezoneObject else {
            return false // Don't monitor until first sync populates school hours
        }

        // Check if today has any scheduled periods (skips weekends, holidays, etc.)
        if let response = PolicyEngine.loadScheduledPolicies() {
            let formatter = DateFormatter()
            formatter.dateFormat = "yyyy-MM-dd"
            formatter.timeZone = timezone
            let todayString = formatter.string(from: Date())

            // Only trust the cache if it's for today's date
            if response.date == todayString {
                if response.noSchool == true {
                    print("[GeofenceManager] No school today — skipping continuous monitoring")
                    return false
                }
                if response.scheduledPolicies.isEmpty {
                    print("[GeofenceManager] No periods scheduled today — skipping continuous monitoring")
                    return false
                }
            }
        }

        let now = Date()
        var calendar = Calendar.current
        calendar.timeZone = timezone

        let currentHour = calendar.component(.hour, from: now)
        let currentMinute = calendar.component(.minute, from: now)
        let currentTimeMinutes = currentHour * 60 + currentMinute

        let monitoringStartMinutes = monitoringStartHour * 60

        let endComponents = schoolHours.end.split(separator: ":").compactMap { Int($0) }
        guard endComponents.count == 2 else { return true }
        let schoolEndMinutes = endComponents[0] * 60 + endComponents[1]
        let monitoringEndMinutes = schoolEndMinutes + postSchoolBuffer

        return currentTimeMinutes >= monitoringStartMinutes && currentTimeMinutes <= monitoringEndMinutes
    }

    // MARK: - Persistence

    private func saveGeoBoundary(_ boundary: GeoJSONGeometry?) {
        guard let userDefaults = UserDefaults.appGroup else { return }

        if let boundary = boundary {
            if let data = try? JSONEncoder().encode(boundary) {
                userDefaults.set(data, forKey: AppGroupConstants.geoBoundaryKey)
            }
        } else {
            userDefaults.removeObject(forKey: AppGroupConstants.geoBoundaryKey)
        }
    }

    private func loadGeoBoundary() -> GeoJSONGeometry? {
        guard let userDefaults = UserDefaults.appGroup,
              let data = userDefaults.data(forKey: AppGroupConstants.geoBoundaryKey) else {
            return nil
        }
        return try? JSONDecoder().decode(GeoJSONGeometry.self, from: data)
    }

    private func saveCampusStatus(_ isOnCampus: Bool) {
        UserDefaults.appGroup?.set(isOnCampus, forKey: AppGroupConstants.isOnCampusKey)
    }
}

// MARK: - CLLocationManagerDelegate

extension GeofenceManager: CLLocationManagerDelegate {

    nonisolated func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard let location = locations.last else { return }

        Task { @MainActor in
            // Check Screen Time authorization on every location update
            // This catches permission revocation when student moves (e.g., bathroom trip)
            self.checkScreenTimeAuthorization()

            // Suppress heartbeats during initial location fix burst (first 10 seconds of monitoring).
            // The initial sync already reports compliance status via reportSetupComplete.
            let isStartupBurst = self.monitoringStartTime.map { Date().timeIntervalSince($0) < 10 } ?? false
            if !isStartupBurst {
                await HeartbeatScheduler.shared.sendHeartbeatIfNeeded(reason: "location_update")
            }

            self.processLocationUpdate(location)
        }
    }

    nonisolated func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        print("[GeofenceManager] Location error: \(error.localizedDescription)")

        Task { @MainActor in
            self.monitoringStatus = .error(error.localizedDescription)
        }
    }

    nonisolated func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        let status = manager.authorizationStatus

        Task { @MainActor in
            let previous = self.previousAuthorizationStatus
            print("[GeofenceManager] Authorization changed: \(status.rawValue) (previous: \(previous?.rawValue ?? -1))")

            // Detect downgrade from "Always" to something less
            // This is treated as a compliance violation similar to Screen Time revocation
            if previous == .authorizedAlways && status != .authorizedAlways {
                print("[GeofenceManager] Location permission DOWNGRADED from Always - triggering compliance escalation")
                NotificationCenter.default.post(
                    name: .locationPermissionDowngraded,
                    object: nil,
                    userInfo: ["previousStatus": previous?.rawValue ?? -1, "newStatus": status.rawValue]
                )
            }
            // Detect upgrade/restoration to "Always"
            else if previous != .authorizedAlways && status == .authorizedAlways && previous != nil {
                print("[GeofenceManager] Location permission RESTORED to Always")
                NotificationCenter.default.post(
                    name: .locationPermissionRestored,
                    object: nil
                )
            }

            // Update previous status for next comparison
            self.previousAuthorizationStatus = status

            switch status {
            case .authorizedAlways:
                self.startMonitoring()

            case .authorizedWhenInUse:
                // Limited functionality - can still monitor when app is in foreground
                // but geofence wake from terminated state won't work reliably
                self.startMonitoring()
                self.monitoringStatus = .monitoringForegroundOnly

            case .denied, .restricted:
                self.monitoringStatus = .permissionDenied
                self.stopMonitoring()

            case .notDetermined:
                self.monitoringStatus = .permissionRequired

            @unknown default:
                break
            }
        }
    }

    // MARK: - Region Monitoring Delegates

    /// Called when device enters a monitored region.
    ///
    /// This method can wake the app from terminated state, providing a
    /// critical opportunity to check Screen Time status and apply restrictions.
    ///
    /// Handles two types of regions:
    /// - Boundary region: Student arrived at school
    /// - Tripwire regions: Student moved within campus
    nonisolated func locationManager(_ manager: CLLocationManager, didEnterRegion region: CLRegion) {
        // Only handle our campus regions
        guard region.identifier.hasPrefix("Pawse.Campus.") else { return }

        let isBoundaryRegion = region.identifier.hasSuffix(".boundary")
        let regionType = isBoundaryRegion ? "boundary" : "tripwire"

        print("[GeofenceManager] REGION EVENT: Entered \(regionType) region '\(region.identifier)' (app may have been terminated)")

        Task { @MainActor in
            // Check Screen Time status on EVERY region event (tripwire + boundary).
            // This is the primary reason tripwires exist — they wake a terminated app
            // to check for Screen Time tampering. Zero GPS cost.
            let reason = isBoundaryRegion ? "arrived at school" : "moved on campus"
            self.checkScreenTimeAndNotifyIfNeeded(reason: reason)

            if isBoundaryRegion {
                // Boundary entry = arriving at school. Apply shields and start
                // a forced GPS verification for accurate polygon-based campus check.
                self.applyShieldsForOnCampus()
                self.transitionToVerifying(force: true)
            }
            // Tripwire events: Screen Time check only (already done above).
            // No GPS burst needed — the student is already inside the bounding circle.
        }
    }

    /// Applies shields when device is confirmed on-campus.
    ///
    /// Called by region monitoring when the device enters the school boundary.
    /// This triggers a full policy sync to apply appropriate restrictions,
    /// ensuring shields are applied even when the app was force-quit.
    private func applyShieldsForOnCampus() {
        // Update cached status
        isOnCampus = true
        saveCampusStatus(true)

        // Trigger policy sync and application
        Task {
            do {
                // Try full sync from backend (gets latest period info)
                _ = try await PolicySynchronizer.shared.performSync()
                print("[GeofenceManager] Applied shields for on-campus via full sync (region entry)")
            } catch {
                // Network sync failed - fall back to cached policies
                print("[GeofenceManager] Full sync failed: \(error.localizedDescription)")
                print("[GeofenceManager] Falling back to cached policies...")

                if let cachedPolicies = PolicyEngine.loadScheduledPolicies() {
                    await PolicyEngine.processScheduledPolicies(cachedPolicies)
                    print("[GeofenceManager] Applied shields from cached policies (region entry)")
                } else {
                    print("[GeofenceManager] No cached policies available - shields may not be applied")
                }
            }
        }

        // Notify UI if it happens to be active
        NotificationCenter.default.post(
            name: .geofenceStatusChanged,
            object: nil,
            userInfo: ["isOnCampus": true]
        )
    }

    /// Called when device exits a monitored region.
    ///
    /// This method can wake the app from terminated state.
    ///
    /// Handles two types of regions:
    /// - Boundary region: Student left school → clear shields
    /// - Tripwire regions: Student moved within campus → just check Screen Time
    nonisolated func locationManager(_ manager: CLLocationManager, didExitRegion region: CLRegion) {
        // Only handle our campus regions
        guard region.identifier.hasPrefix("Pawse.Campus.") else { return }

        let isBoundaryRegion = region.identifier.hasSuffix(".boundary")
        let regionType = isBoundaryRegion ? "boundary" : "tripwire"

        print("[GeofenceManager] REGION EVENT: Exited \(regionType) region '\(region.identifier)' (app may have been terminated)")

        Task { @MainActor in
            // Check Screen Time status on EVERY region event (tripwire + boundary).
            let reason = isBoundaryRegion ? "left school" : "moved on campus"
            self.checkScreenTimeAndNotifyIfNeeded(reason: reason)

            if isBoundaryRegion {
                // Exiting the bounding circle geometrically guarantees off-campus — the campus
                // polygon is fully contained within the bounding circle. No GPS burst needed.
                self.clearShieldsForOffCampus()

                // Stop SLC — bounding circle region monitor will fire didEnterRegion on return.
                self.locationManager.stopMonitoringSignificantLocationChanges()
                self.currentTier = .settled
                self.lastVerificationTime = Date()
                print("[GeofenceManager] Boundary exit — settled without GPS burst (bounding circle guarantees off-campus)")
            }
            // Tripwire events: Screen Time check only (already done above).
        }
    }

    /// Clears shields when device is confirmed off-campus.
    ///
    /// Called by region monitoring when the device exits the school boundary.
    /// This directly clears shields without relying on notification observers,
    /// ensuring shields drop even when the app was force-quit.
    private func clearShieldsForOffCampus() {
        // Update cached status first (PolicyEngine reads this)
        isOnCampus = false
        saveCampusStatus(false)

        // Clear all shields (since off-campus)
        PolicyEngine.clearAllShields()

        // Notify UI if it happens to be active
        NotificationCenter.default.post(
            name: .geofenceStatusChanged,
            object: nil,
            userInfo: ["isOnCampus": false]
        )

        print("[GeofenceManager] Cleared shields for off-campus (region exit)")
    }

    /// Called when region monitoring fails.
    ///
    /// Attempts recovery by removing stale regions and re-registering the failed one.
    /// If the error is a region limit issue, evicts expendable tripwire regions.
    /// If recovery fails, flags degraded geofence coverage.
    nonisolated func locationManager(_ manager: CLLocationManager, monitoringDidFailFor region: CLRegion?, withError error: Error) {
        let regionId = region?.identifier ?? "unknown"
        let clError = error as? CLError

        print("[GeofenceManager] Region monitoring FAILED for '\(regionId)': \(error.localizedDescription) (code: \(clError?.code.rawValue ?? -1))")

        Task { @MainActor in
            // Determine if this is a region limit or general monitoring failure
            let isLimitError = clError?.code == .regionMonitoringFailure

            if isLimitError {
                print("[GeofenceManager] Region limit likely exceeded (monitored: \(manager.monitoredRegions.count)/20) - attempting recovery")

                // Remove stale tripwire regions to free slots
                let freedSlot = self.removeOldestTripwireRegion()

                // Re-register the failed region if we freed a slot and the region is a CLCircularRegion
                if freedSlot, let circularRegion = region as? CLCircularRegion {
                    print("[GeofenceManager] Re-registering failed region '\(regionId)' after freeing slot")
                    manager.startMonitoring(for: circularRegion)
                } else if !freedSlot {
                    // Could not free a slot - geofence coverage is degraded
                    print("[GeofenceManager] WARNING: Cannot recover region '\(regionId)' - no expendable regions to remove")
                    self.monitoringStatus = .error("Region limit reached - geofence coverage degraded")

                    // Post notification so ComplianceEscalationManager can track degraded state
                    NotificationCenter.default.post(
                        name: .geofenceCoverageDegraded,
                        object: nil,
                        userInfo: ["failedRegion": regionId, "error": error.localizedDescription]
                    )
                }
            } else {
                // Non-limit error (e.g., monitoring not available, denied, etc.)
                // The bounding circle is critical — if it failed, try once more
                if let circularRegion = region as? CLCircularRegion,
                   circularRegion.identifier.hasSuffix(".boundary") {
                    print("[GeofenceManager] Bounding circle registration failed - retrying once")
                    manager.startMonitoring(for: circularRegion)
                } else {
                    print("[GeofenceManager] Non-critical region '\(regionId)' failed - not retrying")
                }
            }
        }
    }
}

// MARK: - GeofenceMonitoringStatus

/// Status of geofence monitoring.
enum GeofenceMonitoringStatus: Equatable {
    case idle
    case monitoring
    case monitoringForegroundOnly
    case noGeofence
    case permissionRequired
    case permissionDenied
    case unauthorized
    case error(String)

    /// Whether monitoring is currently active.
    var isMonitoring: Bool {
        switch self {
        case .monitoring, .monitoringForegroundOnly:
            return true
        default:
            return false
        }
    }

    /// Human-readable status description.
    var displayText: String {
        switch self {
        case .idle:
            return "Not monitoring"
        case .monitoring:
            return "Monitoring (background enabled)"
        case .monitoringForegroundOnly:
            return "Monitoring (foreground only)"
        case .noGeofence:
            return "No geofence configured"
        case .permissionRequired:
            return "Location permission required"
        case .permissionDenied:
            return "Location permission denied"
        case .unauthorized:
            return "Location permission not authorized"
        case .error(let message):
            return "Error: \(message)"
        }
    }
}
