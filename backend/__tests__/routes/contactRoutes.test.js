const { getApp } = require('../helpers/app');
const { useTestDB } = require('../helpers/dbHooks');
const emailService = require('../../services/emailService');

useTestDB();

let request;
beforeAll(() => { request = getApp(); });

describe('Contact Routes - POST /api/contact', () => {
  it('should return 400 when schoolName is missing', async () => {
    const res = await request.post('/api/contact').send({
      name: 'John Doe',
      email: 'john@example.com',
    });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toMatch(/school/i);
  });

  it('should return 400 when name is missing', async () => {
    const res = await request.post('/api/contact').send({
      schoolName: 'Test School',
      email: 'john@example.com',
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/name/i);
  });

  it('should return 400 when email is missing', async () => {
    const res = await request.post('/api/contact').send({
      schoolName: 'Test School',
      name: 'John Doe',
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/email/i);
  });

  it('should return 400 for invalid email format', async () => {
    const res = await request.post('/api/contact').send({
      schoolName: 'Test School',
      name: 'John Doe',
      email: 'not-an-email',
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/valid email/i);
  });

  it('should return 200 and send email on valid submission', async () => {
    emailService.sendContactFormEmail.mockClear();

    const res = await request.post('/api/contact').send({
      schoolName: 'Lincoln High',
      name: 'Jane Smith',
      email: 'jane@lincoln.edu',
      role: 'administrator',
      message: 'Interested in a demo',
    });

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(emailService.sendContactFormEmail).toHaveBeenCalledTimes(1);
    expect(emailService.sendContactFormEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        schoolName: 'Lincoln High',
        name: 'Jane Smith',
        email: 'jane@lincoln.edu',
        role: 'administrator',
        message: 'Interested in a demo',
      })
    );
  });

  it('should default role to other for invalid roles', async () => {
    emailService.sendContactFormEmail.mockClear();

    const res = await request.post('/api/contact').send({
      schoolName: 'Test School',
      name: 'Test User',
      email: 'test@example.com',
      role: 'invalid_role',
    });

    expect(res.status).toBe(200);
    expect(emailService.sendContactFormEmail).toHaveBeenCalledWith(
      expect.objectContaining({ role: 'other' })
    );
  });

  it('should trim and lowercase email', async () => {
    emailService.sendContactFormEmail.mockClear();

    const res = await request.post('/api/contact').send({
      schoolName: 'Test School',
      name: 'Test User',
      email: 'Test@EXAMPLE.com',
    });

    expect(res.status).toBe(200);
    expect(emailService.sendContactFormEmail).toHaveBeenCalledWith(
      expect.objectContaining({ email: 'test@example.com' })
    );
  });
});
