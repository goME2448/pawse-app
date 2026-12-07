/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AppAttestService.swift
 * @description Hardware-backed App Attest integration using DCAppAttestService.
 *              Prevents compliance heartbeat spoofing by tying assertions to a genuine
 *              Pawse app running on a real Apple device.
 * @module Core/Services/Security
 */

import Foundation
import DeviceCheck
import CryptoKit
import KeychainSwift

// MARK: - AppAttestService

/// Singleton wrapping `DCAppAttestService` for hardware-backed attestation.
///
/// ## Flow
/// 1. **Key Generation**: Creates an asymmetric key pair in the Secure Enclave
/// 2. **Attestation**: Apple verifies the key belongs to a genuine app on real hardware
/// 3. **Assertion**: Subsequent requests are signed with the attested key
///
/// ## Usage
/// After device registration, call `performAttestation(apiService:)` to complete
/// the attestation flow. Then call `generateAssertion(for:)` before each heartbeat
/// to produce a signed assertion for the backend to verify.
///
/// ## Availability
/// App Attest requires iOS 14.0+ and is not available in the Simulator.
/// The service gracefully degrades on unsupported devices.
final class AppAttestService {

    // MARK: - Singleton

    /// Shared instance.
    static let shared = AppAttestService()

    // MARK: - Properties

    /// Keychain instance for storing the attest key ID.
    private let keychain = KeychainSwift(keyPrefix: "com.pawseapp.student.")

    /// Keychain key for the App Attest key identifier.
    private let attestKeyIdKey = "appAttestKeyId"

    /// The DCAppAttestService instance.
    private let attestService = DCAppAttestService.shared

    // MARK: - Initialization

    private init() {}

    // MARK: - Public API

    /// Whether App Attest is supported on this device.
    ///
    /// Returns `false` on Simulator and devices running iOS < 14.
    var isSupported: Bool {
        if #available(iOS 14.0, *) {
            return attestService.isSupported
        }
        return false
    }

    /// The stored attest key ID, if attestation has been completed.
    var keyId: String? {
        return keychain.get(attestKeyIdKey)
    }

    /// Whether this device has completed attestation.
    var isAttested: Bool {
        return keyId != nil
    }

    /// Generates a new App Attest key pair in the Secure Enclave.
    ///
    /// The key ID is stored in the Keychain for later use.
    ///
    /// - Returns: The key identifier.
    /// - Throws: If key generation fails or App Attest is not supported.
    @available(iOS 14.0, *)
    func generateKey() async throws -> String {
        guard isSupported else {
            throw AppAttestError.notSupported
        }

        let keyId = try await attestService.generateKey()
        keychain.set(keyId, forKey: attestKeyIdKey)
        print("[AppAttest] Key generated: \(keyId.prefix(8))...")
        return keyId
    }

    /// Performs the full attestation flow with the backend.
    ///
    /// 1. Generates a key (if not already done)
    /// 2. Requests a challenge from the backend
    /// 3. Attests the key with Apple
    /// 4. Submits the attestation to the backend for verification
    ///
    /// - Parameter apiService: The API service to use for backend communication.
    /// - Throws: `AppAttestError` if any step fails.
    @available(iOS 14.0, *)
    func performAttestation(apiService: APIService) async throws {
        guard isSupported else {
            print("[AppAttest] Not supported on this device — skipping attestation")
            return
        }

        // Step 1: Generate key (or reuse existing)
        let attestKeyId: String
        if let existingKeyId = keyId {
            attestKeyId = existingKeyId
            print("[AppAttest] Reusing existing key: \(attestKeyId.prefix(8))...")
        } else {
            attestKeyId = try await generateKey()
        }

        // Step 2: Request challenge from backend
        let challenge = try await apiService.attestChallenge()
        print("[AppAttest] Received challenge from backend")

        // Step 3: Create client data hash from challenge
        guard let challengeData = Data(base64Encoded: challenge) else {
            throw AppAttestError.invalidChallenge
        }
        let clientDataHash = Data(SHA256.hash(data: challengeData))

        // Step 4: Attest with Apple
        let attestationObject: Data
        do {
            attestationObject = try await attestService.attestKey(attestKeyId, clientDataHash: clientDataHash)
        } catch {
            // If attestation fails, the key may be invalid — clear it and retry
            print("[AppAttest] Attestation failed: \(error). Clearing key for retry.")
            deleteKey()
            throw AppAttestError.attestationFailed(error)
        }

        print("[AppAttest] Received attestation object (\(attestationObject.count) bytes)")

        // Step 5: Submit attestation to backend
        try await apiService.submitAttestation(
            keyId: attestKeyId,
            attestation: attestationObject.base64EncodedString()
        )

        print("[AppAttest] Attestation verified by backend")
    }

    /// Generates a signed assertion for a request payload.
    ///
    /// The assertion proves the request originates from the attested app instance.
    /// Attach the returned data as `X-App-Attest-Assertion` header and the key ID
    /// as `X-App-Attest-KeyId` header.
    ///
    /// - Parameter payload: The request body data to sign.
    /// - Returns: The base64-encoded CBOR assertion, or `nil` if not attested.
    @available(iOS 14.0, *)
    func generateAssertion(for payload: Data) async throws -> String? {
        guard let attestKeyId = keyId else {
            print("[AppAttest] No attest key — cannot generate assertion")
            return nil
        }

        // Hash the payload (clientDataHash)
        let clientDataHash = Data(SHA256.hash(data: payload))

        let assertionData = try await attestService.generateAssertion(
            attestKeyId,
            clientDataHash: clientDataHash
        )

        return assertionData.base64EncodedString()
    }

    /// Deletes the stored attest key ID from the Keychain.
    ///
    /// Call this when the device is unenrolled or needs re-attestation.
    func deleteKey() {
        keychain.delete(attestKeyIdKey)
        print("[AppAttest] Key deleted from Keychain")
    }
}

// MARK: - AppAttestError

/// Errors specific to the App Attest flow.
enum AppAttestError: Error, LocalizedError {
    /// App Attest is not supported on this device (Simulator or old iOS).
    case notSupported

    /// The challenge received from the backend was not valid base64.
    case invalidChallenge

    /// Apple's attestation of the key failed.
    case attestationFailed(Error)

    /// The backend rejected the attestation.
    case verificationFailed(String)

    var errorDescription: String? {
        switch self {
        case .notSupported:
            return "App Attest is not supported on this device."
        case .invalidChallenge:
            return "Invalid attestation challenge from server."
        case .attestationFailed(let error):
            return "Apple attestation failed: \(error.localizedDescription)"
        case .verificationFailed(let message):
            return "Server rejected attestation: \(message)"
        }
    }
}
