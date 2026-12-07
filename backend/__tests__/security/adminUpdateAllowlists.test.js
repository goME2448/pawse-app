/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file adminUpdateAllowlists.test.js
 * @description Admin update routes must accept only the fields an admin is
 *              meant to edit. Three of them copied the request body into the
 *              database wholesale, so an admin could move their records into
 *              another school (planting a "recommended" policy in its teachers'
 *              lists, or "no school" days in its calendar) or flip fields that
 *              belong to the platform, such as reactivating a school a super
 *              admin had switched off, or turning on the emergency override
 *              without the audit row and push the real override route sends.
 */

const { getApp } = require('../helpers/app');
const { adminToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin, createPolicy, createPeriod, createDay } = require('../helpers/factories');
const Policy = require('../../models/Policy');
const School = require('../../models/School');
const Day = require('../../models/Day');

useTestDB();

describe('Admin update routes accept only editable fields', () => {
    let request;
    let schoolA;
    let schoolB;
    let token;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        ({ school: schoolA } = await createTestSchoolWithAdmin());
        ({ school: schoolB } = await createTestSchoolWithAdmin());
        token = adminToken({ schoolMongoId: schoolA._id.toString(), schoolId: schoolA.school_id });
    });

    describe('PUT policy', () => {
        it('cannot move a policy into another school or mark it recommended', async () => {
            const policy = await createPolicy({ school_id: schoolA._id });

            const res = await request
                .put(`/api/admin/policies/schools/${schoolA.school_id}/policies/${policy.policy_id}`)
                .set('Authorization', `Bearer ${token}`)
                .send({ name: 'Renamed', school_id: schoolB._id.toString(), is_recommended: true });

            expect(res.status).toBe(200);
            const after = await Policy.findById(policy._id);
            expect(after.name).toBe('Renamed');
            expect(String(after.school_id)).toBe(String(schoolA._id));
            expect(after.is_recommended).toBe(false);
        });
    });

    describe('PATCH school', () => {
        it('cannot switch on the emergency override or reactivate the school', async () => {
            await School.updateOne({ _id: schoolA._id }, { active: false });

            const res = await request
                .patch(`/api/admin/schools/${schoolA._id}`)
                .set('Authorization', `Bearer ${token}`)
                .send({ school_name: 'Renamed School', is_policy_override_active: true, active: true });

            expect(res.status).toBe(200);
            const after = await School.findById(schoolA._id);
            expect(after.school_name).toBe('Renamed School');
            expect(after.is_policy_override_active).not.toBe(true);
            expect(after.active).toBe(false);
        });
    });

    describe('calendar', () => {
        it('bulk edit cannot move days into another school', async () => {
            const day = await createDay({ school_id: schoolA._id, date: new Date('2026-04-06') });

            const res = await request
                .post('/api/admin/calendar/bulk-edit')
                .set('Authorization', `Bearer ${token}`)
                .send({
                    dateRange: { start: '2026-04-01', end: '2026-04-30' },
                    updates: { school_id: schoolB._id.toString(), flags: ['holiday'] }
                });

            expect(res.status).toBe(200);
            const after = await Day.findById(day._id);
            expect(String(after.school_id)).toBe(String(schoolA._id));
            expect(after.flags).toContain('holiday');
        });

        it('bulk edit refuses another school\'s periods', async () => {
            await createDay({ school_id: schoolA._id, date: new Date('2026-04-06') });
            const foreignPeriod = await createPeriod({ school_id: schoolB._id });

            const res = await request
                .post('/api/admin/calendar/bulk-edit')
                .set('Authorization', `Bearer ${token}`)
                .send({
                    dateRange: { start: '2026-04-01', end: '2026-04-30' },
                    updates: { period_ids: [foreignPeriod._id.toString()] }
                });

            expect(res.status).toBe(400);
        });

        it('day edit refuses another school\'s periods (which it would then read back)', async () => {
            const day = await createDay({ school_id: schoolA._id, date: new Date('2026-04-06') });
            const foreignPeriod = await createPeriod({ school_id: schoolB._id, name: 'Secret Period' });

            const res = await request
                .patch(`/api/admin/calendar/day/${day._id}`)
                .set('Authorization', `Bearer ${token}`)
                .send({ period_ids: [foreignPeriod._id.toString()] });

            expect(res.status).toBe(400);
            expect(JSON.stringify(res.body)).not.toContain('Secret Period');
        });

        it('day edit still accepts its own school\'s periods', async () => {
            const day = await createDay({ school_id: schoolA._id, date: new Date('2026-04-06') });
            const ownPeriod = await createPeriod({ school_id: schoolA._id });

            const res = await request
                .patch(`/api/admin/calendar/day/${day._id}`)
                .set('Authorization', `Bearer ${token}`)
                .send({ period_ids: [ownPeriod._id.toString()], day_type: 'a' });

            expect(res.status).toBe(200);
            expect(res.body.day_type).toBe('a');
        });
    });
});
