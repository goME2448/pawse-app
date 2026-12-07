/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file sharedUserWrites.test.js
 * @description An admin may change only the users whose home school is theirs.
 *              EdLink district sync gives a person who works at two schools a
 *              `school_ids` list naming both, while their tokens are scoped to
 *              their home `school_id`. The admin user routes matched writes on
 *              `school_ids`, so an admin of school A could edit a teacher whose
 *              home is school B: promote them to admin, point their email at an
 *              attacker, send the reset link, and log in as an admin of B. The
 *              same routes also let an admin turn a student into staff.
 */

const mongoose = require('mongoose');
const { getApp } = require('../helpers/app');
const { adminToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin, createUser } = require('../helpers/factories');
const User = require('../../models/User');

useTestDB();

describe('Admin writes are scoped to the target\'s home school', () => {
    let request;
    let schoolA;
    let schoolB;
    let adminA;
    let sharedTeacher;
    let sharedStudent;

    beforeAll(async () => {
        request = getApp();
        // Several of these routes run in a transaction, and the in-memory
        // replica set gives a transaction 5 ms to take its lock. Mongoose builds
        // each collection's indexes in the background after connecting, and a
        // transaction that lands on a collection mid-build fails with "Unable to
        // acquire IX lock" (a 500). Wait for every build to finish first.
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    });

    beforeEach(async () => {
        ({ school: schoolA, admin: adminA } = await createTestSchoolWithAdmin());
        ({ school: schoolB } = await createTestSchoolWithAdmin());

        // Home school B, also a member of A (as EdLink's district sync writes it).
        sharedTeacher = await createUser({
            user_type: 'teacher',
            school_id: schoolB._id,
            school_ids: [schoolB._id, schoolA._id],
            email_address: 'shared-teacher@pawseapp.com'
        });
        sharedStudent = await createUser({
            user_type: 'student',
            school_id: schoolB._id,
            school_ids: [schoolB._id, schoolA._id]
        });
    });

    function tokenForAdminA() {
        return adminToken({
            mongoId: adminA._id.toString(),
            schoolMongoId: schoolA._id.toString(),
            schoolId: schoolA.school_id
        });
    }

    it('cannot promote another school\'s teacher to admin and take their email', async () => {
        const res = await request
            .put(`/api/admin/users/${sharedTeacher._id}`)
            .set('Authorization', `Bearer ${tokenForAdminA()}`)
            .send({ firstName: 'x', lastName: 'x', email: 'attacker@example.com', userType: 'admin', account_status: 'active' });

        expect(res.status).toBe(404);
        const after = await User.findById(sharedTeacher._id);
        expect(after.user_type).toBe('teacher');
        expect(after.email_address).toBe('shared-teacher@pawseapp.com');
    });

    it('cannot send another school\'s teacher a password-reset link', async () => {
        const res = await request
            .post(`/api/admin/users/${sharedTeacher._id}/send-reset`)
            .set('Authorization', `Bearer ${tokenForAdminA()}`);

        expect(res.status).toBe(404);
        const after = await User.findById(sharedTeacher._id).select('+password_reset_token');
        expect(after.password_reset_token).toBeUndefined();
    });

    it('cannot delete another school\'s student', async () => {
        const res = await request
            .delete(`/api/admin/users/${sharedStudent._id}`)
            .set('Authorization', `Bearer ${tokenForAdminA()}`);

        expect(res.status).toBe(404);
        expect(await User.findById(sharedStudent._id)).not.toBeNull();
    });

    it('cannot suspend another school\'s student', async () => {
        const res = await request
            .put(`/api/admin/users/student/${sharedStudent._id}`)
            .set('Authorization', `Bearer ${tokenForAdminA()}`)
            .send({ firstName: 'x', lastName: 'x', gradeLevel: '09', account_status: 'suspended' });

        expect(res.status).toBe(404);
        const after = await User.findById(sharedStudent._id);
        expect(after.account_status).toBe('active');
    });

    it('cannot regenerate another school\'s student\'s onboarding code', async () => {
        const res = await request
            .post(`/api/admin/users/student/${sharedStudent._id}/regenerate-code`)
            .set('Authorization', `Bearer ${tokenForAdminA()}`);

        expect(res.status).toBe(404);
    });

    it('does not wipe another school\'s students in a delete-all', async () => {
        await request
            .delete('/api/admin/users/all-students')
            .set('Authorization', `Bearer ${tokenForAdminA()}`);

        expect(await User.findById(sharedStudent._id)).not.toBeNull();
    });

    it('cannot turn its own student into an admin', async () => {
        const ownStudent = await createUser({ user_type: 'student', school_id: schoolA._id });

        const res = await request
            .put(`/api/admin/users/${ownStudent._id}`)
            .set('Authorization', `Bearer ${tokenForAdminA()}`)
            .send({ firstName: 'x', lastName: 'x', email: 'kid@example.com', userType: 'admin', account_status: 'active' });

        expect(res.status).toBe(404);
        const after = await User.findById(ownStudent._id);
        expect(after.user_type).toBe('student');
    });

    it('can still edit its own teacher', async () => {
        const ownTeacher = await createUser({ user_type: 'teacher', school_id: schoolA._id });

        const res = await request
            .put(`/api/admin/users/${ownTeacher._id}`)
            .set('Authorization', `Bearer ${tokenForAdminA()}`)
            .send({ firstName: 'New', lastName: 'Name', email: 'own-teacher@example.com', userType: 'teacher', account_status: 'active' });

        expect(res.status).toBe(200);
        expect(res.body.first_name).toBe('New');
    });
});
