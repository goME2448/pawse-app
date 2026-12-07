/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file suspendedStudentsStayOut.test.js
 * @description A suspended or deactivated account stays out until an admin lets
 *              it back in. Three ways around that remained after the lockout
 *              work: a locked-out student holding an unused setup code could set
 *              up a phone and come out 'active'; every onboarding reset (teacher
 *              or admin) set the student to 'pending_setup', so a teacher could
 *              undo an admin's suspension; and the emailed-code login step saved
 *              a remembered-device record and cookie before refusing a locked-out
 *              account.
 *
 *              The shared test setup replaces the code-regeneration service and
 *              the login helper with stubs, which is how the reset path hid; this
 *              suite runs the real ones.
 */

jest.unmock('../../utils/onboardingCodeService');
jest.unmock('../../utils/loginHelper');

const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { getApp } = require('../helpers/app');
const { TEST_SECRET, teacherToken, adminToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createUser, createFullClassSetup, createTestSchoolWithAdmin } = require('../helpers/factories');
const TrustedDevice = require('../../models/TrustedDevice');
const User = require('../../models/User');

useTestDB();

describe('Suspended and deactivated students stay out', () => {
    let request;

    beforeAll(async () => {
        request = getApp();
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    });

    describe.each(['suspended', 'deactivated'])('a %s student with an unused setup code', (status) => {
        let school;
        let student;

        beforeEach(async () => {
            ({ school } = await createTestSchoolWithAdmin());
            student = await createUser({
                user_type: 'student',
                school_id: school._id,
                account_status: status,
                student_details: { onboarding_code: 'C0DE42', onboarding_code_used: false }
            });
        });

        it('cannot pass the setup-code check', async () => {
            const res = await request
                .post('/api/auth/verify-onboarding')
                .send({ school_id: school.school_id, onboarding_code: 'C0DE42' });

            expect(res.status).toBe(403);
            expect(res.body.onboarding_session_token).toBeUndefined();
        });

        it('cannot register a phone, and is not made active', async () => {
            const onboardingToken = jwt.sign({ mongoId: student._id, purpose: 'onboarding' }, TEST_SECRET, { expiresIn: '10m' });

            const res = await request
                .post('/api/auth/register')
                .send({
                    userId: student.user_id,
                    platform_device_id: `phone-${status}`,
                    platform: 'ios',
                    device_model: 'iPhone 15',
                    os_version: '18.0',
                    onboarding_session_token: onboardingToken
                });

            expect(res.status).toBe(403);
            expect(res.body.accessToken).toBeUndefined();
            expect((await User.findById(student._id)).account_status).toBe(status);
        });
    });

    describe('an onboarding reset does not lift a suspension', () => {
        let setup;

        beforeEach(async () => {
            setup = await createFullClassSetup();
            await User.updateOne({ _id: setup.student._id }, { account_status: 'suspended' });
        });

        const teacher = () => `Bearer ${teacherToken({
            userId: setup.teacher.user_id,
            mongoId: setup.teacher._id.toString(),
            schoolMongoId: setup.school._id.toString(),
            schoolId: setup.school.school_id
        })}`;
        const admin = () => `Bearer ${adminToken({
            mongoId: new mongoose.Types.ObjectId().toString(),
            schoolMongoId: setup.school._id.toString(),
            schoolId: setup.school.school_id
        })}`;

        it.each([
            ['teacher reset', () => request.post(`/api/teacher/students/${setup.student._id}/reset-onboarding`).set('Authorization', teacher())],
            ['teacher class regenerate', () => request.post(`/api/teacher/classes/${setup.classInstance._id}/regenerate-codes`)
                .set('Authorization', teacher()).send({ studentIds: [setup.student._id.toString()] })],
            ['teacher roster regenerate', () => request.post(`/api/teacher/students/classes/${setup.classInstance._id}/regenerate-codes`)
                .set('Authorization', teacher()).send({ studentIds: [setup.student._id.toString()] })],
            ['admin regenerate', () => request.post(`/api/admin/users/student/${setup.student._id}/regenerate-code`).set('Authorization', admin())]
        ])('%s leaves the student suspended', async (_label, reset) => {
            const res = await reset();

            expect(res.status).toBe(200);
            expect((await User.findById(setup.student._id)).account_status).toBe('suspended');
        });
    });

    describe('the emailed-code login step', () => {
        it('remembers no device for a suspended account', async () => {
            const { school } = await createTestSchoolWithAdmin();
            const teacherUser = await createUser({
                user_type: 'teacher',
                school_id: school._id,
                account_status: 'suspended',
                mfa_code: await bcrypt.hash('123456', 4),
                mfa_code_expires: new Date(Date.now() + 10 * 60 * 1000)
            });
            const mfaToken = jwt.sign({ mongoId: teacherUser._id, purpose: 'mfa' }, TEST_SECRET, { expiresIn: '10m' });

            const res = await request
                .post('/api/auth/login/verify-mfa')
                .send({ mfa_token: mfaToken, mfa_code: '123456' });

            expect(res.status).toBe(403);
            expect(res.headers['set-cookie']).toBeUndefined();
            expect(await TrustedDevice.countDocuments({ user_id: teacherUser._id })).toBe(0);
        });
    });
});
