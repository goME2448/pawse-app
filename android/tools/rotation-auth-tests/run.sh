#!/bin/sh
#
# Pawse - K-12 Smartphone Management System
# Copyright (c) 2025-2026 Jackson Thorn
#
# Boots the real backend (which always rotates refresh tokens) against an in-memory
# Mongo, then runs TokenRotationLiveBackendTest against it.
#
# Why this exists: the MockWebServer suite can only prove the client stores the
# token it was handed. It cannot prove the stored token is the one the server
# will still accept — which is the whole risk in enabling rotation. Only a real
# backend that actually retires the presented token can show that, so this
# harness stands one up, hands the address to Gradle, and tears it down.
#
# Nothing here touches a real database, a real AWS account or production APNs:
# dev-backend.js pins NODE_ENV=test, which makes backend/config/secrets.js load
# no env file at all.
#
# Usage: android/tools/rotation-auth-tests/run.sh

set -e

HERE=$(cd "$(dirname "$0")" && pwd)
ANDROID_ROOT=$(cd "$HERE/../.." && pwd)
LOG=$(mktemp)

# Android Gradle Plugin needs a JDK 17+; the system default here is still Java 8.
if [ -z "$JAVA_HOME" ] && [ -d "/Applications/Android Studio.app/Contents/jbr/Contents/Home" ]; then
    JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
    export JAVA_HOME
fi

BACKEND_PID=""
cleanup() {
    [ -n "$BACKEND_PID" ] && kill "$BACKEND_PID" 2>/dev/null
    rm -f "$LOG"
}
trap cleanup EXIT INT TERM

echo "Starting dev backend with refresh-token rotation ON..."
node "$HERE/dev-backend.js" > "$LOG" 2>&1 &
BACKEND_PID=$!

# mongodb-memory-server may need to download a binary on a cold machine, so allow
# a generous wait rather than a fixed sleep.
i=0
while [ $i -lt 120 ]; do
    grep -q PAWSE_HANDSHAKE "$LOG" 2>/dev/null && break
    kill -0 "$BACKEND_PID" 2>/dev/null || break
    i=$((i + 1))
    sleep 1
done

if ! grep -q PAWSE_HANDSHAKE "$LOG" 2>/dev/null; then
    echo "dev backend did not start:" >&2
    cat "$LOG" >&2
    exit 1
fi

HANDSHAKE=$(grep PAWSE_HANDSHAKE "$LOG" | sed 's/^PAWSE_HANDSHAKE //')
BASE_URL=$(node -e "console.log(JSON.parse(process.argv[1]).baseUrl)" "$HANDSHAKE")
REFRESH_TOKENS=$(node -e "console.log(JSON.parse(process.argv[1]).refreshTokens.join(','))" "$HANDSHAKE")

echo "Backend up at $BASE_URL — running the live rotation test..."
cd "$ANDROID_ROOT"
./gradlew :app:testDebugUnitTest \
    --tests "com.pawseapp.student.data.api.TokenRotationLiveBackendTest" \
    -Dpawse.liveBackend.baseUrl="$BASE_URL" \
    -Dpawse.liveBackend.refreshTokens="$REFRESH_TOKENS" \
    --console=plain
