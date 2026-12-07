/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file schoolRoutes.js
 * @description School information endpoints - public school data access
 * @route /api/schools
 */

const express = require('express');
const router = express.Router();
const School = require('../models/School');
const District = require('../models/District');
const { seedRecommendedPolicies } = require('../services/policyTemplates');
const logger = require('../utils/logger')('SchoolRoutes');
const { isLocalEnvironment } = require('../utils/runtimeEnvironment');

/**
 * @route   POST /api/schools/test-setup
 * @desc    Creates or retrieves test district and school for development
 * @access  Public (development only)
 * @returns {201} Test district and school created/found successfully
 * @returns {500} If error during test setup
 * @note    Creates "Test District" and "Test High School" if they don't exist
 */
router.post('/test-setup', async (req, res) => {
    if (!isLocalEnvironment()) {
        return res.status(404).json({ message: 'Not found.' });
    }
    logger.debug('Received request for /api/schools/test-setup');
    try {
        let testDistrict = await District.findOne({ district_name: 'Test District' });
        if (!testDistrict) {
            testDistrict = new District({ district_name: 'Test District' });
            await testDistrict.save();
            logger.info('Test District created', testDistrict.district_id);
        } else {
            logger.debug('Test District already exists', testDistrict.district_id);
        }

        let testSchool = await School.findOne({ school_name: 'Test High School', district_id: testDistrict._id });
        if (!testSchool) {
            testSchool = new School({
                district_id: testDistrict._id,
                school_name: 'Test High School',
                school_hours_start: '08:00',
                school_hours_end: '15:30',
                timezone: 'America/New_York'
            });
            await testSchool.save();
            logger.info('Test School created', testSchool.school_id);

            // Seed recommended policy templates for test school
            try {
                await seedRecommendedPolicies(testSchool._id);
                logger.info('Seeded recommended policies for test school');
            } catch (policyError) {
                logger.error('Failed to seed policies for test school', policyError);
            }
        } else {
            logger.debug('Test School already exists', testSchool.school_id);
        }


        res.status(201).json({
            message: 'Test district and school setup complete (created or found).',
            districtId: testDistrict.district_id,
            schoolId: testSchool.school_id
        });
    } catch (error) {
        logger.error('Test Setup Error', error);
        res.status(500).json({ message: 'Error during test setup' });
    }
});

/**
 * @route   GET /api/schools
 * @desc    Get list of active schools for student app setup UI
 * @access  Public
 * @returns {200} Array of active schools with district info
 * @returns {500} If error fetching schools
 * @note    Only returns schools where active=true
 */
router.get('/', async (req, res) => {
    logger.debug('Received request for GET /api/schools');
    try {
        const schools = await School.find({ active: true })
            .populate('district_id', 'district_id district_name')
            .select('school_id school_name timezone');

        logger.debug(`Found ${schools.length} schools`);
        res.status(200).json(schools);
    } catch (error) {
        logger.error('Error fetching schools', error);
        res.status(500).json({ message: 'Error fetching schools' });
    }
});

module.exports = router; 