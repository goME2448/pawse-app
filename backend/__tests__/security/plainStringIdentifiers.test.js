/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file plainStringIdentifiers.test.js
 * @description The unauthenticated phone endpoints look records up by values
 *              straight from the request body. The app-wide guard refuses "$"
 *              operator keys, but a JSON list passes it, and Mongoose turns a
 *              list into "any of these" ($in) for a text field. One request to
 *              /reconnect-device could therefore try thousands of phone ids at
 *              once and get a 90-day session for whichever was enrolled. Each
 *              of these routes now accepts only plain strings.
 */

const { getApp } = require('../helpers/app');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithStudentEnrolled, createUser } = require('../helpers/factories');

useTestDB();

describe('Phone endpoints take identifiers only as plain strings', () => {
    let request;
    let setup;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        setup = await createTestSchoolWithStudentEnrolled();
        setup.device.active_enrollment_id = setup.deviceEnrollment._id;
        await setup.device.save();
    });

    it('reconnect refuses a list of phone ids', async () => {
        const guesses = ['guess-1', 'guess-2', setup.device.platform_device_id];

        const res = await request
            .post('/api/auth/reconnect-device')
            .send({ platform_device_id: guesses, platform: 'ios' });

        expect(res.status).toBe(400);
        expect(res.body.accessToken).toBeUndefined();
    });

    it('reconnect refuses a list of platforms', async () => {
        const res = await request
            .post('/api/auth/reconnect-device')
            .send({ platform_device_id: setup.device.platform_device_id, platform: ['ios', 'android'] });

        expect(res.status).toBe(400);
        expect(res.body.accessToken).toBeUndefined();
    });

    // Registration checks the onboarding token first today, so this case
    // pins the type check to run before any lookup.
    it('registration refuses a list of phone ids', async () => {
        const res = await request
            .post('/api/auth/register')
            .send({
                userId: setup.student.user_id,
                platform_device_id: [setup.device.platform_device_id],
                platform: 'ios',
                device_model: 'iPhone 15',
                os_version: '17.0',
                onboarding_session_token: 'not-checked-before-the-type'
            });

        expect(res.status).toBe(400);
    });

    it('onboarding verification refuses a list of student ids', async () => {
        const waiting = await createUser({
            user_type: 'student',
            school_id: setup.school._id,
            account_status: 'pending_verification',
            student_details: { student_id_school: 'S-42', onboarding_code: 'ABC123' }
        });

        const res = await request
            .post('/api/auth/verify-onboarding')
            .send({
                school_id: setup.school.school_id,
                student_id_school: ['S1', 'S2', waiting.student_details.student_id_school],
                onboarding_code: 'ABC123'
            });

        expect(res.status).toBe(400);
        expect(res.body.onboarding_session_token).toBeUndefined();
    });

    it('onboarding verification refuses a code that is not text', async () => {
        const res = await request
            .post('/api/auth/verify-onboarding')
            .send({ school_id: setup.school.school_id, onboarding_code: ['ABC123'] });

        expect(res.status).toBe(400);
    });

    it('a genuine reconnect still works', async () => {
        const res = await request
            .post('/api/auth/reconnect-device')
            .send({ platform_device_id: setup.device.platform_device_id, platform: 'ios' });

        expect(res.status).toBe(200);
        expect(res.body.accessToken).toBeDefined();
    });
});
