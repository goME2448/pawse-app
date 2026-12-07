/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TokenRefreshPersistenceTests.swift
 * @description Covers what `APIService.performTokenRefresh` keeps after a refresh.
 * @module PawseStudentTests
 */

import Foundation
import Testing
@testable import PawseStudent

// MARK: - StubURLProtocol

/// Answers requests from a scripted queue and records what was sent.
///
/// Registered on a throwaway `URLSessionConfiguration`, so nothing here touches
/// the network or the shared session.
final class StubURLProtocol: URLProtocol {

    /// One scripted reply, popped in order by `startLoading()`.
    struct Reply {
        let status: Int
        let json: String
    }

    static var replies: [Reply] = []
    static var sentBodies: [Data] = []
    static var sentURLs: [String] = []

    /// Builds a session that talks only to this stub.
    static func makeSession() -> URLSession {
        replies = []
        sentBodies = []
        sentURLs = []
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubURLProtocol.self]
        return URLSession(configuration: config)
    }

    /// The JSON body of the request at `index`, decoded as a dictionary.
    static func sentJSON(at index: Int) -> [String: String] {
        guard index < sentBodies.count,
              let parsed = try? JSONSerialization.jsonObject(with: sentBodies[index]) as? [String: String] else {
            return [:]
        }
        return parsed
    }

    /// URLSession moves a request body onto `httpBodyStream` before it reaches a
    /// URLProtocol, so `httpBody` is nil here even when the caller set it.
    private static func body(of request: URLRequest) -> Data {
        if let body = request.httpBody { return body }
        guard let stream = request.httpBodyStream else { return Data() }
        stream.open()
        defer { stream.close() }

        var collected = Data()
        var buffer = [UInt8](repeating: 0, count: 1024)
        while stream.hasBytesAvailable {
            let read = stream.read(&buffer, maxLength: buffer.count)
            if read <= 0 { break }
            collected.append(buffer, count: read)
        }
        return collected
    }

    override class func canInit(with request: URLRequest) -> Bool { true }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

    override func startLoading() {
        Self.sentURLs.append(request.url?.absoluteString ?? "")
        Self.sentBodies.append(Self.body(of: request))

        let reply = Self.replies.isEmpty ? Reply(status: 500, json: "{}") : Self.replies.removeFirst()
        let response = HTTPURLResponse(
            url: request.url!,
            statusCode: reply.status,
            httpVersion: "HTTP/1.1",
            headerFields: ["Content-Type": "application/json"]
        )!

        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(reply.json.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}
}

// MARK: - InMemoryTokenStorage

/// Token storage that keeps values in a dictionary instead of the App Group.
final class InMemoryTokenStorage: TokenStorageServiceProtocol {
    private var values: [String: String] = [:]

    func saveAccessToken(token: String) { values["access"] = token }
    func getAccessToken() -> String? { values["access"] }
    func saveRefreshToken(token: String) { values["refresh"] = token }
    func getRefreshToken() -> String? { values["refresh"] }
    func deleteTokens() { values.removeAll() }
    func saveDeviceIdentifier(_ id: String) { values["idfv"] = id }
    func getDeviceIdentifier() -> String? { values["idfv"] }
    func saveRecoveryToken(token: String) { values["recovery"] = token }
    func getRecoveryToken() -> String? { values["recovery"] }
    func deleteRecoveryToken() { values["recovery"] = nil }
    func saveFirstName(_ name: String) { values["firstName"] = name }
    func getFirstName() -> String? { values["firstName"] }
}

// MARK: - Tests

/// Serialized because `StubURLProtocol` scripts its replies through static state.
@Suite(.serialized)
struct TokenRefreshPersistenceTests {

    /// Storage primed the way an enrolled device looks after registration.
    private func enrolledStorage() -> InMemoryTokenStorage {
        let storage = InMemoryTokenStorage()
        storage.saveAccessToken(token: "access-from-registration")
        storage.saveRefreshToken(token: "refresh-from-registration")
        return storage
    }

    @Test("stores the rotated refresh token the endpoint hands back")
    func storesRotatedRefreshToken() async throws {
        let session = StubURLProtocol.makeSession()
        let storage = enrolledStorage()
        StubURLProtocol.replies = [
            .init(status: 200, json: #"{"accessToken":"access-2","refreshToken":"refresh-2"}"#)
        ]

        _ = try await APIService(session: session, tokenStorage: storage).performTokenRefresh()

        #expect(storage.getRefreshToken() == "refresh-2")
    }

    @Test("stores the new access token")
    func storesNewAccessToken() async throws {
        let session = StubURLProtocol.makeSession()
        let storage = enrolledStorage()
        StubURLProtocol.replies = [
            .init(status: 200, json: #"{"accessToken":"access-2","refreshToken":"refresh-2"}"#)
        ]

        _ = try await APIService(session: session, tokenStorage: storage).performTokenRefresh()

        #expect(storage.getAccessToken() == "access-2")
    }

    /// The rotated token is worthless if it only lives in memory: on the next
    /// launch the client reads storage again, and presenting a retired token is
    /// a 403 and a forced QR re-enrollment.
    @Test("presents the rotated token on the next refresh, from storage")
    func nextRefreshPresentsTheRotatedToken() async throws {
        let session = StubURLProtocol.makeSession()
        let storage = enrolledStorage()
        StubURLProtocol.replies = [
            .init(status: 200, json: #"{"accessToken":"access-2","refreshToken":"refresh-2"}"#),
            .init(status: 200, json: #"{"accessToken":"access-3","refreshToken":"refresh-3"}"#)
        ]

        _ = try await APIService(session: session, tokenStorage: storage).performTokenRefresh()
        // A second, independently constructed service stands in for a relaunch:
        // it holds no state of its own and must read the rotated token back out.
        _ = try await APIService(session: session, tokenStorage: storage).performTokenRefresh()

        #expect(StubURLProtocol.sentJSON(at: 1)["refreshToken"] == "refresh-2")
    }

    /// Rotation is off in production today, so the endpoint echoes the presented
    /// token. Persisting that is a no-op, and the session must survive it.
    @Test("keeps working when the endpoint echoes the same refresh token")
    func survivesEchoedRefreshToken() async throws {
        let session = StubURLProtocol.makeSession()
        let storage = enrolledStorage()
        StubURLProtocol.replies = [
            .init(status: 200, json: #"{"accessToken":"access-2","refreshToken":"refresh-from-registration"}"#)
        ]

        _ = try await APIService(session: session, tokenStorage: storage).performTokenRefresh()

        #expect(storage.getRefreshToken() == "refresh-from-registration")
    }

    /// A server that predates the rotation work omits the field entirely.
    /// Dropping the stored token there would strand the device.
    @Test("keeps the stored refresh token when the response omits one")
    func keepsStoredTokenWhenResponseOmitsIt() async throws {
        let session = StubURLProtocol.makeSession()
        let storage = enrolledStorage()
        StubURLProtocol.replies = [
            .init(status: 200, json: #"{"accessToken":"access-2"}"#)
        ]

        _ = try await APIService(session: session, tokenStorage: storage).performTokenRefresh()

        #expect(storage.getRefreshToken() == "refresh-from-registration")
    }
}
