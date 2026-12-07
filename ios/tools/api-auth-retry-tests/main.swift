/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file main.swift
 * @description Test harness for the main app's AuthorizedRequestRetry: the
 *              refresh-once-and-resend path the compliance heartbeat and the
 *              other hand-built calls in APIService go through.
 * @module tools/api-auth-retry-tests
 *
 * @note Run with ./run.sh. It compiles the SHIPPING source file, so a change to
 *       the retry rule in the app is a change to what this harness exercises.
 */

import Foundation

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

// MARK: - Scripted server

/// Answers sends from a scripted list of status codes and records each request.
final class ScriptedServer {
    private var statuses: [Int]
    private(set) var sent: [URLRequest] = []
    private(set) var refreshes = 0
    private(set) var builds = 0

    init(_ statuses: [Int]) {
        self.statuses = statuses
    }

    func send(_ request: URLRequest) async throws -> (Data, URLResponse) {
        sent.append(request)
        let status = statuses.isEmpty ? 500 : statuses.removeFirst()
        let response = HTTPURLResponse(
            url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil
        )!
        return (Data("{}".utf8), response)
    }

    func refresh() async throws -> String {
        refreshes += 1
        return "access-\(refreshes + 1)"
    }

    /// Mirrors how APIService builds a heartbeat: bearer token plus an App
    /// Attest assertion that must be minted fresh for every send.
    func buildHeartbeat(_ token: String) async throws -> URLRequest {
        builds += 1
        var request = URLRequest(url: URL(string: "https://api.test.invalid/api/compliance/heartbeat")!)
        request.httpMethod = "POST"
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("assertion-\(builds)", forHTTPHeaderField: "X-App-Attest-Assertion")
        return request
    }
}

struct RefreshRejected: Error {}

// MARK: - Scenarios

scenario("Heartbeat on a live access token")
do {
    let server = ScriptedServer([200])
    let (_, response) = try await AuthorizedRequestRetry.send(
        accessToken: "access-1",
        refresh: server.refresh,
        build: server.buildHeartbeat,
        send: server.send
    )
    check(response.statusCode == 200, "succeeds")
    check(server.sent.count == 1, "sends exactly once")
    check(server.refreshes == 0, "does not refresh a token that worked")
}

scenario("Heartbeat on an expired access token (one 401, then success)")
do {
    let server = ScriptedServer([401, 200])
    let (_, response) = try await AuthorizedRequestRetry.send(
        accessToken: "access-1",
        refresh: server.refresh,
        build: server.buildHeartbeat,
        send: server.send
    )
    check(response.statusCode == 200, "recovers: the heartbeat lands after a refresh")
    check(server.refreshes == 1, "refreshes exactly once")
    check(server.sent.count == 2, "resends exactly once")
    check(server.sent.first?.value(forHTTPHeaderField: "Authorization") == "Bearer access-1",
          "first send carries the stored token")
    check(server.sent.last?.value(forHTTPHeaderField: "Authorization") == "Bearer access-2",
          "resend carries the refreshed token")
    check(server.sent.last?.value(forHTTPHeaderField: "X-App-Attest-Assertion") == "assertion-2",
          "resend carries a freshly minted App Attest assertion, not the first one replayed")
}

scenario("Heartbeat rejected again after the refresh (two 401s)")
do {
    let server = ScriptedServer([401, 401, 200, 200])
    let (_, response) = try await AuthorizedRequestRetry.send(
        accessToken: "access-1",
        refresh: server.refresh,
        build: server.buildHeartbeat,
        send: server.send
    )
    check(response.statusCode == 401, "reports the second 401 to the caller")
    check(server.sent.count == 2, "stops after two sends: no loop")
    check(server.refreshes == 1, "refreshes only once")
}

scenario("Refresh itself fails")
do {
    let server = ScriptedServer([401, 200])
    var threw = false
    do {
        _ = try await AuthorizedRequestRetry.send(
            accessToken: "access-1",
            refresh: { throw RefreshRejected() },
            build: server.buildHeartbeat,
            send: server.send
        )
    } catch is RefreshRejected {
        threw = true
    }
    check(threw, "surfaces the refresh failure to the caller")
    check(server.sent.count == 1, "does not resend without a new token")
}

scenario("Non-auth failures are not retried")
do {
    let server = ScriptedServer([403, 200])
    let (_, response) = try await AuthorizedRequestRetry.send(
        accessToken: "access-1",
        refresh: server.refresh,
        build: server.buildHeartbeat,
        send: server.send
    )
    check(response.statusCode == 403, "a 403 is returned as-is")
    check(server.refreshes == 0 && server.sent.count == 1, "only a 401 triggers a refresh")
}

// MARK: - Result

print("\n\(checks - failures.count)/\(checks) checks passed")
if !failures.isEmpty {
    print("\nFAILED:")
    failures.forEach { print("  - \($0)") }
    exit(1)
}
