/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file QROnboardingData.kt
 * @description Data model for QR code onboarding payload with base64 decoding and URL extraction.
 *              Matches the backend's PrintableRoster QR code generation format.
 * @module student/data/model
 */
package com.pawseapp.student.data.model

import android.net.Uri
import android.util.Base64
import android.util.Log
import com.google.gson.Gson
import com.google.gson.annotations.SerializedName

/**
 * Represents the decoded payload from a QR code used during student device onboarding.
 *
 * QR codes contain a URL like `https://www.pawseapp.com/onboard?data=<base64>`.
 * The base64 decodes to a JSON object with school info and a nested student object
 * containing the onboarding code.
 *
 * ## QR Code Flow
 * 1. Admin prints roster with QR codes from the portal
 * 2. Student scans QR code with in-app scanner
 * 3. App decodes base64 -> JSON -> QROnboardingData
 * 4. App uses data to pre-fill onboarding form and verify student
 */
data class QROnboardingData(
    /** QR code format version (for future compatibility). */
    @SerializedName("version") val version: Int,
    /** Type identifier (must be "student_onboard"). */
    @SerializedName("type") val type: String,
    /** Database ID of the school. */
    @SerializedName("school_id") val schoolId: String,
    /** Display name of the school. */
    @SerializedName("school_name") val schoolName: String,
    /** Student information embedded in the QR code. */
    @SerializedName("student") val student: StudentInfo
) {
    /**
     * Student information nested within the QR code payload.
     */
    data class StudentInfo(
        @SerializedName("first_name") val firstName: String,
        @SerializedName("middle_name") val middleName: String?,
        @SerializedName("last_name") val lastName: String,
        @SerializedName("student_id") val studentId: String?,
        @SerializedName("grade_level") val gradeLevel: String,
        @SerializedName("onboarding_code") val onboardingCode: String
    )

    companion object {
        private const val TAG = "QROnboardingData"

        /**
         * Decodes a base64-encoded JSON string into a [QROnboardingData] instance.
         * Validates that the QR code type is "student_onboard".
         *
         * @param base64String The base64-encoded JSON payload from the QR code.
         * @return The decoded [QROnboardingData], or null if decoding, parsing, or validation fails.
         */
        fun decode(base64String: String): QROnboardingData? {
            return try {
                val cleaned = Uri.decode(base64String)
                val bytes = Base64.decode(cleaned, Base64.DEFAULT)
                val json = String(bytes)
                val qrData = Gson().fromJson(json, QROnboardingData::class.java)

                if (qrData.type != "student_onboard") {
                    Log.w(TAG, "Invalid QR code type: ${qrData.type}")
                    return null
                }

                qrData
            } catch (e: Exception) {
                Log.w(TAG, "Failed to decode QR data: ${e.message}")
                null
            }
        }

        /**
         * Extracts and decodes a [QROnboardingData] from an onboarding URL.
         *
         * Expected format: `https://www.pawseapp.com/onboard?data=<base64>`
         *
         * @param url The full onboarding URL containing the base64 payload as a query parameter.
         * @return The decoded [QROnboardingData], or null if extraction or decoding fails.
         */
        fun extractFromUrl(url: String): QROnboardingData? {
            return try {
                val uri = Uri.parse(url)
                val dataParam = uri.getQueryParameter("data")
                if (dataParam != null) {
                    decode(dataParam)
                } else {
                    Log.w(TAG, "No 'data' query parameter found in URL")
                    null
                }
            } catch (e: Exception) {
                Log.w(TAG, "Failed to extract QR data from URL: ${e.message}")
                null
            }
        }
    }
}
