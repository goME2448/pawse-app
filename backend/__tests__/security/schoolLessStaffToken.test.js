/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file schoolLessStaffToken.test.js
 * @description A staff token that names no school must not reach school-scoped
 *              routes. Every newly invited admin holds one until EdLink creates
 *              their school, and several handlers treated "no school" as "no
 *              restriction": `if (userSchoolId && id !== userSchoolId)` skips the
 *              check entirely, and a `{ school_id: null }` filter matches every
 *              record that has no school, which includes the internal super
 *              admins and their audit trail.
 */

const { getApp } = require('../helpers/app');
const { adminToken, teacherToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin, createUser } = require('../helpers/factories');
const School = require('../../models/School');
const User = require('../../models/User');
const AuditLog = require('../../models/AuditLog');

useTestDB();

describe('Staff tokens with no school', () => {
    let request;
    let victimSchool;
    let superAdmin;
    let schoolLessAdmin;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        ({ school: victimSchool } = await createTestSchoolWithAdmin());
        superAdmin = await createUser({ user_type: 'super_admin', email_address: 'ops@pawseapp.com' });
        schoolLessAdmin = await createUser({ user_type: 'admin' });
    });

    /** A real-shaped token for an admin whose school does not exist yet. */
    function schoolLessAdminToken() {
        return adminToken({ mongoId: schoolLessAdmin._id.toString(), schoolMongoId: null, schoolId: null });
    }

    it('cannot read another school', async () => {
        const res = await request
            .get(`/api/admin/schools/${victimSchool._id}`)
            .set('Authorization', `Bearer ${schoolLessAdminToken()}`);

        expect(res.status).toBe(403);
        expect(res.body.school_name).toBeUndefined();
    });

    it('cannot switch on another school\'s emergency override', async () => {
        const res = await request
            .patch(`/api/admin/schools/${victimSchool._id}`)
            .set('Authorization', `Bearer ${schoolLessAdminToken()}`)
            .send({ is_policy_override_active: true });

        expect(res.status).toBe(403);
        const after = await School.findById(victimSchool._id);
        expect(after.is_policy_override_active).not.toBe(true);
    });

    it('cannot rewrite a super admin\'s email (the first step of an account takeover)', async () => {
        const res = await request
            .put(`/api/admin/users/${superAdmin._id}`)
            .set('Authorization', `Bearer ${schoolLessAdminToken()}`)
            .send({ firstName: 'x', lastName: 'x', email: 'attacker@example.com', userType: 'admin', account_status: 'active' });

        expect(res.status).toBe(403);
        const after = await User.findById(superAdmin._id);
        expect(after.email_address).toBe('ops@pawseapp.com');
        expect(after.user_type).toBe('super_admin');
    });

    it('cannot delete a super admin', async () => {
        const res = await request
            .delete(`/api/admin/users/${superAdmin._id}`)
            .set('Authorization', `Bearer ${schoolLessAdminToken()}`);

        expect(res.status).toBe(403);
        expect(await User.findById(superAdmin._id)).not.toBeNull();
    });

    it('cannot read the audit trail of school-less accounts', async () => {
        await AuditLog.create({
            performing_user_id: superAdmin._id,
            action_type: 'LOGIN_FAILED',
            details: { email: 'ops@pawseapp.com', ip_address: '203.0.113.7' }
        });

        const res = await request
            .get('/api/reporting/audit-logs?range=90d')
            .set('Authorization', `Bearer ${schoolLessAdminToken()}`);

        expect(res.status).toBe(403);
        expect(JSON.stringify(res.body)).not.toContain('203.0.113.7');
    });

    it('is refused on teacher routes too', async () => {
        const res = await request
            .get('/api/teacher/classes')
            .set('Authorization', `Bearer ${teacherToken({ schoolMongoId: null, schoolId: null })}`);

        expect(res.status).toBe(403);
    });

    it('can still load school settings, which is how the portal shows the "no school yet" state', async () => {
        const res = await request
            .get('/api/admin/school-settings')
            .set('Authorization', `Bearer ${schoolLessAdminToken()}`);

        expect(res.status).toBe(200);
        expect(res.body.hasSchool).toBe(false);
    });
});
