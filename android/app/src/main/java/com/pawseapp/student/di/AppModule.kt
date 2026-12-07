/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file AppModule.kt
 * @description Hilt DI module providing encrypted SharedPreferences and the AES-256 MasterKey
 * @module student/di
 */
package com.pawseapp.student.di

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.pawseapp.student.util.Constants
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import java.io.File
import javax.inject.Singleton

/**
 * Hilt module that provides application-level dependencies for secure storage.
 *
 * Installed in [SingletonComponent] so that the [MasterKey] and
 * [EncryptedSharedPreferences] instances live for the entire app lifecycle.
 */
@Module
@InstallIn(SingletonComponent::class)
object AppModule {

    /**
     * Provides an AES-256-GCM [MasterKey] used to encrypt SharedPreferences.
     *
     * @param context application context
     * @return the master encryption key
     */
    @Provides
    @Singleton
    fun provideMasterKey(@ApplicationContext context: Context): MasterKey =
        MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()

    /**
     * Provides an [EncryptedSharedPreferences] instance backed by the given [MasterKey].
     *
     * Keys are encrypted with AES-256-SIV and values with AES-256-GCM.
     *
     * @param context application context
     * @param masterKey the AES-256 master key
     * @return encrypted SharedPreferences
     */
    /**
     * Provides an [EncryptedSharedPreferences] instance backed by the given [MasterKey].
     *
     * If the encrypted prefs file exists but the MasterKey is missing or corrupted
     * (e.g., after a block-level device clone where the file transferred but the
     * Android Keystore key did not), deletes the corrupted file and creates a fresh one.
     * The student will land at onboarding instead of a crash loop.
     */
    @Provides
    @Singleton
    fun provideEncryptedSharedPreferences(
        @ApplicationContext context: Context,
        masterKey: MasterKey
    ): SharedPreferences {
        try {
            return EncryptedSharedPreferences.create(
                context,
                Constants.PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        } catch (e: Exception) {
            Log.e("AppModule", "EncryptedSharedPreferences corrupted — clearing and recreating", e)
            // Delete the corrupted prefs file so we can start fresh
            File(context.filesDir.parent, "shared_prefs/${Constants.PREFS_NAME}.xml").delete()
            return EncryptedSharedPreferences.create(
                context,
                Constants.PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        }
    }
}
