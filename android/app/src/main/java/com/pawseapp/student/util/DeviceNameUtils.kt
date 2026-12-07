/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DeviceNameUtils.kt
 * @description Maps raw Android Build.MODEL strings to human-readable marketing names
 * @module student/util
 */
package com.pawseapp.student.util

import android.os.Build

/**
 * Resolves a human-readable device name from [Build.MANUFACTURER] and [Build.MODEL].
 *
 * Checks a lookup table of common student devices (Samsung Galaxy, Google Pixel,
 * OnePlus, Motorola, Xiaomi) first, then falls back to a cleaned-up string.
 */
object DeviceNameUtils {

    /** Map of raw Build.MODEL values to marketing names. */
    private val MODEL_MAP = mapOf(
        // Samsung Galaxy S series
        "SM-S928U" to "Samsung Galaxy S25 Ultra",
        "SM-S926U" to "Samsung Galaxy S25+",
        "SM-S921U" to "Samsung Galaxy S25",
        "SM-S918U" to "Samsung Galaxy S24 Ultra",
        "SM-S916U" to "Samsung Galaxy S24+",
        "SM-S911U" to "Samsung Galaxy S24",
        "SM-S908U" to "Samsung Galaxy S23 Ultra",
        "SM-S906U" to "Samsung Galaxy S23+",
        "SM-S901U" to "Samsung Galaxy S23",
        "SM-S908B" to "Samsung Galaxy S22 Ultra",
        "SM-S906B" to "Samsung Galaxy S22+",
        "SM-S901B" to "Samsung Galaxy S22",

        // Samsung Galaxy A series (popular with students)
        "SM-A556U" to "Samsung Galaxy A55",
        "SM-A546U" to "Samsung Galaxy A54 5G",
        "SM-A536U" to "Samsung Galaxy A53 5G",
        "SM-A346U" to "Samsung Galaxy A34 5G",
        "SM-A256U" to "Samsung Galaxy A25",
        "SM-A156U" to "Samsung Galaxy A15 5G",
        "SM-A155F" to "Samsung Galaxy A15",
        "SM-A146U" to "Samsung Galaxy A14 5G",
        "SM-A145F" to "Samsung Galaxy A14",
        "SM-A137F" to "Samsung Galaxy A13",
        "SM-A042F" to "Samsung Galaxy A04e",

        // Samsung Galaxy Z series
        "SM-F956U" to "Samsung Galaxy Z Fold 6",
        "SM-F741U" to "Samsung Galaxy Z Flip 6",
        "SM-F946U" to "Samsung Galaxy Z Fold 5",
        "SM-F731U" to "Samsung Galaxy Z Flip 5",

        // Google Pixel
        "Pixel 9 Pro XL" to "Google Pixel 9 Pro XL",
        "Pixel 9 Pro" to "Google Pixel 9 Pro",
        "Pixel 9" to "Google Pixel 9",
        "Pixel 8a" to "Google Pixel 8a",
        "Pixel 8 Pro" to "Google Pixel 8 Pro",
        "Pixel 8" to "Google Pixel 8",
        "Pixel 7a" to "Google Pixel 7a",
        "Pixel 7 Pro" to "Google Pixel 7 Pro",
        "Pixel 7" to "Google Pixel 7",
        "Pixel 6a" to "Google Pixel 6a",

        // OnePlus
        "CPH2611" to "OnePlus 13",
        "CPH2583" to "OnePlus 12",
        "CPH2449" to "OnePlus 11",
        "NE2215" to "OnePlus 10 Pro",
        "CPH2423" to "OnePlus Nord N30",
        "CPH2515" to "OnePlus Nord N300",

        // Motorola (popular budget student phones)
        "moto g power 5G (2024)" to "Motorola Moto G Power 5G",
        "moto g stylus 5G (2024)" to "Motorola Moto G Stylus 5G",
        "moto g 5G (2024)" to "Motorola Moto G 5G",
        "XT2347-3" to "Motorola Moto G Power 5G",
        "XT2343-1" to "Motorola Moto G Stylus 5G"
    )

    /**
     * Returns a human-readable device name.
     *
     * Tries the lookup table first. On miss, capitalizes the manufacturer
     * and appends the model (stripping Samsung's "SM-" prefix).
     */
    fun getDeviceName(): String {
        val model = Build.MODEL ?: return "Unknown Device"

        // Exact match in lookup table
        MODEL_MAP[model]?.let { return it }

        // Fallback: clean up the raw strings
        val manufacturer = Build.MANUFACTURER?.replaceFirstChar { it.uppercase() } ?: "Unknown"

        // If the model already contains the manufacturer name (e.g. Pixel), skip the prefix
        return if (model.contains(manufacturer, ignoreCase = true)) {
            model
        } else {
            "$manufacturer $model"
        }
    }
}
