#!/bin/sh
#
# Pawse - K-12 Smartphone Management System
# Copyright (c) 2025-2026 Jackson Thorn
#
# Compiles the main app's shipping AuthorizedRequestRetry.swift for macOS
# together with the harness in main.swift, then runs it.
#
# Why this exists: the main app's unit-test target needs a simulator, and this
# logic (refresh the access token once on a 401, then resend) is what keeps the
# compliance heartbeat alive under a one-hour access token. The file is plain
# Foundation, so swiftc can build it for the host with no project changes.
#
# Usage: ios/tools/api-auth-retry-tests/run.sh

set -e

HERE=$(cd "$(dirname "$0")" && pwd)
SHIPPING_SRC="$HERE/../../PawseStudent/PawseStudent/Core/Services/Network/AuthorizedRequestRetry.swift"
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT

swiftc -swift-version 5 \
    "$SHIPPING_SRC" \
    "$HERE/main.swift" \
    -o "$OUT/api-auth-retry-tests"

"$OUT/api-auth-retry-tests"
