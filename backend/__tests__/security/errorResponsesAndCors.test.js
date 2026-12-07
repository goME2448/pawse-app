/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file errorResponsesAndCors.test.js
 * @description Errors answer in JSON with nothing internal in them, and only the
 *              real https sites may call the API from a browser.
 *
 *              The app had no error handler of its own, so Express's built-in
 *              one answered: an HTML page carrying the full stack trace (file
 *              paths, line numbers, library versions) whenever NODE_ENV was
 *              anything but exactly 'production', for a malformed JSON body or a
 *              refused browser origin as much as for a real crash. The browser
 *              allowlist also admitted plain-http copies of the production sites
 *              and the localhost dev ports on every server, with credentials.
 */

const express = require('express');
const supertest = require('supertest');
const { getApp } = require('../helpers/app');

/** Run `fn` with NODE_ENV set to `value`, then restore it. */
async function withNodeEnv(value, fn) {
    const original = process.env.NODE_ENV;
    process.env.NODE_ENV = value;
    try {
        return await fn();
    } finally {
        process.env.NODE_ENV = original;
    }
}

describe('Error responses', () => {
    let request;

    beforeAll(() => {
        request = getApp();
    });

    it('a malformed JSON body gets a JSON 400 with no stack trace', async () => {
        const res = await request
            .post('/api/auth/login')
            .set('Content-Type', 'application/json')
            .send('{"email_address": "a@b.c", ');

        expect(res.status).toBe(400);
        expect(res.headers['content-type']).toMatch(/application\/json/);
        expect(res.body.success).toBe(false);
        expect(res.text).not.toMatch(/node_modules|at .*\.js:\d+|SyntaxError/);
    });

    it('an unknown route gets a JSON 404', async () => {
        const res = await request.get('/api/no-such-route');

        expect(res.status).toBe(404);
        expect(res.headers['content-type']).toMatch(/application\/json/);
        expect(res.body).toEqual({ success: false, message: 'Not found' });
    });

    it('a crash inside a route answers 500 without the internal message or stack', async () => {
        const { handleErrors } = require('../../middleware/errorHandlers');
        const app = express();
        app.get('/boom', () => {
            throw new Error('connect ECONNREFUSED 10.1.2.3:27017 in /srv/app/models/User.js');
        });
        handleErrors(app);

        const res = await withNodeEnv('staging', () => supertest(app).get('/boom'));

        expect(res.status).toBe(500);
        expect(res.body).toEqual({ success: false, message: 'Internal server error' });
        expect(res.text).not.toMatch(/ECONNREFUSED|10\.1\.2\.3|\/srv\/app/);
    });
});

describe('Browser origins', () => {
    let request;

    beforeAll(() => {
        request = getApp();
    });

    it('the https production sites are allowed', async () => {
        for (const origin of ['https://portal.pawseapp.com', 'https://www.pawseapp.com', 'https://pawseapp.com']) {
            const res = await withNodeEnv('production', () => request.get('/').set('Origin', origin));
            expect(res.status).toBe(200);
            expect(res.headers['access-control-allow-origin']).toBe(origin);
        }
    });

    it.each([
        'http://portal.pawseapp.com',
        'http://www.pawseapp.com',
        'http://pawseapp.com',
        'https://evil.example'
    ])('%s is refused with a JSON 403', async (origin) => {
        const res = await withNodeEnv('production', () => request.get('/').set('Origin', origin));

        expect(res.status).toBe(403);
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
        expect(res.body).toEqual({ success: false, message: 'Forbidden' });
    });

    it('localhost dev ports are refused on a production server', async () => {
        const res = await withNodeEnv('production', () => request.get('/').set('Origin', 'http://localhost:5173'));

        expect(res.status).toBe(403);
        expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('localhost dev ports are allowed on a developer machine', async () => {
        const res = await withNodeEnv('development', () => request.get('/').set('Origin', 'http://localhost:5173'));

        expect(res.status).toBe(200);
        expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    });

    it('requests with no Origin (the phone apps) still pass', async () => {
        const res = await withNodeEnv('production', () => request.get('/'));

        expect(res.status).toBe(200);
    });
});
