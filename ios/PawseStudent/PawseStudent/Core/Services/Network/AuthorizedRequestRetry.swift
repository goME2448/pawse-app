/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AuthorizedRequestRetry.swift
 * @description Refresh-once-and-resend on 401 for requests that are built by
 *              hand rather than through `APIService.performRequest`.
 * @module Core/Services/Network
 *
 * @note Foundation-only on purpose. `ios/tools/api-auth-retry-tests/run.sh`
 *       compiles this shipping file for macOS and drives it with scripted
 *       responses, because no Xcode test target can run without a simulator.
 */

import Foundation

/// Sends a bearer-authenticated request and, if the server answers 401, gets a
/// fresh access token once and sends the request again.
///
/// `APIService.performRequest` already does this for every decoded call. The
/// compliance calls (heartbeat, violation report, compliance log, setup
/// complete, push-token registration) build their requests by hand and used to
/// throw on the first 401. With a short student access-token lifetime, a phone
/// that wakes after an hour of idleness would then fail its heartbeat silently,
/// which is the one call the server relies on to know the phone is still locked.
///
/// The request is rebuilt for each attempt through `build`, so anything signed
/// per request (the App Attest assertion on heartbeats) is minted fresh for the
/// retry instead of being replayed.
enum AuthorizedRequestRetry {

    /// Performs the request, refreshing the access token at most once.
    ///
    /// - Parameters:
    ///   - accessToken: The access token currently stored on the device.
    ///   - refresh: Obtains a new access token. Called at most once. Errors it
    ///     throws propagate unchanged, so the caller decides what a failed
    ///     refresh means.
    ///   - build: Builds the request to send for a given access token.
    ///   - send: Puts a request on the wire.
    /// - Returns: The body and HTTP response of the last attempt. A second 401
    ///   is returned to the caller rather than retried, so the loop is bounded
    ///   at two sends and one refresh.
    /// - Throws: `URLError(.badServerResponse)` if a response is not HTTP, or
    ///   whatever `refresh`, `build` or `send` throws.
    static func send(
        accessToken: String,
        refresh: () async throws -> String,
        build: (String) async throws -> URLRequest,
        send: (URLRequest) async throws -> (Data, URLResponse)
    ) async throws -> (Data, HTTPURLResponse) {
        let first = try await attempt(build(accessToken), send: send)
        guard first.1.statusCode == 401 else { return first }

        let renewedToken = try await refresh()
        return try await attempt(build(renewedToken), send: send)
    }

    /// Sends one request and insists on an HTTP response.
    private static func attempt(
        _ request: URLRequest,
        send: (URLRequest) async throws -> (Data, URLResponse)
    ) async throws -> (Data, HTTPURLResponse) {
        let (data, response) = try await send(request)
        guard let http = response as? HTTPURLResponse else {
            throw URLError(.badServerResponse)
        }
        return (data, http)
    }
}
