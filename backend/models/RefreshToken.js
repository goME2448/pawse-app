/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file RefreshToken.js
 * @description JWT refresh token storage with automatic expiration cleanup.
 *              Enables long-lived sessions with short-lived access tokens.
 */

const mongoose = require('mongoose');
const Schema = mongoose.Schema;
const { v4: uuidv4 } = require('uuid');

/**
 * A used token's record (a "tombstone") is kept until the token's own expiry
 * date, and swept by the same `expires_at` index as live tokens.
 *
 * The tombstone is what lets a late replay be recognised: a used token
 * presented again outside the reuse grace means two parties held it, and
 * rotation ends every session the account has (`utils/tokenService.js`). Until
 * 2026-12-07 a second index deleted tombstones 24 hours after use, so a replay
 * after a day found nothing on file, got a plain refusal, and a thief who had
 * refreshed first stayed signed in.
 *
 * Detection still ends at the token's own expiry date. A token past it is
 * refused before rotation is consulted, and its record is swept, so an owner
 * who comes back even later has to sign in again while a thief who kept
 * refreshing keeps their session. Closing that too would mean keeping every
 * used token forever.
 *
 * Cost: one row per refresh, about 24 per active device per day at the
 * one-hour student access token, so up to roughly 2,200 per device over a
 * student refresh token's 90-day life (staff: 30 days).
 *
 * Deploying over an existing database: Mongoose builds new indexes but never
 * drops old ones, so the old `consumed_at_1` expiry index must be dropped by
 * hand (`db.refreshtokens.dropIndex('consumed_at_1')`) or it keeps deleting
 * tombstones after a day.
 */
const refreshTokenSchema = new Schema({
    token: { type: String, required: true, unique: true, index: true },
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    expires_at: { type: Date, required: true },

    /**
     * When rotation retired this token, or null while it is still usable.
     * A non-null value means the row is a tombstone: it authenticates nobody, it
     * only answers "what did this token become, and how long ago".
     */
    consumed_at: { type: Date, default: null },

    /**
     * The `token` value issued in this one's place, or null if never rotated.
     * Written in the same atomic update that sets `consumed_at`, so a second
     * presentation racing the first always finds a replacement to return.
     */
    replaced_by: { type: String, default: null },
}, { timestamps: true });

// Sweeps live tokens and tombstones alike at the token's own expiry date.
refreshTokenSchema.index({ "expires_at": 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('RefreshToken', refreshTokenSchema);