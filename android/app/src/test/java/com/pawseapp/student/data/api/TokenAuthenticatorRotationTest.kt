/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TokenAuthenticatorRotationTest.kt
 * @description Covers which refresh token [TokenAuthenticator] keeps after a 401 refresh
 * @module student/data/api
 */
package com.pawseapp.student.data.api

import com.google.gson.Gson
import com.pawseapp.student.data.local.TokenManager
import com.pawseapp.student.testing.FakeSharedPreferences
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.util.concurrent.TimeUnit

/**
 * Exercises the shipping refresh path end to end.
 *
 * The 401-then-refresh-then-retry dance belongs to OkHttp, not to us, so these
 * tests drive a real [OkHttpClient] against a [MockWebServer] and let
 * [TokenAuthenticator] be invoked the way OkHttp invokes it in production. The
 * only substitutions are the server (scripted) and the preference store (in
 * memory) — the authenticator, [TokenManager] and the Retrofit/Gson decoding of
 * the refresh response are all the real thing.
 *
 * @note The echoed-token and omitted-field cases pass against the pre-rotation
 *       client too — they describe behaviour the bug never affected. The cases
 *       that actually catch it are the two that read the token back after a
 *       rotating response, and above all `presents the rotated token on the next
 *       refresh`: on a real device the damage only surfaces the second time the
 *       token is used.
 */
class TokenAuthenticatorRotationTest {

    private lateinit var server: MockWebServer
    private lateinit var tokenManager: TokenManager

    /** Path used for the "some authenticated call" that provokes the 401. */
    private val protectedPath = "/api/student/policy"

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        tokenManager = TokenManager(FakeSharedPreferences()).apply {
            // Storage as it looks straight after QR enrollment.
            saveTokens("access-1", "refresh-1")
        }
    }

    @After
    fun tearDown() {
        server.shutdown()
    }

    /**
     * Builds the authenticated client the way `NetworkModule.provideAuthClient` does.
     *
     * The Bearer interceptor is reproduced rather than injected because the
     * production one also stamps `X-Client-Timestamp` from `TimeRepository`, which
     * needs an Android context and a network round trip. Nothing here asserts on
     * that header, and the token half is reproduced exactly.
     */
    private fun authenticatedClient(): OkHttpClient {
        val authApi = Retrofit.Builder()
            .baseUrl(server.url("/"))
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

    /** Makes one authenticated call, letting OkHttp run the 401 → refresh → retry cycle. */
    private fun makeAuthenticatedCall(client: OkHttpClient) {
        val request = Request.Builder().url(server.url(protectedPath)).build()
        client.newCall(request).execute().close()
    }

    /** Queues the three exchanges one authenticated call costs when the token has expired. */
    private fun enqueueExpiredThenRefreshed(accessToken: String, refreshToken: String?) {
        val body = if (refreshToken == null) {
            """{"accessToken":"$accessToken"}"""
        } else {
            """{"accessToken":"$accessToken","refreshToken":"$refreshToken"}"""
        }
        server.enqueue(MockResponse().setResponseCode(401))
        server.enqueue(MockResponse().setResponseCode(200).setBody(body))
        server.enqueue(MockResponse().setResponseCode(200).setBody("""{"ok":true}"""))
    }

    /** The `refreshToken` field of a recorded refresh request. */
    private fun presentedRefreshToken(request: RecordedRequest): String? =
        Gson().fromJson(request.body.readUtf8(), Map::class.java)["refreshToken"] as String?

    @Test
    fun `stores the rotated refresh token the endpoint hands back`() {
        enqueueExpiredThenRefreshed(accessToken = "access-2", refreshToken = "refresh-2")

        makeAuthenticatedCall(authenticatedClient())

        assertEquals("refresh-2", tokenManager.getRefreshToken())
    }

    @Test
    fun `stores the new access token`() {
        enqueueExpiredThenRefreshed(accessToken = "access-2", refreshToken = "refresh-2")

        makeAuthenticatedCall(authenticatedClient())

        assertEquals("access-2", tokenManager.getAccessToken())
    }

    /**
     * The acceptance criterion for the rotation card: with rotation ON the first
     * refresh retires `refresh-1`, so presenting it again is a 403 and a forced QR
     * re-enrollment for the student. The second refresh must present `refresh-2`.
     */
    @Test
    fun `presents the rotated token on the next refresh`() {
        enqueueExpiredThenRefreshed(accessToken = "access-2", refreshToken = "refresh-2")
        enqueueExpiredThenRefreshed(accessToken = "access-3", refreshToken = "refresh-3")

        val client = authenticatedClient()
        makeAuthenticatedCall(client)
        makeAuthenticatedCall(client)

        // Exchanges land in order: 401, refresh, retry, 401, refresh, retry.
        // Bounded: the no-arg takeRequest() blocks forever if the client makes
        // fewer calls than expected, which would hang an unattended run instead
        // of failing it.
        val refreshRequests = (1..6).map {
            requireNotNull(server.takeRequest(5, TimeUnit.SECONDS)) { "expected 6 requests, client made fewer" }
        }.filter { it.path == "/api/auth/refresh-student-token" }

        assertEquals("refresh-1", presentedRefreshToken(refreshRequests[0]))
        assertEquals("refresh-2", presentedRefreshToken(refreshRequests[1]))
    }

    /** After a double refresh the session must still be usable, not cleared. */
    @Test
    fun `keeps the session alive across a double refresh`() {
        enqueueExpiredThenRefreshed(accessToken = "access-2", refreshToken = "refresh-2")
        enqueueExpiredThenRefreshed(accessToken = "access-3", refreshToken = "refresh-3")

        val client = authenticatedClient()
        makeAuthenticatedCall(client)
        makeAuthenticatedCall(client)

        assertEquals(true, tokenManager.isLoggedIn())
        assertEquals("refresh-3", tokenManager.getRefreshToken())
    }

    /**
     * Rotation is off in production today, so the endpoint echoes the presented
     * token. Persisting that is a no-op and the session must survive it.
     */
    @Test
    fun `keeps working when the endpoint echoes the same refresh token`() {
        enqueueExpiredThenRefreshed(accessToken = "access-2", refreshToken = "refresh-1")

        makeAuthenticatedCall(authenticatedClient())

        assertEquals("refresh-1", tokenManager.getRefreshToken())
    }

    /**
     * A server that predates the rotation work omits the field entirely. Treating
     * that as "no token" and clearing storage would strand the device.
     */
    @Test
    fun `keeps the stored refresh token when the response omits one`() {
        enqueueExpiredThenRefreshed(accessToken = "access-2", refreshToken = null)

        makeAuthenticatedCall(authenticatedClient())

        assertEquals("refresh-1", tokenManager.getRefreshToken())
        assertEquals("access-2", tokenManager.getAccessToken())
    }
}
