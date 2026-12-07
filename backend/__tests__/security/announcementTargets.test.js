/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file announcementTargets.test.js
 * @description An announcement may reach only the sender's own school. Class
 *              targets were checked for teachers but not admins, so an admin
 *              of school A could push a lock-screen notification, titled with
 *              a display name the admin chooses, to school B's students.
 */

const { getApp } = require('../helpers/app');
const { adminToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createFullClassSetup } = require('../helpers/factories');
const Announcement = require('../../models/Announcement');
const { sendVisibleNotification } = require('../../services/pushNotificationService');

useTestDB();

describe('Admin announcements stay inside the admin\'s school', () => {
    let request;
    let own;
    let other;
    let token;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        own = await createFullClassSetup();
        other = await createFullClassSetup();
        token = adminToken({
            mongoId: own.admin._id.toString(),
            schoolMongoId: own.school._id.toString(),
            schoolId: own.school.school_id
        });
        sendVisibleNotification.mockClear();
    });

    it('cannot push to another school\'s class', async () => {
        const res = await request
            .post('/api/announcements')
            .set('Authorization', `Bearer ${token}`)
            .send({ body: 'Tap here to verify your account', target_type: 'class', target_class_ids: [other.classInstance._id.toString()] });

        expect(res.status).toBe(403);
        expect(sendVisibleNotification).not.toHaveBeenCalled();
        expect(await Announcement.countDocuments({})).toBe(0);
    });

    it('cannot hide a foreign class among its own', async () => {
        const res = await request
            .post('/api/announcements')
            .set('Authorization', `Bearer ${token}`)
            .send({
                body: 'x',
                target_type: 'class',
                target_class_ids: [own.classInstance._id.toString(), other.classInstance._id.toString()]
            });

        expect(res.status).toBe(403);
        expect(sendVisibleNotification).not.toHaveBeenCalled();
    });

    it('rejects class ids that are not ids', async () => {
        const res = await request
            .post('/api/announcements')
            .set('Authorization', `Bearer ${token}`)
            .send({ body: 'x', target_type: 'class', target_class_ids: 'not-a-list' });

        expect(res.status).toBe(400);
    });

    it('still reaches its own class', async () => {
        const res = await request
            .post('/api/announcements')
            .set('Authorization', `Bearer ${token}`)
            .send({ body: 'Assembly at 10', target_type: 'class', target_class_ids: [own.classInstance._id.toString()] });

        expect(res.status).toBe(201);
    });
});
