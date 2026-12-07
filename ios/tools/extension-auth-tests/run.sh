#!/bin/sh
#
# Pawse - K-12 Smartphone Management System
# Copyright (c) 2025-2026 Jackson Thorn
#
# Compiles PawseNotificationService's shipping networking source for macOS
# together with the harness in main.swift, then runs it.
#
# Why this exists: each Xcode target's fileSystemSynchronizedGroups lists exactly
# one folder, so PawseStudentTests cannot see the extension's code. The extension
# source is plain Foundation, so swiftc can build it for the host and exercise it
# against a stubbed URLProtocol — no simulator, no device, no project changes.
#
# Usage: ios/tools/extension-auth-tests/run.sh

set -e

HERE=$(cd "$(dirname "$0")" && pwd)
EXTENSION_SRC="$HERE/../../PawseStudent/PawseNotificationService/ExtensionHeartbeatClient.swift"
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT

swiftc -swift-version 5 \
    "$EXTENSION_SRC" \
    "$HERE/main.swift" \
    -o "$OUT/extension-auth-tests"

"$OUT/extension-auth-tests"
