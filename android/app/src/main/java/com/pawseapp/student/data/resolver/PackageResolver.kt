/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PackageResolver.kt
 * @description Translates platform-agnostic policy category/app keys into Android package names
 * @module student/data/resolver
 */
package com.pawseapp.student.data.resolver

import android.content.Context
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.util.Log
import com.pawseapp.student.data.model.FinalRules
import dagger.hilt.android.qualifiers.ApplicationContext
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Resolves Pawse policy rules (category keys + app keys) into concrete Android package names.
 *
 * Uses a two-layer approach:
 * 1. Android's built-in [ApplicationInfo.category] for 5 of 9 Pawse categories — automatically
 *    covers ALL installed apps matching those categories with zero maintenance.
 * 2. Curated supplemental lists for the 4 categories with no Android equivalent, plus
 *    the 13 specific app keys that policies can reference by name.
 *
 * Category keys from the backend use display format ("Shopping & Food", "Information & Reading").
 * These are normalized to lowercase for matching against our maps.
 */
@Singleton
class PackageResolver @Inject constructor(
    @ApplicationContext private val context: Context
) {
    companion object {
        private const val TAG = "PackageResolver"

        /**
         * Maps Pawse category keys (lowercase of backend display names) to Android
         * [ApplicationInfo] category constants. These 5 categories get automatic
         * coverage via PackageManager scanning.
         *
         * Backend sends: "Social", "Games", "Entertainment", "Information & Reading",
         * "Productivity & Finance". After lowercase(): "social", "games", etc.
         */
        val CATEGORY_TO_ANDROID = mapOf(
            "social" to ApplicationInfo.CATEGORY_SOCIAL,                        // 4
            "games" to ApplicationInfo.CATEGORY_GAME,                           // 0
            "entertainment" to ApplicationInfo.CATEGORY_VIDEO,                  // 2
            "information & reading" to ApplicationInfo.CATEGORY_NEWS,           // 5
            "productivity & finance" to ApplicationInfo.CATEGORY_PRODUCTIVITY   // 7
        )

        /**
         * Supplemental package lists for categories with no direct Android equivalent.
         * Keys match the lowercase of backend display names.
         */
        val SUPPLEMENTAL_CATEGORIES: Map<String, Set<String>> = mapOf(
            "education" to setOf(
                "com.google.android.apps.classroom",
                "com.duolingo",
                "com.quizlet.quizletandroid",
                "com.khan.academy",
                "com.chegg.android",
                "com.coursera.app",
                "org.khanacademy.android",
                "com.photomath.app",
                "com.brainly",
                "com.remind101",
                "com.edmodo.activity"
            ),
            "shopping & food" to setOf(
                "com.amazon.mShop.android.shopping",
                "com.ebay.mobile",
                "com.shopify.mobile",
                "com.walmart.android",
                "com.target.ui",
                "com.etsy.android",
                "com.ubercab.eats",
                "com.mcdonalds.app",
                "com.grubhub.android",
                "com.dd.doordash",
                "com.application.zomato",
                "com.instacart.client",
                "com.starbucks.mobilecard",
                "com.chipotle.ordering"
            ),
            "creativity" to setOf(
                "com.instagram.android",
                "com.adobe.photoshopmix",
                "com.adobe.lrmobile",
                "com.canva.editor",
                "com.picsart.studio",
                "com.vsco.cam",
                "com.camerasideas.instashot",
                "com.adobe.sparkpost",
                "com.google.android.apps.photos",
                "com.bfrancob.sketchbook"
            ),
            "utilities" to setOf(
                "com.google.android.calculator",
                "com.sec.android.app.popupcalculator",   // Samsung calculator
                "com.google.android.deskclock",
                "com.sec.android.app.clockpackage",      // Samsung clock
                "com.android.calculator2",
                "com.google.android.apps.docs",
                "com.google.android.apps.docs.editors.sheets",
                "com.google.android.apps.docs.editors.slides",
                "com.microsoft.office.word",
                "com.microsoft.office.excel",
                "com.microsoft.office.powerpoint",
                "com.google.android.keep",
                "com.evernote",
                "com.todoist"
            ),
            // Also add supplemental lists for the categories that have Android equivalents,
            // to catch popular apps that OEMs sometimes miscategorize
            "social" to setOf(
                "com.instagram.android",
                "com.zhiliaoapp.musically",    // TikTok
                "com.ss.android.ugc.trill",    // TikTok (alt)
                "com.snapchat.android",
                "com.twitter.android",
                "com.twitter.android.lite",
                "com.facebook.katana",
                "com.facebook.lite",
                "com.reddit.frontpage",
                "com.discord",
                "com.whatsapp",
                "com.linkedin.android",
                "com.pinterest",
                "com.tumblr"
            ),
            "games" to setOf(
                "com.supercell.clashofclans",
                "com.king.candycrushsaga",
                "com.miniclip.eightballpool",
                "com.mojang.minecraftpe",
                "io.supercell.brawlstars",
                "com.roblox.client"
            ),
            "entertainment" to setOf(
                "com.google.android.youtube",
                "com.netflix.mediaclient",
                "com.spotify.music",
                "com.hulu.plus",
                "com.disney.disneyplus",
                "com.amazon.avod.thirdpartyclient",
                "com.zhiliaoapp.musically",    // TikTok is also entertainment
                "tv.twitch.android.app",
                "com.crunchyroll.crunchyroid"
            )
        )

        /**
         * Maps Pawse app keys to their Android package names.
         * Includes OEM variants where applicable (e.g., Samsung vs Google calculator).
         */
        val APP_KEY_TO_PACKAGES: Map<String, List<String>> = mapOf(
            "Instagram" to listOf("com.instagram.android"),
            "TikTok" to listOf("com.zhiliaoapp.musically", "com.ss.android.ugc.trill"),
            "Snapchat" to listOf("com.snapchat.android"),
            "Twitter" to listOf("com.twitter.android", "com.twitter.android.lite"),
            "Facebook" to listOf("com.facebook.katana", "com.facebook.lite"),
            "YouTube" to listOf("com.google.android.youtube"),
            "Reddit" to listOf("com.reddit.frontpage"),
            "Discord" to listOf("com.discord"),
            "Spotify" to listOf("com.spotify.music"),
            "Netflix" to listOf("com.netflix.mediaclient"),
            "Messages" to listOf(
                "com.google.android.apps.messaging",
                "com.samsung.android.messaging",
                "com.android.mms"
            ),
            "Calculator" to listOf(
                "com.google.android.calculator",
                "com.sec.android.app.popupcalculator",
                "com.android.calculator2"
            ),
            "Camera" to listOf(
                "com.android.camera",
                "com.android.camera2",
                "com.google.android.GoogleCamera",
                "com.sec.android.app.camera",
                "com.huawei.camera"
            )
            // Note: "Safari" is iOS-only — no Android mapping needed, silently ignored
        )
    }

    private val pm: PackageManager = context.packageManager

    /**
     * Resolves [FinalRules] into the effective set of package names to block.
     *
     * Computes `blocked - allowed` to get the final enforcement set, then filters
     * against actually-installed packages to avoid phantom entries.
     *
     * @param finalRules The merged block/allow rules for the current period.
     * @return Set of package names that should be blocked right now.
     */
    fun resolve(finalRules: FinalRules?): Set<String> {
        if (finalRules == null) return emptySet()

        val blocked = resolveRuleSet(finalRules.block)
        val allowed = resolveRuleSet(finalRules.allow)
        val effective = blocked - allowed

        Log.w(TAG, "Resolved: ${blocked.size} blocked, ${allowed.size} allowed, ${effective.size} effective")
        return effective
    }

    /**
     * Resolves a single [com.pawseapp.student.data.model.RuleSet] (block or allow) into package names.
     * Combines category-based scanning with app-key lookup, filtered to installed packages.
     */
    private fun resolveRuleSet(ruleSet: com.pawseapp.student.data.model.RuleSet?): Set<String> {
        if (ruleSet == null) return emptySet()

        val packages = mutableSetOf<String>()

        // Resolve category keys
        ruleSet.categoryKeys?.forEach { categoryKey ->
            val normalized = categoryKey.lowercase()
            val resolved = resolveCategory(normalized)
            Log.w(TAG, "Category '$categoryKey' -> $normalized -> ${resolved.size} packages")
            packages.addAll(resolved)
        }

        // Resolve app keys
        ruleSet.appKeys?.forEach { appKey ->
            val resolved = resolveAppKey(appKey)
            if (resolved.isEmpty()) {
                Log.w(TAG, "App key '$appKey' has no Android mapping (iOS-only?)")
            }
            packages.addAll(resolved)
        }

        // Filter to only installed packages
        val installed = getInstalledPackageNames()
        val result = packages.intersect(installed)
        Log.w(TAG, "After install filter: ${packages.size} candidates -> ${result.size} installed (device has ${installed.size} visible packages)")
        return result
    }

    /**
     * Resolves a single category key into package names.
     * First checks for a direct Android category mapping (scans all installed apps),
     * then adds any supplemental packages for that category.
     */
    private fun resolveCategory(categoryKey: String): Set<String> {
        val packages = mutableSetOf<String>()

        // Layer 1: Android ApplicationInfo.category scan
        val androidCategory = CATEGORY_TO_ANDROID[categoryKey]
        if (androidCategory != null) {
            val installedApps = pm.getInstalledApplications(PackageManager.GET_META_DATA)
            for (app in installedApps) {
                if (app.category == androidCategory) {
                    packages.add(app.packageName)
                }
            }
        }

        // Layer 2: Supplemental curated list
        SUPPLEMENTAL_CATEGORIES[categoryKey]?.let { packages.addAll(it) }

        return packages
    }

    /**
     * Resolves an app key (e.g., "Spotify") to its Android package name(s).
     * Returns all known variants (OEM-specific, lite versions, etc.).
     * iOS-only keys (e.g., "Safari") return empty and are silently skipped.
     */
    private fun resolveAppKey(appKey: String): List<String> {
        return APP_KEY_TO_PACKAGES[appKey] ?: emptyList()
    }

    /** Returns the set of all currently installed package names on the device. */
    private fun getInstalledPackageNames(): Set<String> {
        return pm.getInstalledApplications(PackageManager.GET_META_DATA)
            .map { it.packageName }
            .toSet()
    }
}
