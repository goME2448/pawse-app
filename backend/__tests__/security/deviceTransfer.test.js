/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file deviceTransfer.test.js
 * @description Moving a student's enrollment to a new phone. The route crashed
 *              on every call (it used mongoose without importing it), which
 *              broke the iOS app's transfer flow and hid what it would allow
 *              once fixed: any logged-in account, and re-binding a phone that
 *              is enrolled to a different student, so that student's
 *              compliance pushes would go to the caller.
 */

const mongoose = require('mongoose');
const { getApp } = require('../helpers/app');
const { studentToken, teacherToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin, createUser, createDevice, createDeviceEnrollment } = require('../helpers/factories');
const Device = require('../../models/Device');
const DeviceEnrollment = require('../../models/DeviceEnrollment');

useTestDB();

describe('Device transfer', () => {
    let request;
    let school;

    beforeAll(async () => {
        request = getApp();
        // The transfer runs in a transaction, and the in-memory replica set
        // gives a transaction 5 ms to take its lock; one landing on a
        // collection mid index build fails with "Unable to acquire IX lock".
        // Let every index build finish first.
        await Promise.all(Object.values(mongoose.models).map(model => model.init()));
    });

    beforeEach(async () => {
        ({ school } = await createTestSchoolWithAdmin());
    });

    async function enrolledStudent() {
        const student = await createUser({ user_type: 'student', school_id: school._id });
        const device = await createDevice({ platform: 'ios' });
        const enrollment = await createDeviceEnrollment({ user_id: student._id, school_id: school._id, device_id: device._id });
        await Device.updateOne({ _id: device._id }, { active_enrollment_id: enrollment._id });
        const token = studentToken({ mongoId: student._id.toString(), userId: student.user_id, schoolMongoId: school._id.toString() });
        return { student, device, enrollment, token };
    }

    const newPhone = { platform_device_id: 'new-phone-idfv', platform: 'ios', device_model: 'iPhone 16', os_version: '18.0' };

    it('moves a student\'s enrollment to a new phone', async () => {
        const me = await enrolledStudent();

        const res = await request.post('/api/auth/device-transfer').set('Authorization', `Bearer ${me.token}`).send(newPhone);

        expect(res.status).toBe(200);
        const moved = await DeviceEnrollment.findById(me.enrollment._id);
        const phone = await Device.findOne({ platform_device_id: 'new-phone-idfv' });
        expect(String(moved.device_id)).toBe(String(phone._id));
    });

    it('will not take over a phone enrolled to another student', async () => {
        const me = await enrolledStudent();
        const victim = await enrolledStudent();

        const res = await request
            .post('/api/auth/device-transfer')
            .set('Authorization', `Bearer ${me.token}`)
            .send({ ...newPhone, platform_device_id: victim.device.platform_device_id, push_token: 'attacker-push-token' });

        expect(res.status).toBe(409);
        const victimsPhone = await Device.findById(victim.device._id);
        expect(String(victimsPhone.active_enrollment_id)).toBe(String(victim.enrollment._id));
        expect(victimsPhone.push_token).not.toBe('attacker-push-token');
    });

    it('is for students only', async () => {
        const res = await request
            .post('/api/auth/device-transfer')
            .set('Authorization', `Bearer ${teacherToken({ schoolMongoId: school._id.toString() })}`)
            .send(newPhone);

        expect(res.status).toBe(403);
    });

    it('rejects a device id that is not a string', async () => {
        const me = await enrolledStudent();

        const res = await request
            .post('/api/auth/device-transfer')
            .set('Authorization', `Bearer ${me.token}`)
            .send({ ...newPhone, platform_device_id: ['a', 'b'] });

        expect(res.status).toBe(400);
    });
});
