/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file foreignSchoolReferences.test.js
 * @description An admin may link only their own school's courses, terms and bell
 *              periods to their classes and periods. The class routes checked
 *              that the ids existed (periods not even that they were the
 *              school's), so an admin could attach another school's records and
 *              read their names and times back in the response. The same held
 *              for a bell period's terms, and for the class and period a teacher
 *              attaches to a compliance note, which the notes list reads back.
 */

const { getApp } = require('../helpers/app');
const { useTestDB } = require('../helpers/dbHooks');
const { adminToken, teacherToken } = require('../helpers/auth');
const {
    createTestSchoolWithAdmin, createCourse, createSession, createPeriod, createClassInstance,
    createFullClassSetup
} = require('../helpers/factories');
const ClassInstance = require('../../models/ClassInstance');
const ComplianceNote = require('../../models/ComplianceNote');
const Period = require('../../models/Period');

useTestDB();

describe('Records link only to the school\'s own courses, terms and periods', () => {
    let request;
    let own;
    let other;
    let ownClass;
    let foreign;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        own = await createTestSchoolWithAdmin();
        other = await createTestSchoolWithAdmin();
        ownClass = await createClassInstance({ school_id: own.school._id });
        foreign = {
            course: await createCourse({ school_id: other.school._id, name: 'Other School Chemistry' }),
            session: await createSession({ school_id: other.school._id, name: 'Other School Fall' }),
            period: await createPeriod({ school_id: other.school._id, name: 'Other School Period 1' })
        };
    });

    const auth = () => `Bearer ${adminToken({
        mongoId: own.admin._id.toString(),
        schoolMongoId: own.school._id.toString(),
        schoolId: own.school.school_id
    })}`;

    it.each([
        ['course', () => ({ course_id: foreign.course._id.toString() })],
        ['term', () => ({ session_ids: [foreign.session._id.toString()] })],
        ['bell period', () => ({ period_ids: [foreign.period._id.toString()] })]
    ])('editing a class cannot link another school\'s %s', async (_label, body) => {
        const res = await request.patch(`/api/class-instances/${ownClass._id}`).set('Authorization', auth()).send(body());

        expect(res.status).toBe(404);
        expect(res.text).not.toMatch(/Other School/);
    });

    it('creating a class cannot link another school\'s bell period', async () => {
        const res = await request
            .post('/api/class-instances')
            .set('Authorization', auth())
            .send({ name: 'New class', period_ids: [foreign.period._id.toString()] });

        expect(res.status).toBe(404);
        expect(await ClassInstance.countDocuments({ name: 'New class' })).toBe(0);
    });

    it('bulk assignment cannot link another school\'s bell period', async () => {
        const res = await request
            .post('/api/class-instances/bulk-assign')
            .set('Authorization', auth())
            .send({ class_ids: [ownClass._id.toString()], period_ids: [foreign.period._id.toString()] });

        expect(res.status).toBe(404);
        expect((await ClassInstance.findById(ownClass._id)).period_ids.map(String)).not.toContain(foreign.period._id.toString());
    });

    it('a bell-schedule template cannot link another school\'s term', async () => {
        const res = await request
            .post('/api/admin/periods/template')
            .set('Authorization', auth())
            .send({ template: '8-period', session_ids: [foreign.session._id.toString()] });

        expect(res.status).toBe(404);
    });

    it('creating a bell period cannot link another school\'s term', async () => {
        const res = await request
            .post('/api/admin/periods')
            .set('Authorization', auth())
            .send({ name: 'New period', start_time: '08:00', end_time: '08:50', session_ids: [foreign.session._id.toString()] });

        expect(res.status).toBe(404);
        expect(res.text).not.toMatch(/Other School/);
        expect(await Period.countDocuments({ name: 'New period' })).toBe(0);
    });

    it('editing a bell period cannot link another school\'s term', async () => {
        const ownPeriod = await createPeriod({ school_id: own.school._id, school_ids: [own.school._id] });

        const res = await request
            .patch(`/api/admin/periods/${ownPeriod._id}`)
            .set('Authorization', auth())
            .send({ session_ids: [foreign.session._id.toString()] });

        expect(res.status).toBe(404);
        expect(res.text).not.toMatch(/Other School/);
        expect((await Period.findById(ownPeriod._id)).session_ids).toHaveLength(0);
    });

    it('the school\'s own records still link', async () => {
        const course = await createCourse({ school_id: own.school._id });
        const session = await createSession({ school_id: own.school._id });
        const period = await createPeriod({ school_id: own.school._id });

        const res = await request
            .patch(`/api/class-instances/${ownClass._id}`)
            .set('Authorization', auth())
            .send({ course_id: course._id.toString(), session_ids: [session._id.toString()], period_ids: [period._id.toString()] });

        expect(res.status).toBe(200);

        const created = await request
            .post('/api/admin/periods')
            .set('Authorization', auth())
            .send({ name: 'Own period', start_time: '09:00', end_time: '09:50', session_ids: [session._id.toString()] });

        expect(created.status).toBe(201);
    });
});

describe('A teacher\'s compliance note links only to the teacher\'s own class and the school\'s periods', () => {
    let request;
    let setup;
    let foreignClass;
    let foreignPeriod;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        setup = await createFullClassSetup();
        const other = await createTestSchoolWithAdmin();
        foreignClass = await createClassInstance({ school_id: other.school._id, name: 'Other School Secret Class' });
        foreignPeriod = await createPeriod({ school_id: other.school._id, name: 'Other School Period Z' });
    });

    const auth = () => `Bearer ${teacherToken({
        userId: setup.teacher.user_id,
        mongoId: setup.teacher._id.toString(),
        schoolMongoId: setup.school._id.toString(),
        schoolId: setup.school.school_id
    })}`;
    const note = body => request
        .post(`/api/teacher/students/${setup.student._id}/compliance-note`)
        .set('Authorization', auth())
        .send({ note: 'Phone out during the quiz', ...body });

    it.each([
        ['another school\'s class', () => ({ classInstanceId: foreignClass._id.toString(), periodId: setup.period._id.toString() })],
        ['another school\'s period', () => ({ classInstanceId: setup.classInstance._id.toString(), periodId: foreignPeriod._id.toString() })],
        ['a class id that is not text', () => ({ classInstanceId: { $ne: null } })]
    ])('refuses %s, and stores nothing', async (_label, body) => {
        const res = await note(body());

        expect([400, 404]).toContain(res.status);
        expect(await ComplianceNote.countDocuments({ student_id: setup.student._id })).toBe(0);

        const list = await request
            .get(`/api/teacher/students/${setup.student._id}/compliance-notes`)
            .set('Authorization', auth());
        expect(list.text).not.toMatch(/Other School/);
    });

    it('still accepts the teacher\'s own class and the school\'s period, or neither', async () => {
        const linked = await note({ classInstanceId: setup.classInstance._id.toString(), periodId: setup.period._id.toString() });
        const bare = await note({});

        expect(linked.status).toBe(201);
        expect(bare.status).toBe(201);
    });
});
