/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TokenRotationLiveBackendTest.kt
 * @description Drives the real client stack against a real backend, which
 *              rotates refresh tokens on every use.
 * @module student/data/api
 */
package com.pawseapp.student.data.api

import com.google.gson.Gson
import com.pawseapp.student.data.local.TokenManager
import com.pawseapp.student.testing.FakeSharedPreferences
import okhttp3.OkHttpClient
import okhttp3.Request
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory

/**
 * End-to-end proof that a rotating backend does not log an Android student out.
 *
 * [TokenAuthenticatorRotationTest] pins the same behaviour against a scripted
 * server, which is fast and hermetic but can only prove the client stores what it
 * was told. This suite proves the thing the card actually cares about: that the
 * token the client kept is the one the REAL server will accept next time. With
 * rotation on, presenting a retired token is a 403, and [TokenAuthenticator]
 * treats 4xx as a dead session and calls `invalidateSession()` — which on a real
 * device means wiped storage and a forced QR re-enrollment.
 *
 * Skipped unless `android/tools/rotation-auth-tests/run.sh` supplies a backend,
 * so an ordinary `./gradlew test` stays hermetic and green.
 */
class TokenRotationLiveBackendTest {

    private lateinit var baseUrl: String
    private lateinit var seededRefreshTokens: List<String>

    /** An access token the backend is guaranteed to reject, to force the 401 path. */
    private val expiredAccessToken = "not-a-valid-jwt-forcing-401"

    @Before
    fun setUp() {
        val url = System.getProperty("pawse.liveBackend.baseUrl")
        val tokens = System.getProperty("pawse.liveBackend.refreshTokens")

        // No harness running: skip rather than fail, so plain unit-test runs are unaffected.
        assumeTrue(!url.isNullOrBlank() && !tokens.isNullOrBlank())

        baseUrl = url!!
        seededRefreshTokens = tokens!!.split(",")
    }

    /**
     * A freshly enrolled device holding the seeded refresh token at [index].
     *
     * Every test claims its own index. Rotation retires a token the first time it
     * is presented, so sharing one across tests would leave whichever ran second
     * starting from a dead credential — indistinguishable from the bug under test.
     */
    private fun enrolledDevice(index: Int): TokenManager =
        TokenManager(FakeSharedPreferences()).apply {
            saveTokens(expiredAccessToken, seededRefreshTokens[index])
        }

    /** Builds the authenticated client the way `NetworkModule.provideAuthClient` does. */
    private fun authenticatedClient(tokenManager: TokenManager): OkHttpClient {
        val authApi = Retrofit.Builder()
            .baseUrl(baseUrl)
            .addConverterFactory(GsonConverterFactory.create(Gson()))
            .build()
            .create(AuthApiService::class.java)

        return OkHttpClient.Builder()
            .addInterceptor { chain ->
                val builder = chain.request().newBuilder()
                tokenManager.getAccessToken()?.let { builder.header("Authorization", "Bearer $it") }
                chain.proceed(builder.build())
            }
            .authenticator(TokenAuthenticator(tokenManager) { authApi })
            .build()
    }

    /**
     * Calls a real student-authenticated endpoint, returning its final status.
     *
     * `GET /api/schedule/daily` answers 200 with an empty period list for a seeded
     * student, so a 200 here means the whole 401 → refresh → retry cycle completed
     * against real auth middleware.
     */
    private fun callProtectedEndpoint(client: OkHttpClient): Int {
        val request = Request.Builder().url("${baseUrl}api/schedule/daily").build()
        return client.newCall(request).execute().use { it.code }
    }

    /** Puts storage back into the "access token expired" state to force another refresh. */
    private fun expireAccessToken(tokenManager: TokenManager) {
        tokenManager.saveTokens(expiredAccessToken, tokenManager.getRefreshToken()!!)
    }

    /**
     * The card's acceptance criterion: a forced double refresh against a rotating
     * backend must not lose the session.
     *
     * Against the pre-fix client the second refresh presents the already-retired
     * enrollment token, the backend answers 403, and the authenticator wipes the
     * session — so this asserts on the exact production failure.
     */
    @Test
    fun `a forced double refresh keeps the session against a rotating backend`() {
        val tokenManager = enrolledDevice(0)
        val client = authenticatedClient(tokenManager)
        val seededRefreshToken = tokenManager.getRefreshToken()

        assertEquals("first refresh should have succeeded", 200, callProtectedEndpoint(client))
        val afterFirstRefresh = tokenManager.getRefreshToken()

        expireAccessToken(tokenManager)
        assertEquals("second refresh should have succeeded", 200, callProtectedEndpoint(client))
        val afterSecondRefresh = tokenManager.getRefreshToken()

        assertTrue("session was invalidated by the second refresh", tokenManager.isLoggedIn())
        assertNotEquals("backend did not rotate on the first refresh", seededRefreshToken, afterFirstRefresh)
        assertNotEquals("backend did not rotate on the second refresh", afterFirstRefresh, afterSecondRefresh)
    }

    /**
     * The stored token must be the live one, not merely a different one: a third
     * refresh has to be accepted by the same backend.
     */
    @Test
    fun `the token left in storage is the one the backend still accepts`() {
        val tokenManager = enrolledDevice(1)
        val client = authenticatedClient(tokenManager)

        assertEquals(200, callProtectedEndpoint(client))
        expireAccessToken(tokenManager)
        assertEquals(200, callProtectedEndpoint(client))
        expireAccessToken(tokenManager)

        assertEquals("stored token was rejected on a third refresh", 200, callProtectedEndpoint(client))
        assertTrue(tokenManager.isLoggedIn())
    }
}
