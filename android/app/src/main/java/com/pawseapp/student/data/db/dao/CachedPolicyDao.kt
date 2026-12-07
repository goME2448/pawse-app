/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file CachedPolicyDao.kt
 * @description Room DAO for cached policy CRUD operations
 * @module student/data/db/dao
 */
package com.pawseapp.student.data.db.dao

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import com.pawseapp.student.data.db.entity.CachedPolicyEntity

/**
 * Data Access Object for [CachedPolicyEntity].
 * Provides insert, query-by-date, and cleanup operations for cached policy data.
 */
@Dao
interface CachedPolicyDao {

    /**
     * Inserts or replaces a cached policy entry.
     *
     * @param entity The cached policy entity to insert.
     */
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(entity: CachedPolicyEntity)

    /**
     * Retrieves a cached policy entry for the given date.
     *
     * @param date The date string (e.g. "2026-02-16") to look up.
     * @return The cached entity, or null if none exists for that date.
     */
    @Query("SELECT * FROM cached_policies WHERE date = :date LIMIT 1")
    suspend fun getByDate(date: String): CachedPolicyEntity?

    /**
     * Deletes all cached policy entries except for the specified date.
     * Used to keep only today's cache and prune stale data.
     *
     * @param keepDate The date string to preserve.
     */
    @Query("DELETE FROM cached_policies WHERE date != :keepDate")
    suspend fun deleteOldEntries(keepDate: String)
}
