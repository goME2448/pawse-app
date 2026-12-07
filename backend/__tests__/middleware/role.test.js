const { getApp } = require('../helpers/app');
const { adminToken, teacherToken, studentToken, superAdminToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');

useTestDB();

let request;
beforeAll(() => {
  request = getApp();
});

describe('roleMiddleware', () => {
  // Admin-only route
  const adminUrl = '/api/admin/policies/schools/test-school/policies';
  // Teacher-only route
  const teacherUrl = '/api/teacher/exceptions';
  // Super admin route
  const superAdminUrl = '/api/super-admin/districts';

  describe('isAdmin', () => {
    it('should allow admin users', async () => {
      const token = adminToken({ schoolId: 'test-school' });
      const res = await request
        .get(adminUrl)
        .set('Authorization', `Bearer ${token}`);
      // Admin passes role check — downstream may 404 on school, but NOT 403
      expect(res.status).not.toBe(403);
    });

    it('should reject teacher users with 403', async () => {
      const token = teacherToken({ schoolId: 'test-school' });
      const res = await request
        .get(adminUrl)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Admin access required/i);
    });

    it('should reject student users with 403', async () => {
      const token = studentToken({ schoolId: 'test-school' });
      const res = await request
        .get(adminUrl)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Admin access required/i);
    });
  });

  describe('isSuperAdmin', () => {
    it('should allow super_admin users', async () => {
      const token = superAdminToken();
      const res = await request
        .get(superAdminUrl)
        .set('Authorization', `Bearer ${token}`);
      // Super admin passes role check — downstream may produce other errors, but NOT 403
      expect(res.status).not.toBe(403);
    });

    it('should reject admin users with 403', async () => {
      const token = adminToken();
      const res = await request
        .get(superAdminUrl)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).toBe(403);
      expect(res.body.message).toMatch(/Super Admin access required/i);
    });
  });
});
