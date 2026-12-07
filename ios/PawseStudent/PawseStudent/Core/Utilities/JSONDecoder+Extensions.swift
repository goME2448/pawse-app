/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file JSONDecoder+Extensions.swift
 * @description Custom date decoding strategy for ISO 8601 dates with optional fractional seconds.
 * @module Core/Utilities
 */

import Foundation

// MARK: - JSONDecoder.DateDecodingStrategy Extension

extension JSONDecoder.DateDecodingStrategy {

    /// Custom date decoding strategy that handles ISO 8601 dates with or without fractional seconds.
    ///
    /// The backend may return dates in either format:
    /// - With fractional seconds: "2026-01-12T10:30:00.123Z"
    /// - Without fractional seconds: "2026-01-12T10:30:00Z"
    ///
    /// This strategy tries both formats to ensure successful parsing.
    ///
    /// Usage:
    /// ```swift
    /// let decoder = JSONDecoder()
    /// decoder.dateDecodingStrategy = .iso8601withFractionalSeconds
    /// ```
    static let iso8601withFractionalSeconds = custom { decoder in
        let container = try decoder.singleValueContainer()
        let string = try container.decode(String.self)
        let formatter = ISO8601DateFormatter()

        // First, try to parse with fractional seconds
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let date = formatter.date(from: string) {
            return date
        }

        // If that fails, try to parse without fractional seconds
        formatter.formatOptions = [.withInternetDateTime]
        if let date = formatter.date(from: string) {
            return date
        }

        throw DecodingError.dataCorruptedError(
            in: container,
            debugDescription: "Invalid date format: \(string)"
        )
    }
}
