/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file testEdLinkConnection.js
 * @description EdLink API connection testing utility - validates credentials and tests 7 core endpoints
 * @module testEdLinkConnection
 *
 * @overview
 * Comprehensive testing tool for verifying EdLink Graph API connectivity and exploring
 * available data in a sandbox integration. Tests all major endpoints and reports
 * provider capabilities (periods, calendars, etc.).
 *
 * **What This Tests:**
 * 1. Schools - List all schools in the integration
 * 2. People - Sample students and teachers
 * 3. Courses - Sample course catalog
 * 4. Classes - Sample class sections
 * 5. Periods (via SDK) - Check if periods endpoint exists in TypeScript SDK
 * 6. Periods (via axios) - Direct API call to /v2/graph/periods
 * 7. Sessions - Academic terms/semesters
 * 8. School-specific queries - People and courses filtered by school ID
 *
 * **Usage:**
 * ```bash
 * node testEdLinkConnection.js <integration_token>
 * ```
 *
 * **Environment Variables Required:**
 * - EDLINK_CLIENT_ID: EdLink OAuth client ID
 * - EDLINK_CLIENT_SECRET: EdLink OAuth client secret
 *
 * **Getting Integration Token:**
 * 1. Log into EdLink dashboard (https://ed.link)
 * 2. Navigate to your integration
 * 3. Copy the integration access token
 *
 * **Output:**
 * - ✅ Success indicators for each working endpoint
 * - ❌ Error messages for failed endpoints
 * - Sample data from each endpoint (first 1-5 records)
 * - Provider capability flags (supports_periods, etc.)
 *
 * @note This is a TESTING-ONLY tool - safe to run in development
 * @note Does not modify any data (read-only API calls)
 * @note Useful for validating new EdLink integrations
 *
 * @example
 * // Test with sandbox token
 * node testEdLinkConnection.js <your_edlink_sandbox_token>
 *
 * @requires dotenv
 * @requires @edlink/typescript
 * @requires axios
 */

require('./config/secrets').loadEnvironment();
const { Edlink } = require('@edlink/typescript');
const axios = require('axios');
const logger = require('./utils/logger')('TestEdLink');

/**
 * Test EdLink API Connection
 *
 * Performs comprehensive testing of EdLink Graph API endpoints with the provided
 * integration token. Tests 7 major endpoints and displays sample data from each.
 *
 * Test sequence:
 * 1. Validates EDLINK_CLIENT_ID and EDLINK_CLIENT_SECRET env vars
 * 2. Initializes EdLink SDK client
 * 3. Tests schools endpoint and stores first school for later tests
 * 4. Tests people endpoint (first 5 records)
 * 5. Tests courses endpoint (first 5 records)
 * 6. Tests classes endpoint (first 5 records)
 * 7. Tests periods endpoint via SDK (if available)
 * 8. Tests periods endpoint via direct axios call (bypasses SDK limitations)
 * 9. Tests sessions endpoint (academic terms)
 * 10. Tests school-specific queries (people and courses filtered by school)
 *
 * @async
 * @function testConnection
 * @param {string} integrationToken - EdLink integration access token
 * @returns {Promise<void>} Resolves when all tests complete
 *
 * @example
 * await testConnection('<your_edlink_sandbox_token>');
 */
async function testConnection(integrationToken) {
    try {
        logger.info('Testing EdLink Connection...');

        // Check environment variables
        if (!process.env.EDLINK_CLIENT_ID || process.env.EDLINK_CLIENT_ID === 'your_edlink_client_id_here') {
            logger.error('EDLINK_CLIENT_ID not set in .env file');
            return;
        }

        if (!process.env.EDLINK_CLIENT_SECRET || process.env.EDLINK_CLIENT_SECRET === 'your_edlink_client_secret_here') {
            logger.error('EDLINK_CLIENT_SECRET not set in .env file');
            return;
        }

        logger.info('EdLink credentials found in .env');

        // Initialize EdLink client
        const edlink = new Edlink({
            version: 2,
            client_id: process.env.EDLINK_CLIENT_ID,
            client_secret: process.env.EDLINK_CLIENT_SECRET
        });

        logger.info('EdLink client initialized');

        // If integration token provided, test API calls
        if (integrationToken) {
            logger.info('Testing with integration token...');

            const tokenSet = {
                type: 'integration',  // REQUIRED: Tells SDK this is an integration token for Graph API
                access_token: integrationToken
            };

            const client = edlink.use(tokenSet);

            // Test 1: List schools
            logger.info('Test 1: Fetching schools...');
            try {
                let schoolCount = 0;
                const schools = [];

                for await (const school of client.schools.list()) {
                    schools.push(school);
                    schoolCount++;
                }

                logger.info(`Found ${schoolCount} school(s)`);

                if (schools.length > 0) {
                    logger.info('   Schools in this source:');
                    schools.forEach((school, idx) => {
                        logger.info(`   ${idx + 1}. ${school.name} (ID: ${school.id})`);
                        if (school.district) {
                            logger.info(`      District: ${school.district.name}`);
                        }
                    });
                }

                // Store first school for subsequent tests
                const testSchoolId = schools[0]?.id;

                // Test 2: List people (first 5)
                logger.info('Test 2: Fetching people (students/teachers)...');
                try {
                    let peopleCount = 0;
                    const peopleIterator = client.people.list();

                    for await (const person of peopleIterator) {
                        peopleCount++;
                        if (peopleCount === 1) {
                            logger.info('   Sample person:', {
                                id: person.id,
                                name: `${person.first_name} ${person.last_name}`,
                                roles: person.roles, // Array of roles (not singular 'role')
                                email: person.email,
                                school_ids: person.school_ids
                            });
                        }
                        if (peopleCount >= 5) break;
                    }

                    logger.info(`Fetched ${peopleCount} people (showing first 5)`);
                } catch (error) {
                    logger.error('Failed to fetch people', error);
                }

                // Test 3: List courses
                logger.info('Test 3: Fetching courses...');
                try {
                    let courseCount = 0;
                    const coursesIterator = client.courses.list();

                    for await (const course of coursesIterator) {
                        courseCount++;
                        if (courseCount === 1) {
                            logger.info('   Sample course:', {
                                id: course.id,
                                name: course.name,
                                subjects: course.subjects, // Array of subject codes (not singular 'subject')
                                school_id: course.school_id  // Singular, not plural
                            });
                        }
                        if (courseCount >= 5) break;
                    }

                    logger.info(`Fetched ${courseCount} courses (showing first 5)`);
                } catch (error) {
                    logger.error('Failed to fetch courses', error);
                }

                // Test 4: List classes
                logger.info('Test 4: Fetching classes...');
                try {
                    let classCount = 0;
                    const classesIterator = client.classes.list();

                    for await (const classObj of classesIterator) {
                        classCount++;
                        if (classCount === 1) {
                            logger.info('   Sample class:', {
                                id: classObj.id,
                                name: classObj.name,
                                course_id: classObj.course_id,
                                school_id: classObj.school_id
                            });
                        }
                        if (classCount >= 5) break;
                    }

                    logger.info(`Fetched ${classCount} classes (showing first 5)`);
                } catch (error) {
                    logger.error('Failed to fetch classes', error);
                }

                // Test 5: List periods (direct endpoint)
                logger.info('Test 5: Fetching periods (direct endpoint)...');
                try {
                    let periodCount = 0;

                    // Try accessing periods endpoint directly
                    // Note: This may not be in TypeScript definitions but could exist in API
                    if (client.periods && typeof client.periods.list === 'function') {
                        const periodsIterator = client.periods.list();

                        for await (const period of periodsIterator) {
                            periodCount++;
                            if (periodCount === 1) {
                                logger.info('   Sample period:', {
                                    id: period.id,
                                    name: period.name,
                                    start_time: period.start_time,
                                    end_time: period.end_time,
                                    school_id: period.school_id,
                                    sort_order: period.sort_order
                                });
                            }
                            if (periodCount >= 5) break;
                        }

                        logger.info(`Fetched ${periodCount} periods (showing first 5)`);
                    } else {
                        logger.warn('Periods endpoint not available in SDK');
                        logger.info('   Note: Sections API is deprecated, but periods may not be implemented yet');
                    }
                } catch (error) {
                    logger.error('Failed to fetch periods', error);
                    logger.info('   Note: Periods endpoint may exist in API but not in TypeScript SDK');
                }

                // Test 5b: Direct API call to periods endpoint using axios
                logger.info('Test 5b: Fetching periods via direct API call (axios)...');
                try {
                    const response = await axios.get('https://ed.link/api/v2/graph/periods', {
                        headers: {
                            authorization: `Bearer ${integrationToken}`
                        }
                    });

                    const periods = response.data.$data || response.data;
                    logger.info(`Found ${periods.length} period(s) via direct API call`);

                    if (periods.length > 0) {
                        logger.info('   Sample period:', {
                            id: periods[0].id,
                            name: periods[0].name,
                            start_time: periods[0].start_time,
                            end_time: periods[0].end_time,
                            school_ids: periods[0].school_ids, // Plural array, not singular
                            type: periods[0].type,
                            flags: periods[0].flags
                        });
                    }
                } catch (error) {
                    logger.error('Failed to fetch periods via direct API', error);
                    if (error.response) {
                        logger.error(`   Status: ${error.response.status}`);
                        logger.error(`   Message: ${error.response.data?.message || error.response.statusText}`);
                    }
                }

                // Test 6: List sessions (academic terms)
                logger.info('Test 6: Fetching sessions (academic terms)...');
                try {
                    let sessionCount = 0;
                    const sessionsIterator = client.sessions.list();

                    for await (const session of sessionsIterator) {
                        sessionCount++;
                        if (sessionCount === 1) {
                            logger.info('   Sample session:', {
                                id: session.id,
                                name: session.name,
                                start_date: session.start_date,
                                end_date: session.end_date,
                                school_id: session.school_id
                            });
                        }
                        if (sessionCount >= 5) break;
                    }

                    logger.info(`Fetched ${sessionCount} sessions (showing first 5)`);
                } catch (error) {
                    logger.error('Failed to fetch sessions', error);
                }

                // Test 7: School-specific API calls (if we have a school)
                if (testSchoolId) {
                    logger.info(`Test 7: School-specific queries for school ${testSchoolId}...`);

                    try {
                        logger.info('   Fetching people for specific school...');
                        let schoolPeopleCount = 0;
                        const schoolPeople = client.schools.listPeople(testSchoolId);

                        for await (const person of schoolPeople) {
                            schoolPeopleCount++;
                            if (schoolPeopleCount >= 3) break;
                        }

                        logger.info(`   Found ${schoolPeopleCount} people in this school (stopped at 3)`);
                    } catch (error) {
                        logger.error('Failed to fetch school people', error);
                    }

                    try {
                        logger.info('   Fetching courses for specific school...');
                        let schoolCoursesCount = 0;
                        const schoolCourses = client.schools.listCourses(testSchoolId);

                        for await (const course of schoolCourses) {
                            schoolCoursesCount++;
                            if (schoolCoursesCount >= 3) break;
                        }

                        logger.info(`   Found ${schoolCoursesCount} courses in this school (stopped at 3)`);
                    } catch (error) {
                        logger.error('Failed to fetch school courses', error);
                    }
                }

                logger.info('EdLink API connection test complete!');

            } catch (error) {
                logger.error('Failed to fetch schools', error);
                logger.error('   This might indicate an issue with your integration token.');
            }

        } else {
            logger.error('Integration token is required!');
            logger.info('   Usage: node testEdLinkConnection.js <integration_token>');
        }

    } catch (error) {
        logger.error('Test failed', error);
    }
}

/**
 * Main Entry Point
 *
 * Parses command-line arguments and runs connection test.
 * Exits with code 1 if no integration token provided.
 * Exits with code 0 after test completion.
 *
 * @async
 * @function main
 * @returns {Promise<void>}
 */
async function main() {
    const args = process.argv.slice(2);
    const integrationToken = args[0];

    if (!integrationToken) {
        logger.info('Usage: node testEdLinkConnection.js <integration_token>');
        logger.info('Example:');
        logger.info('  node testEdLinkConnection.js <your_edlink_sandbox_token>');
        logger.info('You can get an integration token from your EdLink dashboard.');
        process.exit(1);
    }

    await testConnection(integrationToken);

    process.exit(0);
}

main();
