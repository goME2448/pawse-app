/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file namesStayEncrypted.test.js
 * @description Names are encrypted on the user record, so copies of them must not
 *              sit in plain text elsewhere. A super admin's edit of an admin
 *              saved the whole request body, new names included, into the audit
 *              log, and the roster sync logged a transferring student's or
 *              teacher's full name in production.
 */

const fs = require('fs');
const path = require('path');
const { getApp } = require('../helpers/app');
const { superAdminToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createTestSchoolWithAdmin } = require('../helpers/factories');
const AuditLog = require('../../models/AuditLog');

useTestDB();

describe('Names do not leak out of the encrypted user record', () => {
    it('a super admin\'s edit of an admin records which names changed, not the names', async () => {
        const { admin } = await createTestSchoolWithAdmin();

        const res = await getApp()
            .put(`/api/super-admin/admins/${admin._id}`)
            .set('Authorization', `Bearer ${superAdminToken()}`)
            .send({ firstName: 'Zelda', lastName: 'Quist', email: admin.email_address });

        expect(res.status).toBe(200);
        const entry = await AuditLog.findOne({ action_type: 'SUPER_ADMIN_UPDATE_ADMIN' }).lean();
        const stored = JSON.stringify(entry.details);
        expect(stored).not.toMatch(/Zelda|Quist/);
        expect(entry.details.changes).toEqual(expect.objectContaining({ firstName: '[changed]', lastName: '[changed]' }));
    });

    it('the roster sync logs no one\'s name', () => {
        const source = fs.readFileSync(path.join(__dirname, '..', '..', 'services', 'edLinkService.js'), 'utf8');

        expect(source).not.toMatch(/logger\.\w+\([^;]*\b(first_name|last_name)\b/);
    });
});
