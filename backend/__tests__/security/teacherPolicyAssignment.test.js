/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file teacherPolicyAssignment.test.js
 * @description A teacher may attach their own app policy only to classes they
 *              teach. The update route wrote the policy onto the requested
 *              classes before the "teacher teaches this class" check ran, so a
 *              teacher could take over what students' phones allow in any class
 *              at any school (a blank block list unrestricts them) and the only
 *              sign was a 500 response.
 */

const { getApp } = require('../helpers/app');
const { teacherToken } = require('../helpers/auth');
const { useTestDB } = require('../helpers/dbHooks');
const { createFullClassSetup, createTeacherPolicy, createClassInstance, createEnrollment } = require('../helpers/factories');
const ClassInstance = require('../../models/ClassInstance');

useTestDB();

describe('Teacher policies attach only to the teacher\'s own classes', () => {
    let request;
    let setup;
    let otherSchool;
    let policy;

    beforeAll(() => {
        request = getApp();
    });

    beforeEach(async () => {
        setup = await createFullClassSetup();
        otherSchool = await createFullClassSetup();
        policy = await createTeacherPolicy({
            teacher_id: setup.teacher._id,
            rules: { block: { appKeys: [], categoryKeys: [] }, allow: { appKeys: [], categoryKeys: [] } }
        });
    });

    function token() {
        return teacherToken({
            userId: setup.teacher.user_id,
            mongoId: setup.teacher._id.toString(),
            schoolMongoId: setup.school._id.toString(),
            schoolId: setup.school.school_id
        });
    }

    it('cannot attach its policy to another school\'s class', async () => {
        const res = await request
            .put(`/api/teacher/policies/${policy._id}`)
            .set('Authorization', `Bearer ${token()}`)
            .send({ assignedClasses: [otherSchool.classInstance._id.toString()] });

        expect(res.status).toBe(400);
        const target = await ClassInstance.findById(otherSchool.classInstance._id);
        expect(target.assigned_teacher_policy_id).toBeFalsy();
    });

    it('cannot slip a foreign class in alongside its own', async () => {
        const res = await request
            .put(`/api/teacher/policies/${policy._id}`)
            .set('Authorization', `Bearer ${token()}`)
            .send({ assignedClasses: [setup.classInstance._id.toString(), otherSchool.classInstance._id.toString()] });

        expect(res.status).toBe(400);
        const [own, foreign] = await Promise.all([
            ClassInstance.findById(setup.classInstance._id),
            ClassInstance.findById(otherSchool.classInstance._id)
        ]);
        expect(own.assigned_teacher_policy_id).toBeFalsy();
        expect(foreign.assigned_teacher_policy_id).toBeFalsy();
    });

    it('cannot attach its policy to a colleague\'s class in the same school', async () => {
        const colleaguesClass = await createClassInstance({ school_id: setup.school._id });

        const res = await request
            .put(`/api/teacher/policies/${policy._id}`)
            .set('Authorization', `Bearer ${token()}`)
            .send({ assignedClasses: [colleaguesClass._id.toString()] });

        expect(res.status).toBe(400);
        expect((await ClassInstance.findById(colleaguesClass._id)).assigned_teacher_policy_id).toBeFalsy();
    });

    it('unassigning does not strip a class that now runs someone else\'s policy', async () => {
        const sharedClass = await createClassInstance({ school_id: setup.school._id });
        await createEnrollment({ person_id: setup.teacher._id, class_instance_id: sharedClass._id, role: 'teacher' });
        await policy.updateOne({ assigned_classes: [sharedClass._id] });
        const colleaguesPolicy = await createTeacherPolicy({ teacher_id: otherSchool.teacher._id });
        await ClassInstance.updateOne({ _id: sharedClass._id }, { assigned_teacher_policy_id: colleaguesPolicy._id });

        const res = await request
            .put(`/api/teacher/policies/${policy._id}`)
            .set('Authorization', `Bearer ${token()}`)
            .send({ assignedClasses: [] });

        expect(res.status).toBe(200);
        const after = await ClassInstance.findById(sharedClass._id);
        expect(after.assigned_teacher_policy_id.toString()).toBe(colleaguesPolicy._id.toString());
    });

    it('still attaches to and detaches from its own class', async () => {
        const attach = await request
            .put(`/api/teacher/policies/${policy._id}`)
            .set('Authorization', `Bearer ${token()}`)
            .send({ assignedClasses: [setup.classInstance._id.toString()] });
        expect(attach.status).toBe(200);
        expect((await ClassInstance.findById(setup.classInstance._id)).assigned_teacher_policy_id.toString())
            .toBe(policy._id.toString());

        const detach = await request
            .put(`/api/teacher/policies/${policy._id}`)
            .set('Authorization', `Bearer ${token()}`)
            .send({ assignedClasses: [] });
        expect(detach.status).toBe(200);
        expect((await ClassInstance.findById(setup.classInstance._id)).assigned_teacher_policy_id).toBeFalsy();
    });
});
