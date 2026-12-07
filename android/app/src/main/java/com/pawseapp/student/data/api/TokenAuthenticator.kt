/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TokenAuthenticator.kt
 * @description OkHttp Authenticator that automatically refreshes expired JWT access tokens
 * @module student/data/api
 */
package com.pawseapp.student.data.api

import com.pawseapp.student.data.local.TokenManager
import com.pawseapp.student.data.model.RefreshTokenRequest
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import okhttp3.Authenticator
import okhttp3.Request
import okhttp3.Response
import okhttp3.Route

/**
 * OkHttp [Authenticator] that handles automatic JWT token refresh on 401 responses.
 *
 * Uses a [Mutex] to ensure only one concurrent token refresh occurs at a time.
 * If a refresh fails or no refresh token is available, the session is cleared
 * and the request is not retried.
 *
 * @param tokenManager Manages local storage of access and refresh tokens.
 * @param authApiService Lazy provider for the [AuthApiService] to avoid circular dependency.
 */
class TokenAuthenticator(
    private val tokenManager: TokenManager,
    private val authApiService: () -> AuthApiService
) : Authenticator {

    private val mutex = Mutex()

    /**
     * Called by OkHttp when a 401 response is received. Attempts to refresh
     * the access token and retry the original request.
     *
     * @param route The route to the server (may be null).
     * @param response The 401 response that triggered authentication.
     * @return A new [Request] with an updated Authorization header, or null to give up.
     */
    override fun authenticate(route: Route?, response: Response): Request? {
        // Don't retry if we've already tried once
        if (response.request.header("X-Retry-Auth") != null) {
            return null
        }

        return runBlocking {
            mutex.withLock {
                // Check if another thread already refreshed the token
                val currentToken = tokenManager.getAccessToken()
                val requestToken = response.request.header("Authorization")
                    ?.removePrefix("Bearer ")

                if (currentToken != null && currentToken != requestToken) {
                    // Token was already refreshed by another request
                    return@runBlocking response.request.newBuilder()
                        .header("Authorization", "Bearer $currentToken")
                        .header("X-Retry-Auth", "true")
                        .build()
                }

                // Attempt to refresh
                val refreshToken = tokenManager.getRefreshToken() ?: run {
                    tokenManager.invalidateSession()
                    return@runBlocking null
                }

                try {
                    // Retry on transient server errors (5xx, network) before giving up.
                    // Only auth failures (4xx) should trigger logout.
                    val maxRetries = 3
                    var lastAttemptCode = 0

                    for (attempt in 1..maxRetries) {
                        try {
                            val refreshResponse = authApiService().refreshToken(
                                RefreshTokenRequest(refreshToken)
                            )
                            lastAttemptCode = refreshResponse.code()

                            if (refreshResponse.isSuccessful) {
                                val body = refreshResponse.body()
                                val newAccessToken = body?.accessToken
                                if (newAccessToken != null) {
                                    // Store the refresh token the server just handed back, not
                                    // the one we presented. The backend rotates on every use: the
                                    // presented token is already retired, so re-saving it would
                                    // make the NEXT refresh fail and force a QR re-enrollment.
                                    // Falls back to the presented token when the field is absent,
                                    // which is how a server predating rotation replies.
                                    val activeRefreshToken = body.refreshToken ?: refreshToken
                                    tokenManager.saveTokens(newAccessToken, activeRefreshToken)
                                    return@runBlocking response.request.newBuilder()
                                        .header("Authorization", "Bearer $newAccessToken")
                                        .header("X-Retry-Auth", "true")
                                        .build()
                                }
                            }

                            // 4xx = auth failure, don't retry
                            if (lastAttemptCode in 400..499) {
                                tokenManager.invalidateSession()
                                return@runBlocking null
                            }

                            // 5xx = server error, retry after backoff
                            if (attempt < maxRetries) {
                                delay(attempt * 2000L)
                            }
                        } catch (retryError: Exception) {
                            // Network error, retry after backoff
                            if (attempt < maxRetries) {
                                delay(attempt * 2000L)
                            }
                        }
                    }

                    // Exhausted retries on transient errors — don't logout.
                    // The next API call will trigger another refresh attempt.
                    null
                } catch (e: Exception) {
                    // Unexpected error in the retry loop itself — don't logout
                    null
                }
            }
        }
    }
}
