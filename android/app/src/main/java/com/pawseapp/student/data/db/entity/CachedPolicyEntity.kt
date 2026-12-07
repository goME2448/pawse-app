/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file CachedPolicyEntity.kt
 * @description Room entity for locally cached scheduled policy data
 * @module student/data/db/entity
 */
package com.pawseapp.student.data.db.entity

import androidx.room.Entity
import androidx.room.PrimaryKey

/** Room entity representing a cached day's scheduled policy JSON, keyed by date string. */
@Entity(tableName = "cached_policies")
data class CachedPolicyEntity(
    @PrimaryKey
    val date: String,
    val json: String,
    val updatedAt: Long = System.currentTimeMillis()
)
