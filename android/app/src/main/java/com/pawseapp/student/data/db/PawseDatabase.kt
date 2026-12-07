/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file PawseDatabase.kt
 * @description Room database definition for the Pawse student app
 * @module student/data/db
 */
package com.pawseapp.student.data.db

import androidx.room.Database
import androidx.room.RoomDatabase
import com.pawseapp.student.data.db.dao.CachedPolicyDao
import com.pawseapp.student.data.db.entity.CachedPolicyEntity

/**
 * Room database for the Pawse student app.
 * Currently stores cached policy data for offline access.
 */
@Database(
    entities = [CachedPolicyEntity::class],
    version = 1,
    exportSchema = false
)
abstract class PawseDatabase : RoomDatabase() {
    /** Provides access to the cached policy data access object. */
    abstract fun cachedPolicyDao(): CachedPolicyDao
}
