/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file encryptUserNames.js
 * @description One-off migration: encrypt the names that were stored in plain
 *              text before field encryption was switched on.
 * @module scripts/encryptUserNames
 *
 * Converts, in place:
 *   - users.first_name / middle_name / last_name
 *   - teachernotifications.title (which embeds the student's name), and drops
 *     teachernotifications.details.student_name, a plaintext copy nothing reads
 *
 * Usage (from backend/, with ENCRYPTION_KEY and MONGO_URI in the env file):
 *   node scripts/encryptUserNames.js           # dry run: counts only, writes nothing
 *   node scripts/encryptUserNames.js --apply   # encrypt
 *
 * Safe to run while the app is serving traffic (it reads both forms), and safe
 * to run again (rows already encrypted are skipped). Each write is conditional
 * on the value it read, so a name edited mid-run is left for the next run
 * rather than overwritten. It prints counts, never names.
 *
 * Use the SAME ENCRYPTION_KEY the server runs with: rows encrypted under any
 * other key become unreadable.
 */

const { PREFIX, encryptForStorage } = require('../utils/fieldEncryption');

const BATCH_SIZE = 500;

/** The collections and fields this migration converts. */
const TARGETS = [
    { collection: 'users', modelName: 'User', fields: ['first_name', 'middle_name', 'last_name'] },
    { collection: 'teachernotifications', modelName: 'TeacherNotification', fields: ['title'], unset: ['details.student_name'] }
];

/**
 * Whether a stored value is plaintext that still needs encrypting.
 *
 * @param {*} value - Stored field value
 * @returns {boolean}
 */
function needsEncrypting(value) {
    return typeof value === 'string' && value.trim() !== '' && !value.startsWith(PREFIX);
}

/**
 * Encrypt every plaintext name in the given database.
 *
 * @async
 * @function encryptPlaintextNames
 * @param {import('mongodb').Db} db - Native driver database handle
 * @param {Object} [options]
 * @param {boolean} [options.apply=false] - Write the changes; otherwise only count
 * @returns {Promise<Object<string, {scanned: number, toConvert: number, converted: number}>>}
 *          Per-collection counts
 */
async function encryptPlaintextNames(db, { apply = false } = {}) {
    const report = {};

    for (const target of TARGETS) {
        const collection = db.collection(target.collection);
        const stats = { scanned: 0, toConvert: 0, converted: 0 };
        report[target.collection] = stats;

        const plaintextFilter = {
            $or: [
                ...target.fields.map(field => ({ [field]: { $type: 'string', $not: new RegExp(`^${PREFIX}`) } })),
                ...(target.unset || []).map(field => ({ [field]: { $exists: true } }))
            ]
        };
        const projection = Object.fromEntries([...target.fields, ...(target.unset || [])].map(f => [f, 1]));
        const cursor = collection.find(plaintextFilter, { projection });

        let ops = [];
        for await (const doc of cursor) {
            stats.scanned++;
            const filter = { _id: doc._id };
            const $set = {};
            for (const field of target.fields) {
                if (needsEncrypting(doc[field])) {
                    filter[field] = doc[field];
                    $set[field] = encryptForStorage(doc[field], `${target.modelName}.${field}`);
                }
            }
            const $unset = {};
            for (const path of target.unset || []) {
                const [parent, child] = path.split('.');
                if (doc[parent] && Object.prototype.hasOwnProperty.call(doc[parent], child)) {
                    $unset[path] = '';
                }
            }
            if (!Object.keys($set).length && !Object.keys($unset).length) {
                continue;
            }
            stats.toConvert++;
            const update = {};
            if (Object.keys($set).length) update.$set = $set;
            if (Object.keys($unset).length) update.$unset = $unset;
            ops.push({ updateOne: { filter, update } });

            if (apply && ops.length >= BATCH_SIZE) {
                stats.converted += (await collection.bulkWrite(ops, { ordered: false })).modifiedCount;
                ops = [];
            }
        }
        if (apply && ops.length) {
            stats.converted += (await collection.bulkWrite(ops, { ordered: false })).modifiedCount;
        }
    }

    return report;
}

/**
 * CLI entry point.
 *
 * @async
 * @function main
 */
async function main() {
    require('../config/secrets').loadEnvironment();
    const mongoose = require('mongoose');
    const apply = process.argv.includes('--apply');

    if (!process.env.MONGO_URI) {
        console.error('MONGO_URI is not set.');
        process.exitCode = 1;
        return;
    }

    await mongoose.connect(process.env.MONGO_URI);
    try {
        const report = await encryptPlaintextNames(mongoose.connection.db, { apply });
        for (const [collection, stats] of Object.entries(report)) {
            console.log(`${collection}: ${stats.toConvert} of ${stats.scanned} scanned need encrypting` +
                (apply ? `, ${stats.converted} encrypted` : ''));
        }
        if (!apply) {
            console.log('Dry run: nothing written. Re-run with --apply to encrypt.');
        }
    } finally {
        await mongoose.disconnect();
    }
}

if (require.main === module) {
    main().catch(error => {
        console.error('Migration failed:', error.message);
        process.exitCode = 1;
    });
}

module.exports = { encryptPlaintextNames };
