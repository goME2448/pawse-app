/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PolicyRules.swift
 * @description Defines the structure for policy restriction rules that specify
 *              which apps and categories to block or allow.
 * @module Core/Models
 */

import Foundation

// MARK: - RuleSet

/// A set of rules specifying apps and categories for restriction.
///
/// RuleSet contains two arrays of string keys that map to the user's
/// device-specific tokens stored in App Group UserDefaults. These keys
/// are resolved to actual `ApplicationToken` and `ActivityCategoryToken`
/// objects at runtime by the PolicyEngine.
///
/// - Note: Keys are internal identifiers (e.g., "Social", "Safari") that
///         were established during the app mapping flow in setup.
struct RuleSet: Codable, Equatable {
    /// Category keys to include in this rule set (e.g., "Social", "Games", "Entertainment")
    let categoryKeys: [String]

    /// Application keys to include in this rule set (e.g., "Safari", "Messages", "Spotify")
    let appKeys: [String]
}

// MARK: - FinalRules

/// The resolved set of block and allow rules for a policy.
///
/// FinalRules represents the final computed restriction state after the backend
/// has resolved all policy inheritance, accommodations, and exceptions. The iOS
/// app applies these rules directly without additional computation.
///
/// ## Rule Application Logic
/// The PolicyEngine applies rules as follows:
/// 1. Start with the `block` set as the base restrictions
/// 2. Subtract the `allow` set from blocked items
/// 3. Apply the resulting set to ManagedSettingsStore
///
/// This means `allow` rules take precedence over `block` rules, enabling
/// accommodations to grant access to otherwise blocked apps/categories.
///
/// ## Example
/// ```
/// block: { categoryKeys: ["Social", "Games"], appKeys: [] }
/// allow: { categoryKeys: [], appKeys: ["Messages"] }
/// ```
/// Result: Social and Games categories blocked, but Messages app allowed
/// even if it's in the Social category.
struct FinalRules: Codable, Equatable {
    /// Apps and categories to block
    let block: RuleSet

    /// Apps and categories to explicitly allow (overrides blocks)
    let allow: RuleSet
}
