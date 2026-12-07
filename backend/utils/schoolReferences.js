/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file schoolReferences.js
 * @description Checks that the course, sessions and periods a request links to a
 *              record all belong to the requester's school.
 * @module utils/schoolReferences
 *
 * Class and period routes took these ids from the request and only checked that
 * they existed (and for periods, not even the school). An admin could link
 * another school's course, terms or bell periods to their own class, and the
 * response, populated, read back the other school's names and times.
 */

const mongoose = require('mongoose');
const Course = require('../models/Course');
const Session = require('../models/Session');
const Period = require('../models/Period');

/** Whether a value is a single valid ObjectId (string or ObjectId). */
const isId = value => (typeof value === 'string' || value instanceof mongoose.Types.ObjectId)
    && mongoose.isValidObjectId(value);

/**
 * Find the first referenced record that is malformed or not the school's own.
 *
 * Absent fields are skipped; a null or empty course_id (clearing the course) is
 * allowed. Periods may be shared across schools, so a period counts as the
 * school's own when either its school_id or its school_ids names the school.
 *
 * @async
 * @function findForeignReference
 * @param {ObjectId|string} schoolMongoId - The requester's school
 * @param {Object} refs - Ids taken from the request
 * @param {*} [refs.course_id] - One course id
 * @param {*} [refs.session_ids] - A list of session ids
 * @param {*} [refs.period_ids] - A list of period ids
 * @returns {Promise<{status: number, message: string}|null>} The response to
 *          send (400 malformed, 404 not the school's), or null when all belong
 */
async function findForeignReference(schoolMongoId, { course_id, session_ids, period_ids }) {
    const school = new mongoose.Types.ObjectId(String(schoolMongoId));

    if (course_id !== undefined && course_id !== null && course_id !== '') {
        if (!isId(course_id)) {
            return { status: 400, message: 'course_id must be an id.' };
        }
        if (!(await Course.exists({ _id: course_id, school_id: school }))) {
            return { status: 404, message: 'Course not found.' };
        }
    }

    const lists = [
        ['session', session_ids, Session, { school_id: school }],
        ['period', period_ids, Period, { $or: [{ school_id: school }, { school_ids: school }] }]
    ];
    for (const [label, ids, Model, ownedBySchool] of lists) {
        if (ids === undefined || ids === null) continue;
        if (!Array.isArray(ids) || !ids.every(isId)) {
            return { status: 400, message: `${label}_ids must be a list of ids.` };
        }
        const unique = [...new Set(ids.map(String))];
        const owned = await Model.countDocuments({ _id: { $in: unique }, ...ownedBySchool });
        if (owned !== unique.length) {
            return { status: 404, message: `One or more ${label}s not found.` };
        }
    }
    return null;
}

module.exports = { findForeignReference };
