/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file main.swift
 * @description Test harness for PawseNotificationService's token refresh and
 *              heartbeat retry logic. Compiles the SHIPPING extension source
 *              (ExtensionHeartbeatClient.swift) for macOS and drives it through
 *              a stubbed URLProtocol.
 * @module tools/extension-auth-tests
 *
 * @note The extension's code is not compiled into any Xcode test target — each
 *       target's `fileSystemSynchronizedGroups` lists exactly one folder, so
 *       PawseStudentTests cannot see PawseNotificationService. This harness is
 *       how that code gets covered. Run it with ./run.sh.
 */

import Foundation

// MARK: - Stub Transport

/// Answers requests from a scripted queue and records what was sent.
final class StubURLProtocol: URLProtocol {

    /// One scripted reply, popped in order.
    struct Reply {
        let status: Int
        let json: String
    }

    /// What the code under test actually put on the wire.
    struct Sent {
        let path: String
        let method: String
        let authorization: String?
        let body: [String: Any]
    }

    static var replies: [Reply] = []
    static var sent: [Sent] = []

    static func reset(_ replies: [Reply]) {
        self.replies = replies
        self.sent = []
    }

    static func makeSession() -> URLSession {
        let config = URLSessionConfiguration.ephemeral
        config.protocolClasses = [StubURLProtocol.self]
        return URLSession(configuration: config)
    }

    /// URLSession moves the request body onto `httpBodyStream` before a
    /// URLProtocol sees it, so `httpBody` is nil here even when the caller set it.
    private static func bodyData(of request: URLRequest) -> Data {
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
        let data = Self.bodyData(of: request)
        let parsed = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
        Self.sent.append(Sent(
            path: request.url?.path ?? "",
            method: request.httpMethod ?? "",
            authorization: request.value(forHTTPHeaderField: "Authorization"),
            body: parsed
        ))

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

// MARK: - Runner

var failures: [String] = []
var checks = 0

func check(_ passed: Bool, _ description: String) {
    checks += 1
    if passed {
        print("  ok   \(description)")
    } else {
        print("  FAIL \(description)")
        failures.append(description)
    }
}

func scenario(_ name: String) {
    print("\n\(name)")
}

let baseURL = "https://api.test.invalid"
let suiteName = "com.pawseapp.extension-auth-tests"

/// A throwaway App Group stand-in, primed the way an enrolled device looks.
func makeStore(accessToken: String? = "access-1", refreshToken: String? = "refresh-1") -> UserDefaults {
    let store = UserDefaults(suiteName: suiteName)!
    store.removePersistentDomain(forName: suiteName)
    if let accessToken { store.set(accessToken, forKey: "Pawse_AccessToken") }
    if let refreshToken { store.set(refreshToken, forKey: "Pawse_RefreshToken") }
    return store
}

// MARK: - Token refresh

scenario("ExtensionTokenRefresher")

do {
    let store = makeStore()
    StubURLProtocol.reset([.init(status: 200, json: #"{"accessToken":"access-2","refreshToken":"refresh-1"}"#)])
    let refresher = ExtensionTokenRefresher(store: store, session: StubURLProtocol.makeSession(), baseURL: baseURL)

    let token = await refresher.refreshAccessToken()

    check(token == "access-2", "returns the new access token")
    check(StubURLProtocol.sent.first?.path == "/api/auth/refresh-student-token",
          "posts to the student refresh endpoint")
    check(StubURLProtocol.sent.first?.body["refreshToken"] as? String == "refresh-1",
          "presents the refresh token held in the App Group")
    check(store.string(forKey: "Pawse_AccessToken") == "access-2",
          "writes the new access token back to the App Group")
}

do {
    let store = makeStore()
    StubURLProtocol.reset([.init(status: 200, json: #"{"accessToken":"access-2","refreshToken":"refresh-2"}"#)])
    let refresher = ExtensionTokenRefresher(store: store, session: StubURLProtocol.makeSession(), baseURL: baseURL)

    _ = await refresher.refreshAccessToken()

    check(store.string(forKey: "Pawse_RefreshToken") == "refresh-2",
          "writes a rotated refresh token back to the App Group")
}

do {
    let store = makeStore()
    StubURLProtocol.reset([.init(status: 403, json: #"{"message":"Refresh token is invalid or expired."}"#)])
    let refresher = ExtensionTokenRefresher(store: store, session: StubURLProtocol.makeSession(), baseURL: baseURL)

    let token = await refresher.refreshAccessToken()

    check(token == nil, "returns nil when the endpoint refuses the refresh token")
    // A 403 here can simply mean the main app rotated the token a moment ago.
    // Only the main app, which can show the QR flow, may end the session.
    check(store.string(forKey: "Pawse_RefreshToken") == "refresh-1",
          "leaves the stored refresh token alone on refusal — the extension never logs the student out")
    check(store.string(forKey: "Pawse_AccessToken") == "access-1",
          "leaves the stored access token alone on refusal")
}

do {
    let store = makeStore(accessToken: nil, refreshToken: nil)
    StubURLProtocol.reset([])
    let refresher = ExtensionTokenRefresher(store: store, session: StubURLProtocol.makeSession(), baseURL: baseURL)

    let token = await refresher.refreshAccessToken()

    check(token == nil, "returns nil when no refresh token is stored")
    check(StubURLProtocol.sent.isEmpty, "makes no request when there is nothing to present")
}

// MARK: - Heartbeat

scenario("ExtensionHeartbeatClient")

do {
    let store = makeStore()
    StubURLProtocol.reset([.init(status: 200, json: "{}")])
    let client = ExtensionHeartbeatClient(store: store, session: StubURLProtocol.makeSession(), baseURL: baseURL)

    let status = await client.sendHeartbeat(payload: ["source": "notification_extension"])

    check(status == 200, "reports the delivered status")
    check(StubURLProtocol.sent.count == 1, "does not refresh when the token is still good")
    check(StubURLProtocol.sent.first?.authorization == "Bearer access-1",
          "sends the cached access token")
    check(StubURLProtocol.sent.first?.path == "/api/compliance/extension-heartbeat",
          "posts to the extension heartbeat endpoint")
}

do {
    // This is the whole point of the card: with a short access-token TTL the
    // cached token is usually stale by the time the push arrives, and without
    // this path the force-quit heartbeat silently stops.
    let store = makeStore()
    StubURLProtocol.reset([
        .init(status: 401, json: #"{"message":"Access denied. Token has expired."}"#),
        .init(status: 200, json: #"{"accessToken":"access-2","refreshToken":"refresh-2"}"#),
        .init(status: 200, json: "{}")
    ])
    let client = ExtensionHeartbeatClient(store: store, session: StubURLProtocol.makeSession(), baseURL: baseURL)

    let status = await client.sendHeartbeat(payload: ["source": "notification_extension"])

    check(status == 200, "recovers from an expired access token")
    check(StubURLProtocol.sent.count == 3, "posts, refreshes, then retries once")
    check(StubURLProtocol.sent.last?.authorization == "Bearer access-2",
          "retries with the refreshed token")
    check(store.string(forKey: "Pawse_AccessToken") == "access-2",
          "leaves the refreshed token behind for the next wake-up")
}

do {
    let store = makeStore()
    StubURLProtocol.reset([
        .init(status: 401, json: #"{"message":"Access denied. Token has expired."}"#),
        .init(status: 403, json: #"{"message":"Refresh token is invalid or expired."}"#)
    ])
    let client = ExtensionHeartbeatClient(store: store, session: StubURLProtocol.makeSession(), baseURL: baseURL)

    let status = await client.sendHeartbeat(payload: ["source": "notification_extension"])

    check(status == 401, "reports the rejection when the refresh also fails")
    check(StubURLProtocol.sent.count == 2, "does not retry the heartbeat without a new token")
}

do {
    let store = makeStore(accessToken: nil, refreshToken: "refresh-1")
    StubURLProtocol.reset([
        .init(status: 200, json: #"{"accessToken":"access-2","refreshToken":"refresh-2"}"#),
        .init(status: 200, json: "{}")
    ])
    let client = ExtensionHeartbeatClient(store: store, session: StubURLProtocol.makeSession(), baseURL: baseURL)

    let status = await client.sendHeartbeat(payload: ["source": "notification_extension"])

    check(status == 200, "refreshes first when no access token is cached at all")
    check(StubURLProtocol.sent.first?.path == "/api/auth/refresh-student-token",
          "goes straight to refresh rather than posting an unauthenticated heartbeat")
}

// MARK: - Result

UserDefaults(suiteName: suiteName)?.removePersistentDomain(forName: suiteName)

print("\n\(checks - failures.count)/\(checks) checks passed")
if !failures.isEmpty {
    print("\nFAILED:")
    failures.forEach { print("  - \($0)") }
    exit(1)
}
