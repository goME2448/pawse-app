const { getApp } = require('../helpers/app');
const { useTestDB } = require('../helpers/dbHooks');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Time Routes - GET /api/time', () => {
  it('should return 200 with server timestamps', async () => {
    const before = Math.floor(Date.now() / 1000);
    const res = await request.get('/api/time');
    const after = Math.floor(Date.now() / 1000);

    expect(res.status).toBe(200);
    expect(res.body.unixtime).toBeGreaterThanOrEqual(before);
    expect(res.body.unixtime).toBeLessThanOrEqual(after);
    expect(res.body.iso).toBeDefined();
    expect(res.body.utc_datetime).toBeDefined();
  });

  it('should return valid ISO 8601 and UTC datetime strings', async () => {
    const res = await request.get('/api/time');
    expect(res.status).toBe(200);

    // Verify iso is parseable
    const isoDate = new Date(res.body.iso);
    expect(isoDate.getTime()).not.toBeNaN();

    // Verify utc_datetime is parseable
    const utcDate = new Date(res.body.utc_datetime);
    expect(utcDate.getTime()).not.toBeNaN();
  });
});
