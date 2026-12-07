/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file DatabaseModule.kt
 * @description Hilt DI module for Room database and DAO providers
 * @module student/di
 */
package com.pawseapp.student.di

import android.content.Context
import androidx.room.Room
import com.pawseapp.student.data.db.PawseDatabase
import com.pawseapp.student.data.db.dao.CachedPolicyDao
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import javax.inject.Singleton

/**
 * Hilt module that provides the Room [PawseDatabase] and its DAO accessors.
 *
 * Installed in [SingletonComponent] to ensure a single database instance
 * across the entire application lifecycle.
 */
@Module
@InstallIn(SingletonComponent::class)
object DatabaseModule {

    /**
     * Provides the singleton Room [PawseDatabase] instance.
     *
     * @param context application context
     * @return the Room database
     */
    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): PawseDatabase =
        Room.databaseBuilder(
            context,
            PawseDatabase::class.java,
            "pawse_database"
        ).build()

    /**
     * Provides the [CachedPolicyDao] for offline policy cache operations.
     *
     * @param database the Room database instance
     * @return cached policy DAO
     */
    @Provides
    fun provideCachedPolicyDao(database: PawseDatabase): CachedPolicyDao =
        database.cachedPolicyDao()
}
