/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file nameEncryption.test.js
 * @description Student and staff names are stored as ciphertext, so a copy of
 *              the database (a leaked backup, a misconfigured Atlas user) no
 *              longer hands over the name of every child in the district. They
 *              used to be stored in plain text because the old encryption plugin
 *              broke six of eight ways the code reads users. This suite proves
 *              the ciphertext is really at rest and that every one of those ways
 *              still returns the real name.
 */

const mongoose = require('mongoose');
const { getApp } = require('../helpers/app');
const { adminToken, teacherToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const {
    createTestSchoolWithAdmin, createUser, createClassInstance, createEnrollment
} = require('../helpers/factories');
const User = require('../../models/User');
const Enrollment = require('../../models/Enrollment');
const TeacherNotification = require('../../models/TeacherNotification');
const { encryptPlaintextNames } = require('../../scripts/encryptUserNames');
const { PREFIX, encrypt, decrypt, loadKey, encryptedFieldsPlugin } = require('../../utils/fieldEncryption');

useTestDB();

/** The document exactly as MongoDB stores it, bypassing Mongoose. */
function rawUser(_id) {
    return mongoose.connection.db.collection('users').findOne({ _id });
}

describe('Names are encrypted at rest', () => {
    let school;
    let student;

    beforeEach(async () => {
        ({ school } = await createTestSchoolWithAdmin());
        student = await createUser({
            user_type: 'student',
            school_id: school._id,
            first_name: '  Zoe ',
            middle_name: 'Quinn',
            last_name: 'Adams'
        });
    });

    describe('what is stored', () => {
        it('stores ciphertext, and the plaintext appears nowhere in the stored document', async () => {
            const raw = await rawUser(student._id);

            expect(raw.first_name.startsWith(PREFIX)).toBe(true);
            expect(raw.middle_name.startsWith(PREFIX)).toBe(true);
            expect(raw.last_name.startsWith(PREFIX)).toBe(true);
            expect(JSON.stringify(raw)).not.toMatch(/Zoe|Quinn|Adams/);
        });

        it('encrypts the same name differently each time', async () => {
            const twin = await createUser({ user_type: 'student', school_id: school._id, first_name: 'Zoe', last_name: 'Adams' });

            const [a, b] = await Promise.all([rawUser(student._id), rawUser(twin._id)]);

            expect(a.first_name).not.toBe(b.first_name);
        });

        it('still trims names, and still refuses a blank required name', async () => {
            expect(decrypt((await rawUser(student._id)).first_name, 'User.first_name')).toBe('Zoe');

            await expect(createUser({ user_type: 'student', school_id: school._id, first_name: '   ' }))
                .rejects.toThrow(/first_name/);
        });
    });

    describe('every read path returns the real name', () => {
        it('hydrated documents and toJSON', async () => {
            const doc = await User.findById(student._id);

            expect(doc.first_name).toBe('Zoe');
            expect(doc.toJSON().last_name).toBe('Adams');
            expect(doc.toJSON().id).toBeUndefined();
        });

        it('.lean()', async () => {
            const doc = await User.findById(student._id).lean();

            expect([doc.first_name, doc.middle_name, doc.last_name]).toEqual(['Zoe', 'Quinn', 'Adams']);
        });

        it('.select() of just the name fields, hydrated and lean', async () => {
            const hydrated = await User.findById(student._id).select('first_name last_name');
            const lean = await User.find({ _id: student._id }).select('first_name last_name').lean();

            expect(hydrated.first_name).toBe('Zoe');
            expect(lean[0].last_name).toBe('Adams');
        });

        it('populate() from another collection, hydrated and lean', async () => {
            const cls = await createClassInstance({ school_id: school._id });
            await createEnrollment({ person_id: student._id, class_instance_id: cls._id });

            const hydrated = await Enrollment.findOne({ class_instance_id: cls._id }).populate('person_id', 'first_name last_name');
            const lean = await Enrollment.findOne({ class_instance_id: cls._id }).populate('person_id', 'first_name last_name').lean();

            expect(hydrated.person_id.first_name).toBe('Zoe');
            expect(hydrated.toJSON().person_id.last_name).toBe('Adams');
            expect(lean.person_id.first_name).toBe('Zoe');
        });

        it('findOneAndUpdate returning the new document, lean', async () => {
            const doc = await User.findOneAndUpdate({ _id: student._id }, { account_status: 'active' }, { new: true }).lean();

            expect(doc.last_name).toBe('Adams');
        });
    });

    describe('every write path encrypts', () => {
        it('save() after an edit', async () => {
            const doc = await User.findById(student._id);
            doc.first_name = 'Zelda';
            await doc.save();

            const raw = await rawUser(student._id);
            expect(raw.first_name.startsWith(PREFIX)).toBe(true);
            expect((await User.findById(student._id).lean()).first_name).toBe('Zelda');
        });

        it('updateOne and findOneAndUpdate', async () => {
            await User.updateOne({ _id: student._id }, { $set: { first_name: 'Robert' } });
            await User.findOneAndUpdate({ _id: student._id }, { last_name: 'Miller' });

            const raw = await rawUser(student._id);
            expect(JSON.stringify(raw)).not.toMatch(/Robert|Miller/);
            const doc = await User.findById(student._id).lean();
            expect([doc.first_name, doc.last_name]).toEqual(['Robert', 'Miller']);
        });

        it('bulkWrite insertOne and updateOne (the EdLink sync path)', async () => {
            const newId = new mongoose.Types.ObjectId();
            await User.bulkWrite([
                {
                    insertOne: {
                        document: {
                            _id: newId, first_name: 'Inserted', last_name: 'Person',
                            user_type: 'teacher', email_address: 'inserted@pawseapp.com',
                            auth_method: 'invite', account_status: 'pending_verification'
                        }
                    }
                },
                { updateOne: { filter: { _id: student._id }, update: { $set: { first_name: 'Synced' } } } }
            ]);

            const [rawNew, rawOld] = await Promise.all([rawUser(newId), rawUser(student._id)]);
            expect(JSON.stringify([rawNew, rawOld])).not.toMatch(/Inserted|Person|Synced/);
            expect((await User.findById(newId).lean()).first_name).toBe('Inserted');
            expect((await User.findById(student._id)).first_name).toBe('Synced');
        });

        it('does not double-encrypt a value that is already ciphertext for this field', async () => {
            const raw = await rawUser(student._id);
            await User.updateOne({ _id: student._id }, { $set: { first_name: raw.first_name } });

            expect((await User.findById(student._id).lean()).first_name).toBe('Zoe');
        });
    });

    describe('the database cannot be asked about names', () => {
        it('refuses to filter on a name instead of silently matching nothing', async () => {
            await expect(User.findOne({ first_name: 'Zoe' })).rejects.toThrow(/stored encrypted/);
            await expect(User.find({ $or: [{ last_name: /Ad/ }, { user_type: 'x' }] })).rejects.toThrow(/stored encrypted/);
        });

        it('refuses to sort on a name instead of returning ciphertext order', async () => {
            await expect(User.find({ school_id: school._id }).sort({ last_name: 1 })).rejects.toThrow(/stored encrypted/);
        });
    });

    describe('tampering and keys', () => {
        it('rejects a ciphertext moved from one field into another', async () => {
            const raw = await rawUser(student._id);
            await mongoose.connection.db.collection('users').updateOne({ _id: student._id }, { $set: { last_name: raw.first_name } });

            const doc = await User.findById(student._id);
            expect(() => doc.last_name).toThrow(/Could not decrypt User.last_name/);
        });

        it('rejects a ciphertext produced under another key', () => {
            const value = encrypt('Zoe', 'User.first_name');
            const original = process.env.ENCRYPTION_KEY;
            process.env.ENCRYPTION_KEY = Buffer.alloc(32, 0x11).toString('base64');
            try {
                expect(() => decrypt(value, 'User.first_name')).toThrow(/wrong ENCRYPTION_KEY/);
            } finally {
                process.env.ENCRYPTION_KEY = original;
            }
        });

        it('still reads a row written before encryption, so the migration can run after deploy', async () => {
            await mongoose.connection.db.collection('users').updateOne({ _id: student._id }, { $set: { first_name: 'Legacy' } });

            expect((await User.findById(student._id)).first_name).toBe('Legacy');
            expect((await User.findById(student._id).lean()).first_name).toBe('Legacy');
        });

        it('stops the server at boot, when the models load, if the key is missing', () => {
            const original = process.env.ENCRYPTION_KEY;
            delete process.env.ENCRYPTION_KEY;
            try {
                const schema = new mongoose.Schema({ first_name: String });
                expect(() => schema.plugin(encryptedFieldsPlugin, { modelName: 'Probe', fields: ['first_name'] }))
                    .toThrow(/ENCRYPTION_KEY is not set/);
            } finally {
                process.env.ENCRYPTION_KEY = original;
            }
        });

        it.each([
            ['missing', ''],
            ['not base64 of 32 bytes', 'your_32_byte_base64_encryption_key'],
            ['16 bytes', Buffer.alloc(16, 1).toString('base64')]
        ])('refuses a %s ENCRYPTION_KEY without echoing it', (_label, value) => {
            const original = process.env.ENCRYPTION_KEY;
            process.env.ENCRYPTION_KEY = value;
            try {
                expect(() => loadKey()).toThrow(/ENCRYPTION_KEY/);
                if (value) {
                    try { loadKey(); } catch (error) { expect(error.message).not.toContain(value); }
                }
            } finally {
                process.env.ENCRYPTION_KEY = original;
            }
        });
    });
});

describe('Routes that order or search people by name', () => {
    let request;
    let school;
    let token;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        ({ school } = await createTestSchoolWithAdmin());
        token = adminToken({ schoolMongoId: school._id.toString(), schoolId: school.school_id });
        for (const [first, last] of [['zoe', 'Adams'], ['Alice', 'Zimmerman'], ['Bob', 'miller'], ['Amy', 'Miller']]) {
            await createUser({ user_type: 'student', school_id: school._id, first_name: first, last_name: last });
        }
    });

    it('the admin user list comes back in last-then-first name order, page by page', async () => {
        const page1 = await request
            .get('/api/admin/users?userType=student&limit=2&page=1')
            .set('Authorization', `Bearer ${token}`);
        const page2 = await request
            .get('/api/admin/users?userType=student&limit=2&page=2')
            .set('Authorization', `Bearer ${token}`);

        expect(page1.status).toBe(200);
        const names = [...page1.body.data, ...page2.body.data].map(u => `${u.first_name} ${u.last_name}`);
        expect(names).toEqual(['zoe Adams', 'Amy Miller', 'Bob miller', 'Alice Zimmerman']);
        expect(page1.body.pagination.total).toBe(4);
    });

    it('student search matches part of a name, case-insensitively', async () => {
        const res = await request
            .get('/api/admin/users/search-students?search=MILL')
            .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(200);
        expect(res.body.map(s => s.firstName)).toEqual(['Amy', 'Bob']);
    });

    it('student search does not match the ciphertext', async () => {
        const res = await request
            .get(`/api/admin/users/search-students?search=${encodeURIComponent(PREFIX)}`)
            .set('Authorization', `Bearer ${token}`);

        expect(res.status).toBe(200);
        expect(res.body).toEqual([]);
    });
});

describe('Teacher alerts, which embed the student\'s name', () => {
    it('stores the title encrypted and keeps no plaintext copy of the name', async () => {
        const { school } = await createTestSchoolWithAdmin();
        const teacher = await createUser({ user_type: 'teacher', school_id: school._id });
        const student = await createUser({ user_type: 'student', school_id: school._id, first_name: 'Zoe', last_name: 'Adams' });

        await TeacherNotification.createComplianceAlert({
            teacherId: teacher._id, schoolId: school._id, studentId: student._id,
            studentName: 'Zoe Adams', violationType: 'permissions', reason: 'Screen Time revoked'
        });

        const raw = await mongoose.connection.db.collection('teachernotifications').findOne({ student_id: student._id });
        expect(raw.title.startsWith(PREFIX)).toBe(true);
        expect(JSON.stringify(raw)).not.toMatch(/Zoe|Adams/);

        const res = await getApp()
            .get('/api/teacher/notifications')
            .set('Authorization', `Bearer ${teacherToken({ mongoId: teacher._id.toString(), schoolMongoId: school._id.toString() })}`);
        expect(res.status).toBe(200);
        expect(res.body.notifications[0].title).toBe('Zoe Adams disabled Screen Time');
        expect(res.body.notifications[0].student_id.first_name).toBe('Zoe');
    });
});

describe('Migrating names stored before encryption (scripts/encryptUserNames.js)', () => {
    let db;
    let ids;

    beforeEach(async () => {
        db = mongoose.connection.db;
        ids = [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()];
        await db.collection('users').insertMany([
            { _id: ids[0], user_id: 'legacy-1', user_type: 'student', first_name: 'Zoe', middle_name: 'Quinn', last_name: 'Adams' },
            { _id: ids[1], user_id: 'legacy-2', user_type: 'student', first_name: 'Bob', last_name: 'Miller' }
        ]);
        await db.collection('teachernotifications').insertOne({
            student_id: ids[0], title: 'Zoe Adams is non-compliant', details: { student_name: 'Zoe Adams', period_name: 'P1' }
        });
    });

    it('a dry run counts and writes nothing', async () => {
        const report = await encryptPlaintextNames(db);

        expect(report.users.toConvert).toBe(2);
        expect(report.teachernotifications.toConvert).toBe(1);
        expect((await db.collection('users').findOne({ _id: ids[0] })).first_name).toBe('Zoe');
    });

    it('--apply encrypts every plaintext name, and the app reads them back', async () => {
        const report = await encryptPlaintextNames(db, { apply: true });

        expect(report.users.converted).toBe(2);
        const raw = await db.collection('users').find({ _id: { $in: ids } }).toArray();
        const notification = await db.collection('teachernotifications').findOne({ student_id: ids[0] });
        expect(JSON.stringify([raw, notification])).not.toMatch(/Zoe|Quinn|Adams|Bob|Miller/);
        expect(notification.details.period_name).toBe('P1');

        const zoe = await User.findById(ids[0]).lean();
        expect([zoe.first_name, zoe.middle_name, zoe.last_name]).toEqual(['Zoe', 'Quinn', 'Adams']);
        expect((await TeacherNotification.findOne({ student_id: ids[0] })).title).toBe('Zoe Adams is non-compliant');
    });

    it('is safe to run twice', async () => {
        await encryptPlaintextNames(db, { apply: true });
        const before = await db.collection('users').findOne({ _id: ids[0] });

        const second = await encryptPlaintextNames(db, { apply: true });

        expect(second.users.toConvert).toBe(0);
        expect((await db.collection('users').findOne({ _id: ids[0] })).first_name).toBe(before.first_name);
    });
});
