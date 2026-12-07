/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file NetworkModule.kt
 * @description Hilt DI module for networking layer (Retrofit, OkHttp, Gson, interceptors)
 * @module student/di
 */
package com.pawseapp.student.di

import com.pawseapp.student.BuildConfig
import com.pawseapp.student.data.api.*
import com.pawseapp.student.data.local.TokenManager
import com.pawseapp.student.data.repository.TimeRepository
import com.pawseapp.student.util.Constants
import com.google.gson.Gson
import com.google.gson.GsonBuilder
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.util.concurrent.TimeUnit
import javax.inject.Qualifier
import javax.inject.Singleton

/** Qualifier for the [OkHttpClient] that includes the Bearer token auth interceptor. */
@Qualifier
@Retention(AnnotationRetention.BINARY)
annotation class AuthInterceptorClient

/** Qualifier for the [OkHttpClient] with no authentication interceptor (used for login/refresh). */
@Qualifier
@Retention(AnnotationRetention.BINARY)
annotation class NoAuthClient

/**
 * Hilt module that provides all networking dependencies.
 *
 * Two OkHttp clients are provided:
 * - [NoAuthClient]: for unauthenticated endpoints (login, token refresh)
 * - [AuthInterceptorClient]: for authenticated endpoints (policies, schedule, compliance)
 *
 * Each Retrofit API service is bound to the appropriate client.
 */
@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {

    /** Provides a default [Gson] instance for JSON serialization/deserialization. */
    @Provides
    @Singleton
    fun provideGson(): Gson = GsonBuilder().create()

    /**
     * Provides an [HttpLoggingInterceptor] that logs full request/response bodies
     * in debug builds and nothing in release builds.
     */
    @Provides
    @Singleton
    fun provideLoggingInterceptor(): HttpLoggingInterceptor =
        HttpLoggingInterceptor().apply {
            level = if (BuildConfig.DEBUG)
                HttpLoggingInterceptor.Level.BODY
            else
                HttpLoggingInterceptor.Level.NONE
        }

    /**
     * Provides an OkHttp [Interceptor] that attaches a Bearer token header
     * and trusted X-Client-Timestamp to every outgoing request (matching iOS).
     *
     * @param tokenManager secure token storage
     * @param timeRepository trusted time service for request integrity
     * @return the auth interceptor
     */
    @Provides
    @Singleton
    fun provideAuthInterceptor(tokenManager: TokenManager, timeRepository: TimeRepository): Interceptor =
        Interceptor { chain ->
            val request = chain.request()
            val builder = request.newBuilder()
            val token = tokenManager.getAccessToken()
            if (token != null) {
                builder.header("Authorization", "Bearer $token")
            }
            // Trusted timestamp for request integrity (matches iOS X-Client-Timestamp)
            builder.header("X-Client-Timestamp", timeRepository.now().epochSecond.toString())
            chain.proceed(builder.build())
        }

    /**
     * Provides an [OkHttpClient] without authentication, used for login and token refresh calls.
     *
     * @param loggingInterceptor HTTP logging interceptor
     * @return unauthenticated OkHttp client
     */
    @Provides
    @Singleton
    @NoAuthClient
    fun provideNoAuthClient(
        loggingInterceptor: HttpLoggingInterceptor
    ): OkHttpClient =
        OkHttpClient.Builder()
            .connectTimeout(Constants.CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .readTimeout(Constants.READ_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .writeTimeout(Constants.WRITE_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .addInterceptor(loggingInterceptor)
            .build()

    /**
     * Provides an [OkHttpClient] with Bearer token authentication and automatic
     * token refresh via [TokenAuthenticator].
     *
     * @param loggingInterceptor HTTP logging interceptor
     * @param authInterceptor Bearer token interceptor
     * @param tokenManager secure token storage
     * @param authApiServiceProvider lazy provider to break circular dependency
     * @return authenticated OkHttp client
     */
    @Provides
    @Singleton
    @AuthInterceptorClient
    fun provideAuthClient(
        loggingInterceptor: HttpLoggingInterceptor,
        authInterceptor: Interceptor,
        tokenManager: TokenManager,
        authApiServiceProvider: dagger.Lazy<AuthApiService>
    ): OkHttpClient =
        OkHttpClient.Builder()
            .connectTimeout(Constants.CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .readTimeout(Constants.READ_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .writeTimeout(Constants.WRITE_TIMEOUT_SECONDS, TimeUnit.SECONDS)
            .addInterceptor(authInterceptor)
            .addInterceptor(loggingInterceptor)
            .authenticator(TokenAuthenticator(tokenManager) { authApiServiceProvider.get() })
            .build()

    /**
     * Provides the [AuthApiService] Retrofit interface (unauthenticated client).
     *
     * @param client unauthenticated OkHttp client
     * @param gson Gson instance
     * @return auth API service
     */
    @Provides
    @Singleton
    fun provideAuthApiService(
        @NoAuthClient client: OkHttpClient,
        gson: Gson
    ): AuthApiService =
        Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL + "/")
            .client(client)
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(AuthApiService::class.java)

    /**
     * Provides the [PolicyApiService] Retrofit interface (authenticated client).
     *
     * @param client authenticated OkHttp client
     * @param gson Gson instance
     * @return policy API service
     */
    @Provides
    @Singleton
    fun providePolicyApiService(
        @AuthInterceptorClient client: OkHttpClient,
        gson: Gson
    ): PolicyApiService =
        Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL + "/")
            .client(client)
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(PolicyApiService::class.java)

    /**
     * Provides the [ScheduleApiService] Retrofit interface (authenticated client).
     *
     * @param client authenticated OkHttp client
     * @param gson Gson instance
     * @return schedule API service
     */
    @Provides
    @Singleton
    fun provideScheduleApiService(
        @AuthInterceptorClient client: OkHttpClient,
        gson: Gson
    ): ScheduleApiService =
        Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL + "/")
            .client(client)
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(ScheduleApiService::class.java)

    /**
     * Provides the [UserApiService] Retrofit interface (authenticated client).
     *
     * @param client authenticated OkHttp client
     * @param gson Gson instance
     * @return user API service
     */
    @Provides
    @Singleton
    fun provideUserApiService(
        @AuthInterceptorClient client: OkHttpClient,
        gson: Gson
    ): UserApiService =
        Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL + "/")
            .client(client)
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(UserApiService::class.java)

    /**
     * Provides the [ComplianceApiService] Retrofit interface (authenticated client).
     *
     * @param client authenticated OkHttp client
     * @param gson Gson instance
     * @return compliance API service
     */
    @Provides
    @Singleton
    fun provideComplianceApiService(
        @AuthInterceptorClient client: OkHttpClient,
        gson: Gson
    ): ComplianceApiService =
        Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL + "/")
            .client(client)
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(ComplianceApiService::class.java)

    /**
     * Provides the [AnnouncementApiService] Retrofit interface (authenticated client).
     *
     * @param client authenticated OkHttp client
     * @param gson Gson instance
     * @return announcement API service
     */
    @Provides
    @Singleton
    fun provideAnnouncementApiService(
        @AuthInterceptorClient client: OkHttpClient,
        gson: Gson
    ): AnnouncementApiService =
        Retrofit.Builder()
            .baseUrl(BuildConfig.API_BASE_URL + "/")
            .client(client)
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(AnnouncementApiService::class.java)
}
