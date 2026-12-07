/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file Color+Extensions.swift
 * @description SwiftUI Color extensions for hex initialization and brand gradients.
 * @module Core/Utilities
 */

import SwiftUI

// MARK: - Color Extension

extension Color {

    // MARK: Brand Colors

    /// Deep blue-purple for gradient backgrounds
    static let websiteDarkPurple1 = Color(hex: "1a1a40")

    /// Rich purple for gradient backgrounds
    static let websiteDarkPurple2 = Color(hex: "2a1a3f")

    /// Purple-pink for gradient backgrounds
    static let websiteDarkPurple3 = Color(hex: "301a35")

    // MARK: Hex Initializer

    /// Creates a Color from a hexadecimal string.
    ///
    /// Supports the following formats:
    /// - 3 characters: RGB (12-bit), e.g., "F00" for red
    /// - 6 characters: RGB (24-bit), e.g., "FF0000" for red
    /// - 8 characters: ARGB (32-bit), e.g., "FFFF0000" for opaque red
    ///
    /// - Parameter hex: Hexadecimal color string (with or without "#" prefix)
    init(hex: String) {
        let hex = hex.trimmingCharacters(in: CharacterSet.alphanumerics.inverted)
        var int: UInt64 = 0
        Scanner(string: hex).scanHexInt64(&int)
        let a, r, g, b: UInt64
        switch hex.count {
        case 3: // RGB (12-bit)
            (a, r, g, b) = (255, (int >> 8) * 17, (int >> 4 & 0xF) * 17, (int & 0xF) * 17)
        case 6: // RGB (24-bit)
            (a, r, g, b) = (255, int >> 16, int >> 8 & 0xFF, int & 0xFF)
        case 8: // ARGB (32-bit)
            (a, r, g, b) = (int >> 24, int >> 16 & 0xFF, int >> 8 & 0xFF, int & 0xFF)
        default:
            (a, r, g, b) = (1, 1, 1, 0)
        }

        self.init(
            .sRGB,
            red: Double(r) / 255,
            green: Double(g) / 255,
            blue: Double(b) / 255,
            opacity: Double(a) / 255
        )
    }
}

// MARK: - View Extension

extension View {
    /// Applies the Pawse brand gradient background.
    ///
    /// Creates a dark purple gradient flowing from top-left to bottom-right,
    /// matching the website's visual design.
    func websiteGradientBackground() -> some View {
        self.background(
            LinearGradient(
                colors: [
                    Color.websiteDarkPurple1,
                    Color.websiteDarkPurple2,
                    Color.websiteDarkPurple3
                ],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            )
            .ignoresSafeArea()
        )
    }
}
