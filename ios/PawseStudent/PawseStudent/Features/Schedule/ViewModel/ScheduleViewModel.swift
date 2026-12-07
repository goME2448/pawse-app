/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ScheduleViewModel.swift
 * @description ViewModel managing schedule display state and period data.
 *              Loads scheduled policies from local storage.
 * @module Features/Schedule/ViewModel
 */

import Foundation
import SwiftUI

// MARK: - ScheduleViewState

/// Possible states for the schedule view.
enum ScheduleViewState: Equatable {
    /// Loading schedule data from local storage
    case loading
    /// Successfully loaded with schedule data available
    case loaded
    /// All periods for the day have ended
    case afterSchool
    /// Failed to load schedule
    case error(message: String)

    static func == (lhs: ScheduleViewState, rhs: ScheduleViewState) -> Bool {
        switch (lhs, rhs) {
        case (.loading, .loading):
            return true
        case (.loaded, .loaded):
            return true
        case (.afterSchool, .afterSchool):
            return true
        case (.error(let lhsMessage), .error(let rhsMessage)):
            return lhsMessage == rhsMessage
        default:
            return false
        }
    }
}

// MARK: - ScheduleViewModel

/// ViewModel managing schedule display state and data loading.
///
/// Loads the daily schedule from local storage (populated by PolicySynchronizer)
/// and provides the data for the timeline display. Maintains a timer to keep
/// the current time updated for period highlighting.
@MainActor
class ScheduleViewModel: ObservableObject {
    /// API service for schedule fetching
    private let apiService: APIServiceProtocol

    /// Current view state (loading, loaded, afterSchool, error)
    @Published var viewState: ScheduleViewState = .loading
    /// The loaded daily schedule with period information
    @Published var schedule: DailySchedule? = nil
    /// Current time from TimeService (updated every 15 seconds)
    @Published var trustedCurrentDate: Date = TimeService.shared.now

    /// Timer for updating the current time display
    private var updateTimer: Timer?

    /// Creates a new ScheduleViewModel.
    /// - Parameter apiService: Service for fetching schedule data
    init(apiService: APIServiceProtocol) {
        self.apiService = apiService
        print("ScheduleViewModel initialized with \(apiService.self)")

        // Load from cache immediately if PolicySynchronizer has already run
        loadFromCache()

        // Listen for policy updates — ScheduleViewModel gets data for free from PolicySynchronizer
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handlePolicyDidUpdate(notification:)),
            name: .policyDidUpdate,
            object: nil
        )

        startTimer()
    }

    deinit {
        updateTimer?.invalidate()
        updateTimer = nil
        NotificationCenter.default.removeObserver(self)
        print("ScheduleViewModel deinit: Timer invalidated.")
    }

    /// Loads schedule from cached PolicyEngine data (App Group UserDefaults).
    private func loadFromCache() {
        guard let response = PolicyEngine.loadScheduledPolicies() else {
            // No cache — will be populated when PolicySynchronizer completes
            return
        }
        applyScheduleFromPolicyResponse(response)
    }

    /// Handles policy update notifications from PolicySynchronizer.
    @objc private func handlePolicyDidUpdate(notification: Notification) {
        guard let response = notification.userInfo?["scheduledPolicies"] as? ScheduledPolicyResponse else { return }
        applyScheduleFromPolicyResponse(response)
    }

    /// Converts a ScheduledPolicyResponse into DailySchedule for display.
    ///
    /// Parses date and HH:mm time strings using the school's timezone
    /// to produce proper Date objects for PeriodInfo.
    private func applyScheduleFromPolicyResponse(_ response: ScheduledPolicyResponse) {
        let schoolTZ = response.schoolHours.timezoneObject ?? .current

        // Parse the date string (yyyy-MM-dd) for DailySchedule
        let dateFmt = DateFormatter()
        dateFmt.dateFormat = "yyyy-MM-dd"
        dateFmt.timeZone = schoolTZ
        guard let dayDate = dateFmt.date(from: response.date) else {
            print("ScheduleViewModel: Failed to parse date '\(response.date)'")
            return
        }

        // Use ScheduledPolicy's built-in date helpers for timezone-safe conversion
        let periods: [PeriodInfo] = response.scheduledPolicies.compactMap { policy in
            guard let startTime = policy.startDate(on: response.date, timezone: schoolTZ),
                  let endTime = policy.endDate(on: response.date, timezone: schoolTZ) else {
                return nil
            }

            let periodType = PeriodType(rawValue: policy.periodType) ?? .unknown

            return PeriodInfo(
                id: policy.periodId,
                periodName: policy.periodName,
                startTime: startTime,
                endTime: endTime,
                periodType: periodType
            )
        }

        self.schedule = DailySchedule(
            date: dayDate,
            periods: periods,
            schoolTimezone: response.schoolHours.timezone
        )

        if let lastPeriod = periods.last, TimeService.shared.now > lastPeriod.endTime {
            self.viewState = .afterSchool
            stopTimer()  // No periods to highlight — stop unnecessary polling
        } else if periods.isEmpty {
            self.viewState = .loading
        } else {
            self.viewState = .loaded
        }
    }
    
    /// Starts the timer to update trustedCurrentDate every 15 seconds.
    private func startTimer() {
        stopTimer()
        updateTimer = Timer.scheduledTimer(withTimeInterval: 15.0, repeats: true) { [weak self] _ in
            self?.trustedCurrentDate = TimeService.shared.now
        }
    }
    
    /// Stops and invalidates the update timer.
    private func stopTimer() {
        updateTimer?.invalidate()
        updateTimer = nil
    }
    
    /// Fetches the schedule for a given date.
    ///
    /// Sets state to `.afterSchool` if the current time is past the last period.
    /// - Parameter date: The date to fetch the schedule for
    func fetchSchedule(for date: Date) async {
        viewState = .loading
        schedule = nil
        
        print("ScheduleViewModel: Fetching schedule for \(date) using \(apiService.self)...")
        
        do {
            let fetchedSchedule = try await apiService.fetchSchedule(for: date)
            print("ScheduleViewModel: Fetch successful.")
            self.schedule = fetchedSchedule
            if let lastPeriod = fetchedSchedule.periods.last, TimeService.shared.now > lastPeriod.endTime {
                print("ScheduleViewModel: Current time is after the last period. Setting state to .afterSchool")
                self.viewState = .afterSchool
                stopTimer()  // No periods to highlight
            } else {
                self.viewState = .loaded
            }
            
        } catch {
            print("ScheduleViewModel: Fetch FAILED with error: \(error.localizedDescription)")
            let errorMessage = "Couldn't load today's schedule. Please try again. (\(error.localizedDescription))"
            if let apiError = error as? APIError {
                viewState = .error(message: apiError.localizedDescription)
            } else {
                viewState = .error(message: errorMessage)
            }
        }
    }
}
    
