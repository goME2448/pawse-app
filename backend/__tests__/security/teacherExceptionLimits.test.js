/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file teacherExceptionLimits.test.js
 * @description A teacher's exception (lifting a student's phone restrictions)
 *              must not outlast the school's maximum exception length. Both
 *              create routes accepted any `expiry_time_iso`, and an individual
 *              exception applies in every class the student attends, so a
 *              teacher could unrestrict a student's phone for a year. A teacher
 *              who no longer teaches a class could also still unlock it.
 */

const { getApp } = require('../helpers/app');
const { teacherToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createFullClassSetup } = require('../helpers/factories');
const TeacherException = require('../../models/TeacherException');
const ClassInstance = require('../../models/ClassInstance');
const Enrollment = require('../../models/Enrollment');
const School = require('../../models/School');

useTestDB();

const A_YEAR_AWAY = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
const MINUTE = 60 * 1000;

describe('Teacher exceptions respect the school\'s maximum length', () => {
    let request;
    let setup;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        setup = await createFullClassSetup();
    });

    function token() {
        return teacherToken({
            userId: setup.teacher.user_id,
            mongoId: setup.teacher._id.toString(),
            schoolMongoId: setup.school._id.toString(),
            schoolId: setup.school.school_id
        });
    }

    it('caps an individual exception asked for a year at the default 60 minutes', async () => {
        const res = await request
            .post('/api/teacher/exceptions')
            .set('Authorization', `Bearer ${token()}`)
            .send({ student_id: setup.student._id.toString(), exception_type: 'allow_all', expiry_time_iso: A_YEAR_AWAY, reason: 'x' });

        expect(res.status).toBe(201);
        const exception = await TeacherException.findOne({ student_id: setup.student._id });
        expect(exception.expiry_time.getTime()).toBeLessThanOrEqual(Date.now() + 60 * MINUTE);
    });

    it('honours a stricter school maximum', async () => {
        await School.updateOne({ _id: setup.school._id }, { teacher_max_exception_duration_minutes: 15 });

        await request
            .post('/api/teacher/exceptions')
            .set('Authorization', `Bearer ${token()}`)
            .send({ student_id: setup.student._id.toString(), exception_type: 'allow_all', duration_minutes: 600, reason: 'x' });

        const exception = await TeacherException.findOne({ student_id: setup.student._id });
        expect(exception.expiry_time.getTime()).toBeLessThanOrEqual(Date.now() + 15 * MINUTE);
    });

    it('caps a class-wide exception asked for a year', async () => {
        const res = await request
            .post('/api/teacher/exceptions/class-wide')
            .set('Authorization', `Bearer ${token()}`)
            .send({ class_instance_id: setup.classInstance._id.toString(), exception_type: 'allow_all', expiry_time_iso: A_YEAR_AWAY, reason: 'x' });

        expect(res.status).toBe(201);
        const cls = await ClassInstance.findById(setup.classInstance._id);
        expect(cls.class_wide_exception.expiry_time.getTime()).toBeLessThanOrEqual(Date.now() + 60 * MINUTE);
    });

    it('refuses a class-wide exception from a teacher no longer teaching the class', async () => {
        await Enrollment.updateOne({ person_id: setup.teacher._id, role: 'teacher' }, { state: 'inactive' });

        const res = await request
            .post('/api/teacher/exceptions/class-wide')
            .set('Authorization', `Bearer ${token()}`)
            .send({ class_instance_id: setup.classInstance._id.toString(), exception_type: 'allow_all', duration_minutes: 10, reason: 'x' });

        expect(res.status).toBe(403);
    });

    it('rejects a nonsense duration instead of storing an invalid date', async () => {
        const res = await request
            .post('/api/teacher/exceptions')
            .set('Authorization', `Bearer ${token()}`)
            .send({ student_id: setup.student._id.toString(), exception_type: 'allow_all', duration_minutes: 'forever', reason: 'x' });

        expect(res.status).toBe(400);
    });
});
