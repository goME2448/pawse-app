/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file FakeSharedPreferences.kt
 * @description In-memory [SharedPreferences] so JVM unit tests can drive the real TokenManager
 * @module student/testing
 */
package com.pawseapp.student.testing

import android.content.SharedPreferences

/**
 * An in-memory [SharedPreferences] backed by a plain map.
 *
 * Production storage is `EncryptedSharedPreferences`, which needs the Android
 * Keystore and therefore a device. Faking at the [SharedPreferences] seam keeps
 * the real [com.pawseapp.student.data.local.TokenManager] — its key names, its
 * read-back behaviour, its `apply()` semantics — under test, and swaps out only
 * the part that cannot run on the JVM.
 *
 * Values are stored as `Any?` and read back with an unchecked cast, matching the
 * real implementation's behaviour of returning the default when a key is absent.
 */
class FakeSharedPreferences : SharedPreferences {

    private val values = mutableMapOf<String, Any?>()

    /** Reads [key] as [T], falling back to [defValue] when absent or of another type. */
    private inline fun <reified T> read(key: String, defValue: T): T =
        values[key] as? T ?: defValue

    override fun getAll(): MutableMap<String, *> = values.toMutableMap()

    override fun getString(key: String, defValue: String?): String? = read(key, defValue)

    override fun getStringSet(key: String, defValues: MutableSet<String>?): MutableSet<String>? =
        read(key, defValues)

    override fun getInt(key: String, defValue: Int): Int = read(key, defValue)

    override fun getLong(key: String, defValue: Long): Long = read(key, defValue)

    override fun getFloat(key: String, defValue: Float): Float = read(key, defValue)

    override fun getBoolean(key: String, defValue: Boolean): Boolean = read(key, defValue)

    override fun contains(key: String): Boolean = values.containsKey(key)

    override fun edit(): SharedPreferences.Editor = FakeEditor()

    /** No listener support: nothing under test observes preference changes. */
    override fun registerOnSharedPreferenceChangeListener(
        listener: SharedPreferences.OnSharedPreferenceChangeListener?
    ) = Unit

    override fun unregisterOnSharedPreferenceChangeListener(
        listener: SharedPreferences.OnSharedPreferenceChangeListener?
    ) = Unit

    /**
     * Editor that stages writes and applies them on [apply] or [commit].
     *
     * Staging rather than writing straight through matters: it means a test would
     * catch production code that builds up an edit and then forgets to apply it.
     */
    private inner class FakeEditor : SharedPreferences.Editor {

        private val staged = mutableMapOf<String, Any?>()
        private val removed = mutableSetOf<String>()
        private var clearRequested = false

        // Returns `this` explicitly rather than via the stdlib `apply` scope function,
        // which reads ambiguously next to this class's own `apply()` override.
        private fun stage(key: String, value: Any?): SharedPreferences.Editor {
            staged[key] = value
            removed.remove(key)
            return this
        }

        override fun putString(key: String, value: String?) = stage(key, value)

        override fun putStringSet(key: String, values: MutableSet<String>?) = stage(key, values)

        override fun putInt(key: String, value: Int) = stage(key, value)

        override fun putLong(key: String, value: Long) = stage(key, value)

        override fun putFloat(key: String, value: Float) = stage(key, value)

        override fun putBoolean(key: String, value: Boolean) = stage(key, value)

        override fun remove(key: String): SharedPreferences.Editor {
            removed.add(key)
            staged.remove(key)
            return this
        }

        override fun clear(): SharedPreferences.Editor {
            clearRequested = true
            return this
        }

        override fun commit(): Boolean {
            apply()
            return true
        }

        override fun apply() {
            if (clearRequested) values.clear()
            removed.forEach { values.remove(it) }
            values.putAll(staged)
        }
    }
}
