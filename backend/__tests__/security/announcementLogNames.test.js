/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file announcementLogNames.test.js
 * @description Names are encrypted on the user record, so the server log must
 *              not carry them either. An announcement's push title names its
 *              sender ("School announcement from ..."), and the push service
 *              logged every visible notification's title at INFO, which is on in
 *              production. The shared test setup stubs the push service, which
 *              is how this hid; this suite runs the real one.
 */

jest.unmock('../../services/pushNotificationService');

const { getApp } = require('../helpers/app');
const { adminToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithStudentEnrolled } = require('../helpers/factories');
const Device = require('../../models/Device');
const User = require('../../models/User');

useTestDB();

describe('Push notifications keep names out of the log', () => {
    it('an announcement sends its push without logging the sender\'s name', async () => {
        const { school, admin, device } = await createTestSchoolWithStudentEnrolled();
        await User.updateOne({ _id: admin._id }, { $set: { first_name: 'Zelda', last_name: 'Quist' } });
        await Device.updateOne({ _id: device._id }, { $set: { push_token: 'ab'.repeat(32) } });

        const lines = [];
        const capture = (...args) => { lines.push(args.map(String).join(' ')); };
        const spies = ['log', 'info', 'warn', 'error', 'debug'].map(method => jest.spyOn(console, method).mockImplementation(capture));
        let res;
        try {
            res = await getApp()
                .post('/api/announcements')
                .set('Authorization', `Bearer ${adminToken({
                    mongoId: admin._id.toString(),
                    schoolMongoId: school._id.toString(),
                    schoolId: school.school_id
                })}`)
                .send({ body: 'Assembly moved to 10am', target_type: 'school' });
        } finally {
            spies.forEach(spy => spy.mockRestore());
        }

        expect(res.status).toBe(201);
        // The push really went out (so the check below is not vacuous) ...
        expect(lines.some(line => /visible notification to 1 iOS/.test(line))).toBe(true);
        // ... and no log line, at any level, carries the sender's name.
        expect(lines.filter(line => /Zelda|Quist/.test(line))).toEqual([]);
    });
});
