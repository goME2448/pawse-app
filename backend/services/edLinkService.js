/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file edLinkService.js
 * @description Core EdLink API integration service - OAuth, data synchronization, and provider management
 * @module services/edLinkService
 */

const axios = require('axios');
const moment = require('moment-timezone');
const EdLinkIntegration = require('../models/EdLinkIntegration');
const User = require('../models/User');
const Course = require('../models/Course');
const ClassInstance = require('../models/ClassInstance');
const Enrollment = require('../models/Enrollment');
const Period = require('../models/Period');
const Session = require('../models/Session');
const School = require('../models/School');
const District = require('../models/District');
const Calendar = require('../models/Calendar');
const Day = require('../models/Day');
const RefreshToken = require('../models/RefreshToken');
const { generateUniqueCode } = require('../utils/onboardingCodeService');
const { seedRecommendedPolicies } = require('./policyTemplates');
const logger = require('../utils/logger')('EdLink');

/**
 * EdLink API base URL
 */
const EDLINK_API_BASE = 'https://ed.link/api/v2';


/**
 * EdLink Integration Service
 *
 * Handles all interactions with the EdLink API for K-12 school data synchronization.
 * This service is the core integration layer between Pawse and EdLink's SIS providers.
 *
 * Key Responsibilities:
 * - OAuth 2.0 authentication flow management
 * - Data synchronization from 37+ EdLink SIS providers (PowerSchool, Skyward, Infinite Campus, etc.)
 * - Provider capability detection (periods, calendars, days APIs)
 * - Bulk operations for efficient database updates
 * - Retry logic with exponential backoff for API reliability
 * - Memory-efficient pagination using async generators
 *
 * Provider Capabilities:
 * - Periods API: 7/37 providers support bell schedule sync
 * - Calendars/Days API: 8/37 providers support special day scheduling
 * - All providers support core entities: schools, people, courses, classes, sessions, enrollments
 *
 * Data Flow:
 * 1. OAuth: getAuthorizationUrl() -> exchangeCodeForToken()
 * 2. Metadata: getSourceInfo() -> determine provider capabilities
 * 3. Sync: fullSync() orchestrates all entity syncs in correct order
 *
 * Performance Optimizations:
 * - Uses MongoDB bulkWrite for batch operations
 * - Async generators for pagination (memory-efficient for large datasets)
 * - In-memory Maps for O(1) lookups during relationship mapping
 * - Parallel queries where possible (Promise.all)
 *
 * @class EdLinkService
 */
class EdLinkService {
    /**
     * Initialize EdLink service with OAuth credentials
     * @constructor
     */
    constructor() {
        this.clientId = process.env.EDLINK_CLIENT_ID;
        this.clientSecret = process.env.EDLINK_CLIENT_SECRET;
    }

    /**
     * Make an authenticated GET request to the EdLink API with retry logic and exponential backoff
     *
     * Implements resilient API calls with automatic retry for transient failures.
     * Handles rate limits, network errors, and server-side issues gracefully.
     *
     * Retry Strategy:
     * - Base delay: 1 second
     * - Exponential backoff: delay * 2^attempt
     * - Jitter: +0-1 second randomization to prevent thundering herd
     * - Retryable status codes: 429 (rate limit), 502/503/504 (server errors)
     * - Retryable errors: ECONNRESET, ETIMEDOUT, ENOTFOUND
     *
     * @private
     * @async
     * @param {string} endpoint - API endpoint path (e.g., '/graph/schools')
     * @param {string} accessToken - EdLink integration access token
     * @param {Object} [params={}] - Query parameters for the request
     * @param {number} [maxRetries=5] - Maximum retry attempts (default: 5)
     * @returns {Promise<Object>} API response data object
     * @throws {Error} Throws if request fails after all retries or for non-retryable errors
     *
     * @example
     * const schools = await this._apiGet('/graph/schools', accessToken);
     * const filteredPeople = await this._apiGet('/graph/people', accessToken, { role: 'student' });
     */
    async _apiGet(endpoint, accessToken, params = {}, maxRetries = 5) {
        let lastError;

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                const response = await axios.get(`${EDLINK_API_BASE}${endpoint}`, {
                    headers: {
                        authorization: `Bearer ${accessToken}`
                    },
                    params,
                    timeout: 30000 // 30 second timeout
                });

                // Success - return response
                if (attempt > 0) {
                    logger.debug(`Request succeeded on attempt ${attempt + 1}`);
                }
                return response.data;

            } catch (error) {
                lastError = error;

                // Determine if we should retry
                const status = error.response?.status;
                const isRetryable =
                    status === 429 || // Rate limit
                    status === 502 || // Bad gateway
                    status === 503 || // Service unavailable
                    status === 504 || // Gateway timeout
                    error.code === 'ECONNRESET' ||
                    error.code === 'ETIMEDOUT' ||
                    error.code === 'ENOTFOUND';

                if (!isRetryable || attempt === maxRetries) {
                    // Don't retry or max retries reached
                    throw error;
                }

                // Calculate exponential backoff delay
                const baseDelay = 1000; // 1 second
                const delay = baseDelay * Math.pow(2, attempt);
                const jitter = Math.random() * 1000; // Add up to 1s jitter
                const totalDelay = delay + jitter;

                logger.warn(`Request failed (${status || error.code}), retrying in ${Math.round(totalDelay/1000)}s (attempt ${attempt + 1}/${maxRetries})...`);

                // Wait before retrying
                await new Promise(resolve => setTimeout(resolve, totalDelay));
            }
        }

        // Should never reach here, but just in case
        throw lastError;
    }

    /**
     * Fetch all pages of a paginated EdLink endpoint using async generator pattern
     *
     * EdLink uses cursor-based pagination with $next tokens in responses.
     * This method yields pages as they're fetched, enabling memory-efficient
     * processing of large datasets (e.g., 10,000+ students).
     *
     * The async generator pattern allows consumers to process data in batches
     * without loading the entire dataset into memory.
     *
     * Pagination Details:
     * - EdLink returns $next cursor as either a token or full URL
     * - Automatically extracts cursor from URLs when needed
     * - Logs every 5 pages to reduce console verbosity
     * - Yields empty arrays when a page has no data
     *
     * @private
     * @async
     * @generator
     * @param {string} endpoint - API endpoint path (e.g., '/graph/enrollments')
     * @param {string} accessToken - EdLink integration access token
     * @yields {Array} Batch of items from each page (e.g., 100 enrollments per page)
     * @returns {AsyncGenerator<Array>} Async generator yielding pages of data
     *
     * @example
     * for await (const batch of this._fetchAllPages('/graph/students', token)) {
     *   console.log(`Processing ${batch.length} students`);
     *   await processBatch(batch);
     * }
     */
    async *_fetchAllPages(endpoint, accessToken) {
        let nextCursor = null;
        let pageCount = 0;

        do {
            const params = {};
            if (nextCursor) {
                params.$cursor = nextCursor;
            }

            const response = await this._apiGet(endpoint, accessToken, params);
            const data = response.$data || [];

            pageCount++;
            // Only log every 5 pages to reduce verbosity
            if (pageCount % 5 === 1 || !response.$next) {
                const status = response.$next ? 'continuing...' : 'complete';
                logger.debug(`${endpoint}: page ${pageCount} (${status})`);
            }

            // Yield entire page as a batch for bulk processing
            if (data.length > 0) {
                yield data;
            }

            // Check for next page cursor
            // EdLink sometimes returns $next as a full URL with embedded cursor
            // Extract just the cursor value if it's a URL
            if (response.$next) {
                const nextValue = response.$next;
                if (nextValue.startsWith('http')) {
                    // Parse URL and extract cursor parameter
                    try {
                        const url = new URL(nextValue);
                        nextCursor = url.searchParams.get('$cursor') || nextValue;
                    } catch (e) {
                        // URL parsing failed, use the raw value as cursor
                        logger.debug('URL parsing failed for $next cursor, using raw value', { nextValue });
                        nextCursor = nextValue;
                    }
                } else {
                    // Already just a cursor value
                    nextCursor = nextValue;
                }
            } else {
                nextCursor = null;
            }

        } while (nextCursor);
    }

    /**
     * Fetch all items from a paginated endpoint into a single array
     *
     * Convenience wrapper around _fetchAllPages that collects all pages
     * into a single array. Use this when you need all data upfront
     * (e.g., for small datasets like schools in a district).
     *
     * For large datasets, prefer using _fetchAllPages directly to avoid
     * memory issues.
     *
     * @private
     * @async
     * @param {string} endpoint - API endpoint path (e.g., '/graph/schools')
     * @param {string} accessToken - EdLink integration access token
     * @returns {Promise<Array>} All items from all pages combined
     *
     * @example
     * const allSchools = await this._fetchAll('/graph/schools', token);
     * console.log(`Found ${allSchools.length} schools`);
     */
    async _fetchAll(endpoint, accessToken) {
        const items = [];
        for await (const batch of this._fetchAllPages(endpoint, accessToken)) {
            items.push(...batch);
        }
        return items;
    }

    /**
     * Generate OAuth 2.0 authorization URL for EdLink SSO flow
     *
     * Initiates the OAuth flow by creating the URL that redirects users to EdLink's
     * authorization page. Users will authenticate with their SIS credentials and
     * grant Pawse access to their school data.
     *
     * OAuth Flow:
     * 1. Client calls this method to get authorization URL
     * 2. User is redirected to EdLink login page
     * 3. User authenticates and authorizes Pawse
     * 4. EdLink redirects back to redirectUri with authorization code
     * 5. Client exchanges code for access token using exchangeCodeForToken()
     *
     * @param {string} redirectUri - OAuth callback URL (must match EdLink app config)
     * @param {string} state - CSRF protection token (verified on callback)
     * @returns {string} Complete authorization URL to redirect user to
     *
     * @example
     * const authUrl = edLinkService.getAuthorizationUrl(
     *   'https://app.pawseapp.com/api/edlink/callback',
     *   'random-csrf-token-123'
     * );
     * res.redirect(authUrl);
     */
    getAuthorizationUrl(redirectUri, state) {
        const params = new URLSearchParams({
            client_id: this.clientId,
            redirect_uri: redirectUri,
            state: state,
            response_type: 'code',
            scope: 'full'
        });
        return `https://ed.link/sso/login?${params.toString()}`;
    }

    /**
     * Exchange OAuth authorization code for access token
     *
     * Second step of OAuth flow. Exchanges the temporary authorization code
     * received from EdLink callback for a permanent access token that can
     * be used to make API requests.
     *
     * Implements retry logic for reliability during token exchange.
     *
     * @async
     * @param {string} code - Authorization code from OAuth callback URL
     * @param {string} redirectUri - Same redirect URI used in getAuthorizationUrl()
     * @returns {Promise<Object>} Token data object containing access_token and metadata
     * @throws {Error} Throws if token exchange fails after retries
     *
     * @example
     * const tokenData = await edLinkService.exchangeCodeForToken(
     *   req.query.code,
     *   'https://app.pawseapp.com/api/edlink/callback'
     * );
     * // Save tokenData.access_token to EdLinkIntegration model
     */
    async exchangeCodeForToken(code, redirectUri) {
        const maxRetries = 3;
        let lastError;

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                const response = await axios.post('https://ed.link/api/authentication/token', {
                    code: code,
                    client_id: this.clientId,
                    client_secret: this.clientSecret,
                    redirect_uri: redirectUri,
                    grant_type: 'authorization_code'
                }, {
                    timeout: 30000
                });

                if (attempt > 0) {
                    logger.debug(`Token exchange succeeded on attempt ${attempt + 1}`);
                }
                return response.data.$data || response.data;

            } catch (error) {
                lastError = error;

                const status = error.response?.status;
                const isRetryable =
                    status === 429 ||
                    status === 502 ||
                    status === 503 ||
                    status === 504 ||
                    error.code === 'ECONNRESET' ||
                    error.code === 'ETIMEDOUT' ||
                    error.code === 'ENOTFOUND';

                if (!isRetryable || attempt === maxRetries) {
                    logger.error('Error exchanging code for token', error);
                    throw error;
                }

                const delay = 1000 * Math.pow(2, attempt) + Math.random() * 1000;
                logger.warn(`Token exchange failed (${status || error.code}), retrying in ${Math.round(delay/1000)}s (attempt ${attempt + 1}/${maxRetries})...`);
                await new Promise(resolve => setTimeout(resolve, delay));
            }
        }

        throw lastError;
    }

    /**
     * Fetch source/provider information and capability metadata
     *
     * Retrieves integration metadata including the SIS provider name,
     * district ID, and automatically determines which EdLink APIs the
     * provider supports (periods, calendars, days).
     *
     * This metadata is critical for knowing which sync operations to
     * attempt. For example, only 7/37 providers support the Periods API,
     * so we must check capabilities before attempting period sync.
     *
     * @async
     * @param {string} accessToken - EdLink integration access token
     * @returns {Promise<Object>} Source metadata object
     * @returns {string} return.source_id - EdLink source UUID
     * @returns {string} return.source_name - Provider name (e.g., "PowerSchool")
     * @returns {string} return.district_id - EdLink district UUID
     * @returns {string} return.provider - Normalized provider name (lowercase, no spaces)
     * @throws {Error} Throws if API call fails (except 404 which returns defaults)
     *
     * @example
     * const sourceInfo = await edLinkService.getSourceInfo(accessToken);
     * console.log(`Provider: ${sourceInfo.provider}`);
     */
    async getSourceInfo(accessToken) {
        try {
            const response = await this._apiGet('/graph/my/source', accessToken);
            const source = response.$data || response;

            return {
                source_id: source.id,
                source_name: source.application || 'Unknown',
                district_id: source.district_id,
                provider: this.normalizeProviderName(source.application)
            };
        } catch (error) {
            // Handle 404 gracefully - some integrations don't expose /my/source
            if (error.response && error.response.status === 404) {
                logger.info('Source info endpoint not available (404) - using defaults');
                return {
                    source_id: null,
                    source_name: 'Unknown',
                    district_id: null,
                    provider: 'unknown'
                };
            }
            // For other errors, log and throw
            logger.error('Error fetching source info', error);
            throw error;
        }
    }

    /**
     * Normalize provider name for consistent storage and comparison
     *
     * EdLink returns provider names with varying capitalization and spacing
     * (e.g., "PowerSchool", "Infinite Campus", "EdLink Sandbox").
     * This method normalizes them for consistent database storage and lookups.
     *
     * Normalization Rules:
     * - Convert to lowercase
     * - Remove all whitespace
     * - Map "EdLink Sandbox" -> "sandbox"
     * - Map "EdLink" (non-sandbox) -> "edlink"
     *
     * @param {string} providerName - Provider/application name from EdLink API
     * @returns {string} Normalized provider name (lowercase, no spaces)
     *
     * @example
     * normalizeProviderName('PowerSchool') // returns 'powerschool'
     * normalizeProviderName('Infinite Campus') // returns 'infinitecampus'
     * normalizeProviderName('EdLink Sandbox') // returns 'sandbox'
     */
    normalizeProviderName(providerName) {
        if (!providerName) return 'unknown';
        // Convert "Infinite Campus" -> "infinitecampus", "PowerSchool" -> "powerschool"
        const normalized = providerName.toLowerCase().replace(/\s+/g, '');

        // Map "edlinksandbox" to "sandbox" for consistency
        if (normalized.includes('edlink') && normalized.includes('sandbox')) {
            return 'sandbox';
        }
        if (normalized.includes('edlink') && !normalized.includes('sandbox')) {
            return 'edlink';
        }

        return normalized;
    }

    /**
     * Sync district data from EdLink
     *
     * EdLink integrations always have exactly one district per source.
     * This method fetches the district and creates/updates it in MongoDB.
     *
     * The district serves as the top-level organizational entity, with
     * schools belonging to the district.
     *
     * @async
     * @param {Object} integration - EdLinkIntegration Mongoose document
     * @param {string} integration.access_token - Access token for API requests
     * @returns {Promise<Object>} Sync results
     * @returns {boolean} return.districtCreated - Whether a new district was created
     * @returns {boolean} return.districtUpdated - Whether existing district was updated
     * @returns {mongoose.Types.ObjectId} return.districtMongoId - MongoDB _id of the district
     * @returns {Array} return.errors - Any errors encountered
     * @throws {Error} Throws if district fetch fails or no district found
     *
     * @example
     * const districtResults = await edLinkService.syncDistricts(integration);
     * console.log(`District ID: ${districtResults.districtMongoId}`);
     */
    async syncDistricts(integration) {
        const results = {
            districtCreated: false,
            districtUpdated: false,
            districtMongoId: null,
            errors: []
        };

        try {
            logger.info('Syncing district...');

            const response = await this._apiGet('/graph/districts', integration.access_token);
            const districts = response.$data || response;

            if (!Array.isArray(districts) || districts.length === 0) {
                throw new Error('No district found in EdLink response');
            }

            // There's always exactly one district
            const edlinkDistrict = districts[0];

            // Check if district already exists
            let district = await District.findOne({
                district_id: edlinkDistrict.id
            });

            if (district) {
                // Update existing district
                district.district_name = edlinkDistrict.name;
                await district.save();
                results.districtUpdated = true;
                logger.info(`Updated district: ${edlinkDistrict.name}`);
            } else {
                // Create new district
                district = new District({
                    district_id: edlinkDistrict.id,
                    district_name: edlinkDistrict.name
                });
                await district.save();
                results.districtCreated = true;
                logger.info(`Created district: ${edlinkDistrict.name}`);
            }

            results.districtMongoId = district._id;

            return results;
        } catch (error) {
            logger.error('Error syncing district', error);
            throw error;
        }
    }

    /**
     * Sync schools from EdLink with timezone detection and bulk operations
     *
     * Fetches all schools from EdLink and creates/updates them in MongoDB.
     * Uses bulk operations for performance when syncing districts with many schools.
     *
     * School Mapping:
     * Returns schoolMappings object that maps EdLink school IDs to MongoDB _ids.
     * This mapping is critical for subsequent syncs (people, classes, etc.) to
     * correctly associate data with schools.
     *
     * Timezone Handling:
     * EdLink provides timezone data per school (e.g., 'America/Chicago').
     * Falls back to 'America/New_York' if not provided.
     *
     * Performance:
     * - Processes schools in batches (pages)
     * - Uses MongoDB bulkWrite for efficient inserts/updates
     * - Minimizes database queries with batch lookups
     *
     * @async
     * @param {Object} integration - EdLinkIntegration Mongoose document
     * @param {string} integration.access_token - Access token for API requests
     * @param {mongoose.Types.ObjectId} districtMongoId - MongoDB _id of parent district
     * @returns {Promise<Object>} Sync results
     * @returns {number} return.schoolsCreated - Count of new schools created
     * @returns {number} return.schoolsUpdated - Count of existing schools updated
     * @returns {Object} return.schoolMappings - Map of EdLink school_id to MongoDB _id
     * @returns {Array} return.errors - Any errors encountered per school
     * @throws {Error} Throws if schools fetch fails
     *
     * @example
     * const schoolResults = await edLinkService.syncSchools(integration, districtId);
     * const primarySchoolMongoId = schoolResults.schoolMappings['edlink-school-uuid-123'];
     */
    async syncSchools(integration, districtMongoId) {
        const results = {
            schoolsCreated: 0,
            schoolsUpdated: 0,
            schoolMappings: {}, // Map EdLink school_id → MongoDB school._id
            errors: []
        };

        try {
            logger.info('Syncing schools...');

            for await (const batch of this._fetchAllPages('/graph/schools', integration.access_token)) {
                try {
                    // Get all EdLink school IDs in this batch
                    const edlinkSchoolIds = batch.map(s => s.id);

                    // Find existing schools in one query
                    const existingSchools = await School.find({
                        edlink_school_id: { $in: edlinkSchoolIds }
                    });

                    const existingMap = new Map(existingSchools.map(s => [s.edlink_school_id, s]));
                    const bulkOps = [];

                    for (const edlinkSchool of batch) {
                        try {
                            // EdLink-sourced fields only (never overwrite local fields like school_hours, geofence)
                            const edlinkSchoolData = {
                                school_name: edlinkSchool.name,
                                grade_levels: edlinkSchool.grade_levels || [],
                                edlink_school_id: edlinkSchool.id,
                                is_edlink_managed: true,
                                last_edlink_sync: new Date(),
                                has_edlink_integration: true,
                                timezone: edlinkSchool.time_zone || 'America/New_York'
                            };

                            const existing = existingMap.get(edlinkSchool.id);

                            if (existing) {
                                // Update existing school (preserves school_hours_start/end, geofence, settings)
                                bulkOps.push({
                                    updateOne: {
                                        filter: { edlink_school_id: edlinkSchool.id },
                                        update: { $set: edlinkSchoolData }
                                    }
                                });
                                results.schoolMappings[edlinkSchool.id] = existing._id;
                                results.schoolsUpdated++;
                            } else {
                                // Insert new school with default local fields
                                const newSchool = {
                                    ...edlinkSchoolData,
                                    school_hours_start: '08:00',
                                    school_hours_end: '15:00',
                                    district_id: districtMongoId
                                };
                                bulkOps.push({
                                    insertOne: {
                                        document: newSchool
                                    }
                                });
                                results.schoolsCreated++;
                            }

                        } catch (error) {
                            logger.error(`Error preparing school ${edlinkSchool.id}`, error);
                            results.errors.push({
                                school_id: edlinkSchool.id,
                                error: error.message
                            });
                        }
                    }

                    // Execute bulk operations for this batch
                    if (bulkOps.length > 0) {
                        const bulkResult = await School.bulkWrite(bulkOps, { ordered: false });

                        // For newly created schools, we need to query them to get their _id for mappings
                        if (bulkResult.insertedCount > 0) {
                            const newSchools = await School.find({
                                edlink_school_id: { $in: batch.map(s => s.id) },
                                _id: { $nin: Array.from(existingMap.values()).map(s => s._id) }
                            });

                            for (const school of newSchools) {
                                results.schoolMappings[school.edlink_school_id] = school._id;
                            }
                        }
                    }

                } catch (error) {
                    logger.error('Error syncing batch of schools', error);
                    // Add errors for all schools in this batch
                    for (const school of batch) {
                        results.errors.push({
                            school_id: school.id,
                            error: error.message
                        });
                    }
                }
            }

            return results;
        } catch (error) {
            logger.error('Error syncing schools', error);
            throw error;
        }
    }

    /**
     * Sync all people (students and teachers) from EdLink with data minimization
     *
     * Fetches all people from EdLink, filters by role, and creates/updates User records.
     * Implements bulk operations for performance and data minimization for privacy.
     *
     * Data Minimization:
     * - Students: Only syncs name, school, grade level, EdLink identifiers
     * - Students: DOES NOT sync email, birthday, address, demographics
     * - Teachers: Syncs name, email, school, EdLink identifiers for invite workflow
     *
     * Role Filtering:
     * - Students: role includes 'student'
     * - Teachers: role includes 'teacher' or 'administrator'
     * - Skips people with no student/teacher role
     * - Skips people not associated with any synced school
     *
     * Onboarding Codes:
     * - New students get unique onboarding codes for device pairing
     * - Codes generated via generateUniqueCode() utility
     *
     * Performance:
     * - Processes people in batches (pages)
     * - Bulk lookups to minimize database queries
     * - Uses MongoDB bulkWrite for inserts/updates
     *
     * @async
     * @param {Object} integration - EdLinkIntegration Mongoose document
     * @param {string} integration.access_token - Access token for API requests
     * @param {Object} schoolMappings - Map of EdLink school_id to MongoDB school._id
     * @returns {Promise<Object>} Sync results
     * @returns {number} return.studentsCreated - Count of new students created
     * @returns {number} return.studentsUpdated - Count of existing students updated
     * @returns {number} return.teachersCreated - Count of new teachers created
     * @returns {number} return.teachersUpdated - Count of existing teachers updated
     * @returns {Array} return.errors - Any errors encountered per person
     * @throws {Error} Throws if people fetch fails
     *
     * @example
     * const peopleResults = await edLinkService.syncPeople(integration, schoolMappings);
     * console.log(`Synced ${peopleResults.studentsCreated} new students`);
     */
    async syncPeople(integration, schoolMappings) {
        const results = {
            studentsCreated: 0,
            studentsUpdated: 0,
            teachersCreated: 0,
            teachersUpdated: 0,
            errors: []
        };

        try {
            logger.info('Syncing people from EdLink...');

            for await (const batch of this._fetchAllPages('/graph/people', integration.access_token)) {
                try {
                    const validPeople = [];
                    const studentIds = [];
                    const teacherIds = [];
                    const teacherEmails = [];

                    // Filter and categorize people in this batch
                    for (const person of batch) {
                        const edlinkSchoolIds = person.school_ids || [];
                        const mongoSchoolIds = edlinkSchoolIds
                            .map(id => schoolMappings[id])
                            .filter(Boolean);

                        if (mongoSchoolIds.length === 0) continue;

                        const roles = person.roles || [];
                        const isStudent = roles.includes('student');
                        const isTeacher = roles.includes('teacher') || roles.includes('administrator');

                        if (isStudent || isTeacher) {
                            validPeople.push({
                                person,
                                mongoSchoolIds,
                                isStudent,
                                isTeacher
                            });

                            if (isStudent) {
                                studentIds.push(person.id);
                            } else if (isTeacher) {
                                teacherIds.push(person.id);
                                if (person.email) teacherEmails.push(person.email);
                            }
                        }
                    }

                    if (validPeople.length === 0) continue;

                    // Fetch existing users in one query
                    const existingUsers = await User.find({
                        $or: [
                            { edlink_person_id: { $in: [...studentIds, ...teacherIds] } },
                            { email_address: { $in: teacherEmails } }
                        ]
                    });

                    const existingMap = new Map(existingUsers.map(u => [u.edlink_person_id, u]));
                    const bulkOps = [];
                    const transferredStudentIds = [];

                    // Process each person and prepare bulk operations
                    for (const { person, mongoSchoolIds, isStudent, isTeacher } of validPeople) {
                        try {
                            if (isStudent) {
                                const studentData = {
                                    first_name: person.first_name,
                                    middle_name: person.middle_name || null,
                                    last_name: person.last_name,
                                    school_ids: mongoSchoolIds,
                                    primary_school_id: mongoSchoolIds[0],
                                    grade_levels: person.grade_levels || [],
                                    edlink_person_id: person.id,
                                    // edlink_identifiers: person.identifiers || [], // Not needed yet — re-enable if we need SIS/state IDs in the future
                                    is_edlink_managed: true,
                                    last_edlink_sync: new Date()
                                };

                                const existing = existingMap.get(person.id);
                                if (existing) {
                                    const updateFields = {
                                        ...studentData,
                                        'student_details.grade_level': person.grade_levels?.[0]
                                    };

                                    // Detect school transfer: update school_id and mark for token invalidation
                                    if (existing.school_id && mongoSchoolIds[0] &&
                                        existing.school_id.toString() !== mongoSchoolIds[0].toString()) {
                                        updateFields.school_id = mongoSchoolIds[0];
                                        transferredStudentIds.push(existing._id);
                                        logger.info(`Student ${existing._id} transferred schools: ${existing.school_id} → ${mongoSchoolIds[0]}`);
                                    }

                                    bulkOps.push({
                                        updateOne: {
                                            filter: { edlink_person_id: person.id },
                                            update: { $set: updateFields }
                                        }
                                    });
                                    results.studentsUpdated++;
                                } else {
                                    const onboardingCode = await generateUniqueCode();
                                    bulkOps.push({
                                        insertOne: {
                                            document: {
                                                ...studentData,
                                                school_id: mongoSchoolIds[0],
                                                user_type: 'student',
                                                auth_method: 'student_identifier',
                                                account_status: 'pending_setup',
                                                student_details: {
                                                    grade_level: person.grade_levels?.[0],
                                                    onboarding_code: onboardingCode
                                                }
                                            }
                                        }
                                    });
                                    results.studentsCreated++;
                                }
                            } else if (isTeacher) {
                                const teacherData = {
                                    first_name: person.first_name,
                                    middle_name: person.middle_name || null,
                                    last_name: person.last_name,
                                    email_address: person.email,
                                    school_ids: mongoSchoolIds,
                                    primary_school_id: mongoSchoolIds[0],
                                    grade_levels: person.grade_levels || [],
                                    edlink_person_id: person.id,
                                    // edlink_identifiers: person.identifiers || [], // Not needed yet — re-enable if we need SIS/state IDs in the future
                                    is_edlink_managed: true,
                                    last_edlink_sync: new Date()
                                };

                                const existing = existingMap.get(person.id);
                                if (existing) {
                                    const updateFields = { ...teacherData };

                                    // Detect school transfer: update school_id so JWT stays current
                                    if (existing.school_id && mongoSchoolIds[0] &&
                                        existing.school_id.toString() !== mongoSchoolIds[0].toString()) {
                                        updateFields.school_id = mongoSchoolIds[0];
                                        logger.info(`Teacher ${existing._id} transferred schools: ${existing.school_id} → ${mongoSchoolIds[0]}`);
                                    }

                                    bulkOps.push({
                                        updateOne: {
                                            filter: { edlink_person_id: person.id },
                                            update: { $set: updateFields }
                                        }
                                    });
                                    results.teachersUpdated++;
                                } else {
                                    bulkOps.push({
                                        insertOne: {
                                            document: {
                                                ...teacherData,
                                                school_id: mongoSchoolIds[0],
                                                user_type: 'teacher',
                                                auth_method: 'invite',
                                                account_status: 'pending_verification'
                                            }
                                        }
                                    });
                                    results.teachersCreated++;
                                }
                            }
                        } catch (error) {
                            logger.error(`Error preparing person ${person.id}`, error);
                            results.errors.push({
                                person_id: person.id,
                                error: error.message
                            });
                        }
                    }

                    // Execute bulk operations
                    if (bulkOps.length > 0) {
                        await User.bulkWrite(bulkOps, { ordered: false });
                    }

                    // Invalidate refresh tokens for transferred students so their next
                    // API call triggers a token refresh with the correct school_id in the JWT
                    if (transferredStudentIds.length > 0) {
                        const deleted = await RefreshToken.deleteMany({ user_id: { $in: transferredStudentIds } });
                        logger.info(`Invalidated ${deleted.deletedCount} refresh token(s) for ${transferredStudentIds.length} transferred student(s)`);
                    }

                } catch (error) {
                    logger.error('Error syncing batch of people', error);
                    for (const person of batch) {
                        results.errors.push({
                            person_id: person.id,
                            error: error.message
                        });
                    }
                }
            }

            logger.info(`People sync complete: ${results.studentsCreated} students created, ${results.studentsUpdated} students updated, ${results.teachersCreated} teachers created, ${results.teachersUpdated} teachers updated`);

            return results;
        } catch (error) {
            logger.error('Error syncing people', error);
            throw error;
        }
    }

    /**
     * Create or update a single student user record
     *
     * Helper method for syncing individual student. Implements data minimization
     * by only syncing essential fields required for device management.
     *
     * Privacy Note:
     * Deliberately excludes email, demographics, address, birthday to minimize
     * student PII exposure per privacy-by-design principles.
     *
     * @private
     * @async
     * @param {Array<mongoose.Types.ObjectId>} schoolIds - MongoDB school IDs for this student
     * @param {Object} person - EdLink person object
     * @param {Object} results - Results object to update (mutated)
     */
    async _syncStudent(schoolIds, person, results) {
        // Find by edlink_person_id only (students don't use email auth)
        const existingStudent = await User.findOne({
            edlink_person_id: person.id
        });

        // DATA MINIMIZATION: Only sync essential fields for phone restriction functionality
        const studentData = {
            first_name: person.first_name,
            middle_name: person.middle_name || null,
            last_name: person.last_name,
            // DO NOT sync email_address for students - they don't need email-based auth
            school_ids: schoolIds,
            primary_school_id: schoolIds[0],
            grade_levels: person.grade_levels || [], // For basic reporting only
            edlink_person_id: person.id,
            // edlink_identifiers: person.identifiers || [], // Not needed yet — re-enable if we need SIS/state IDs in the future
            is_edlink_managed: true,
            last_edlink_sync: new Date()
            // NOTE: Demographics, address, birthday, etc. NOT synced for privacy
        };

        // Add grade level to student_details
        studentData.student_details = {
            ...existingStudent?.student_details,
            grade_level: person.grade_levels?.[0]
        };

        if (existingStudent) {
            // Update existing student
            Object.assign(existingStudent, studentData);
            await existingStudent.save();
            results.studentsUpdated++;
        } else {
            // Create new student
            const onboardingCode = await generateUniqueCode();
            const newStudent = new User({
                ...studentData,
                school_id: schoolIds[0], // Legacy field
                user_type: 'student',
                auth_method: 'student_identifier',
                account_status: 'pending_setup',
                student_details: {
                    ...studentData.student_details,
                    onboarding_code: onboardingCode
                }
            });
            await newStudent.save();
            results.studentsCreated++;
        }
    }

    /**
     * Create or update a single teacher user record
     *
     * Helper method for syncing individual teacher. Teachers are created with
     * 'invite' auth method and must set their password before first login.
     *
     * Teacher Matching:
     * Matches existing teachers by either edlink_person_id OR email_address
     * to handle cases where teachers may have been manually created before EdLink sync.
     *
     * @private
     * @async
     * @param {Array<mongoose.Types.ObjectId>} schoolIds - MongoDB school IDs for this teacher
     * @param {Object} person - EdLink person object
     * @param {Object} results - Results object to update (mutated)
     */
    async _syncTeacher(schoolIds, person, results) {
        const existingTeacher = await User.findOne({
            $or: [
                { edlink_person_id: person.id },
                { email_address: person.email }
            ]
        });

        const teacherData = {
            first_name: person.first_name,
            middle_name: person.middle_name || null,
            last_name: person.last_name,
            email_address: person.email,
            school_ids: schoolIds,
            primary_school_id: schoolIds[0],
            grade_levels: person.grade_levels || [],
            edlink_person_id: person.id,
            // edlink_identifiers: person.identifiers || [], // Not needed yet — re-enable if we need SIS/state IDs in the future
            is_edlink_managed: true,
            last_edlink_sync: new Date()
        };

        if (existingTeacher) {
            // Update existing teacher (preserve auth settings)
            Object.assign(existingTeacher, teacherData);
            await existingTeacher.save();
            results.teachersUpdated++;
        } else {
            // Create new teacher with invite auth method (no password yet)
            const newTeacher = new User({
                ...teacherData,
                school_id: schoolIds[0], // Legacy field
                user_type: 'teacher',
                auth_method: 'invite', // Use invite method - no password_hash required
                account_status: 'pending_verification' // Needs to be invited/set password
            });
            await newTeacher.save();
            results.teachersCreated++;
        }
    }


    /**
     * Create or update a single session (academic term)
     *
     * Helper method for creating/updating individual sessions.
     * Sessions represent academic terms like semesters, trimesters, or quarters.
     *
     * @private
     * @async
     * @param {Object} edlinkSession - EdLink session object
     * @param {mongoose.Types.ObjectId} mongoSchoolId - MongoDB school _id
     * @param {Object} results - Results object to update (mutated)
     */
    async _createOrUpdateSession(edlinkSession, mongoSchoolId, results) {
        // Check if session already exists for this school
        let session = await Session.findOne({
            edlink_session_id: edlinkSession.id,
            school_id: mongoSchoolId
        });

        const sessionData = {
            name: edlinkSession.name,
            start_date: new Date(edlinkSession.start_date),
            end_date: new Date(edlinkSession.end_date),
            is_active: true,
            last_edlink_sync: new Date()
        };

        if (session) {
            Object.assign(session, sessionData);
            await session.save();
            results.sessionsUpdated++;
        } else {
            session = new Session({
                ...sessionData,
                school_id: mongoSchoolId,
                edlink_session_id: edlinkSession.id
            });
            await session.save();
            results.sessionsCreated++;
        }
    }

    /**
     * Sync sessions (academic terms/semesters) from EdLink
     *
     * Sessions represent academic terms like Fall 2024, Spring 2025, Q1, etc.
     * EdLink sessions can be district-wide or school-specific.
     *
     * District-Wide Sessions:
     * If session has no school_id, it's created for ALL schools in the district.
     * This handles unified calendars where all schools share the same terms.
     *
     * School-Specific Sessions:
     * If session has a school_id, it's created only for that school.
     * Handles year-round schools or alternative calendars.
     *
     * Performance:
     * - Uses bulk operations for efficient inserts/updates
     * - Pre-fetches existing sessions to minimize queries
     *
     * @async
     * @param {Object} integration - EdLinkIntegration Mongoose document
     * @param {string} integration.access_token - Access token for API requests
     * @param {Object} schoolMappings - Map of EdLink school_id to MongoDB school._id
     * @returns {Promise<Object>} Sync results
     * @returns {number} return.sessionsCreated - Count of new sessions created
     * @returns {number} return.sessionsUpdated - Count of existing sessions updated
     * @returns {Array} return.errors - Any errors encountered per session
     * @throws {Error} Throws if sessions fetch fails
     *
     * @example
     * const sessionResults = await edLinkService.syncSessions(integration, schoolMappings);
     */
    async syncSessions(integration, schoolMappings) {
        const results = {
            sessionsCreated: 0,
            sessionsUpdated: 0,
            errors: []
        };

        try {
            logger.info('Syncing sessions...');

            for await (const batch of this._fetchAllPages('/graph/sessions', integration.access_token)) {
                try {
                    // Expand sessions to (session, schoolId) pairs
                    const sessionSchoolPairs = [];

                    for (const edlinkSession of batch) {
                        if (!edlinkSession.school_id) {
                            // District-wide session - create for ALL schools
                            for (const mongoSchoolId of Object.values(schoolMappings)) {
                                sessionSchoolPairs.push({ edlinkSession, mongoSchoolId });
                            }
                        } else {
                            // School-specific session
                            const mongoSchoolId = schoolMappings[edlinkSession.school_id];
                            if (mongoSchoolId) {
                                sessionSchoolPairs.push({ edlinkSession, mongoSchoolId });
                            }
                        }
                    }

                    if (sessionSchoolPairs.length === 0) continue;

                    // Find existing sessions
                    const lookupCriteria = sessionSchoolPairs.map(pair => ({
                        edlink_session_id: pair.edlinkSession.id,
                        school_id: pair.mongoSchoolId
                    }));

                    const existingSessions = await Session.find({
                        $or: lookupCriteria
                    });

                    const existingMap = new Map(
                        existingSessions.map(s => [`${s.edlink_session_id}:${s.school_id}`, s])
                    );

                    const bulkOps = [];

                    for (const { edlinkSession, mongoSchoolId } of sessionSchoolPairs) {
                        try {
                            const sessionData = {
                                name: edlinkSession.name,
                                start_date: new Date(edlinkSession.start_date),
                                end_date: new Date(edlinkSession.end_date),
                                is_edlink_managed: true,
                                is_active: true,
                                last_edlink_sync: new Date()
                            };

                            const key = `${edlinkSession.id}:${mongoSchoolId}`;
                            const existing = existingMap.get(key);

                            if (existing) {
                                bulkOps.push({
                                    updateOne: {
                                        filter: {
                                            edlink_session_id: edlinkSession.id,
                                            school_id: mongoSchoolId
                                        },
                                        update: { $set: sessionData }
                                    }
                                });
                                results.sessionsUpdated++;
                            } else {
                                bulkOps.push({
                                    insertOne: {
                                        document: {
                                            ...sessionData,
                                            school_id: mongoSchoolId,
                                            edlink_session_id: edlinkSession.id
                                        }
                                    }
                                });
                                results.sessionsCreated++;
                            }
                        } catch (error) {
                            logger.error(`Error preparing session ${edlinkSession.id}`, error);
                            results.errors.push({
                                session_id: edlinkSession.id,
                                error: error.message
                            });
                        }
                    }

                    // Execute bulk operations
                    if (bulkOps.length > 0) {
                        await Session.bulkWrite(bulkOps, { ordered: false });
                    }

                } catch (error) {
                    logger.error('Error syncing batch of sessions', error);
                    for (const session of batch) {
                        results.errors.push({
                            session_id: session.id,
                            error: error.message
                        });
                    }
                }
            }

            logger.info(`Sessions sync complete: ${results.sessionsCreated} created, ${results.sessionsUpdated} updated`);

            return results;
        } catch (error) {
            logger.error('Error syncing sessions', error);
            throw error;
        }
    }

    /**
     * Sync courses (course catalog/templates) from EdLink
     *
     * Courses represent course templates/catalog entries like "Algebra I",
     * "AP Biology", "English 10". They're distinct from ClassInstances which
     * represent specific sections students actually attend.
     *
     * Course vs ClassInstance:
     * - Course: Template (e.g., "AP Biology")
     * - ClassInstance: Specific section (e.g., "AP Biology - Period 3 - Room 204")
     *
     * Subject Mapping:
     * EdLink provides subjects array. We take the first subject or default to "General".
     *
     * @async
     * @param {Object} integration - EdLinkIntegration Mongoose document
     * @param {string} integration.access_token - Access token for API requests
     * @param {Object} schoolMappings - Map of EdLink school_id to MongoDB school._id
     * @returns {Promise<Object>} Sync results
     * @returns {number} return.coursesCreated - Count of new courses created
     * @returns {number} return.coursesUpdated - Count of existing courses updated
     * @returns {Array} return.errors - Any errors encountered per course
     * @throws {Error} Throws if courses fetch fails
     *
     * @example
     * const courseResults = await edLinkService.syncCourses(integration, schoolMappings);
     */
    async syncCourses(integration, schoolMappings) {
        const results = {
            coursesCreated: 0,
            coursesUpdated: 0,
            errors: []
        };

        try {
            logger.info('Syncing courses...');

            for await (const batch of this._fetchAllPages('/graph/courses', integration.access_token)) {
                try {
                    // Filter valid courses and collect IDs
                    const validCourses = [];
                    const courseIds = [];

                    for (const edlinkCourse of batch) {
                        const edlinkSchoolId = edlinkCourse.school_id;

                        if (!edlinkSchoolId) {
                            logger.warn(`Course ${edlinkCourse.id} has no school_id, skipping`);
                            continue;
                        }

                        const mongoSchoolId = schoolMappings[edlinkSchoolId];
                        if (!mongoSchoolId) continue;

                        validCourses.push({ edlinkCourse, mongoSchoolId });
                        courseIds.push(edlinkCourse.id);
                    }

                    if (validCourses.length === 0) continue;

                    // Find existing courses in one query
                    const existingCourses = await Course.find({
                        edlink_course_id: { $in: courseIds }
                    });

                    const existingMap = new Map(existingCourses.map(c => [c.edlink_course_id, c]));
                    const bulkOps = [];

                    for (const { edlinkCourse, mongoSchoolId } of validCourses) {
                        try {
                            const courseData = {
                                name: edlinkCourse.name,
                                code: edlinkCourse.code,
                                description: edlinkCourse.description,
                                grade_levels: edlinkCourse.grade_levels || [],
                                subject: edlinkCourse.subjects?.[0] || 'General',
                                properties: edlinkCourse.properties || {},
                                identifiers: edlinkCourse.identifiers || [],
                                is_edlink_managed: true,
                                last_edlink_sync: new Date()
                            };

                            const existing = existingMap.get(edlinkCourse.id);

                            if (existing) {
                                bulkOps.push({
                                    updateOne: {
                                        filter: { edlink_course_id: edlinkCourse.id },
                                        update: { $set: courseData }
                                    }
                                });
                                results.coursesUpdated++;
                            } else {
                                bulkOps.push({
                                    insertOne: {
                                        document: {
                                            ...courseData,
                                            school_id: mongoSchoolId,
                                            edlink_course_id: edlinkCourse.id
                                        }
                                    }
                                });
                                results.coursesCreated++;
                            }
                        } catch (error) {
                            logger.error(`Error preparing course ${edlinkCourse.id}`, error);
                            results.errors.push({
                                course_id: edlinkCourse.id,
                                error: error.message
                            });
                        }
                    }

                    // Execute bulk operations
                    if (bulkOps.length > 0) {
                        await Course.bulkWrite(bulkOps, { ordered: false });
                    }

                } catch (error) {
                    logger.error('Error syncing batch of courses', error);
                    for (const course of batch) {
                        results.errors.push({
                            course_id: course.id,
                            error: error.message
                        });
                    }
                }
            }

            logger.info(`Courses sync complete: ${results.coursesCreated} created, ${results.coursesUpdated} updated`);

            return results;
        } catch (error) {
            logger.error('Error syncing courses', error);
            throw error;
        }
    }

    /**
     * Sync class instances (course sections) from EdLink
     *
     * ClassInstances represent actual course sections that students attend,
     * distinct from Course templates. For example:
     * - Course: "AP Biology" (template)
     * - ClassInstance: "AP Biology - Period 3 - Ms. Smith - Room 204" (actual section)
     *
     * Relationship Mapping:
     * This method maps EdLink UUIDs to MongoDB ObjectIds for:
     * - course_id: Links to Course template
     * - session_ids: Academic terms when class is offered
     * - period_ids: When the class meets (e.g., Period 3, M/W/F)
     *
     * Performance Optimization:
     * - Batches API pagination with bulk database operations
     * - Pre-fetches all related entities (courses, sessions, periods) in parallel
     * - Uses Map lookups for O(1) relationship resolution
     *
     * State Tracking:
     * Classes can have state: 'active', 'archived', 'draft'
     * Active classes are shown to teachers and students.
     *
     * @async
     * @param {Object} integration - EdLinkIntegration Mongoose document
     * @param {string} integration.access_token - Access token for API requests
     * @param {Object} schoolMappings - Map of EdLink school_id to MongoDB school._id
     * @returns {Promise<Object>} Sync results
     * @returns {number} return.classInstancesCreated - Count of new class sections created
     * @returns {number} return.classInstancesUpdated - Count of existing class sections updated
     * @returns {Array} return.errors - Any errors encountered per class
     * @throws {Error} Throws if class instances fetch fails
     *
     * @example
     * const classResults = await edLinkService.syncClassInstances(integration, schoolMappings);
     * console.log(`Synced ${classResults.classInstancesCreated} new class sections`);
     */
    async syncClassInstances(integration, schoolMappings) {
        const results = {
            classInstancesCreated: 0,
            classInstancesUpdated: 0,
            errors: []
        };

        try {
            logger.info('Syncing class instances...');

            for await (const batch of this._fetchAllPages('/graph/classes', integration.access_token)) {
                try {
                    // Filter valid classes and collect all IDs we need to look up
                    const validClasses = [];
                    const classIds = [];
                    const courseIds = new Set();
                    const sessionIds = new Set();
                    const periodIds = new Set();
                    const schoolIdsInBatch = new Set();

                    for (const edlinkClass of batch) {
                        const edlinkSchoolId = edlinkClass.school_id;
                        const mongoSchoolId = schoolMappings[edlinkSchoolId];

                        if (!mongoSchoolId) continue;

                        validClasses.push({ edlinkClass, mongoSchoolId });
                        classIds.push(edlinkClass.id);
                        schoolIdsInBatch.add(mongoSchoolId);

                        if (edlinkClass.course_id) courseIds.add(edlinkClass.course_id);
                        if (edlinkClass.session_ids) edlinkClass.session_ids.forEach(id => sessionIds.add(id));
                        if (edlinkClass.period_ids) edlinkClass.period_ids.forEach(id => periodIds.add(id));
                    }

                    if (validClasses.length === 0) continue;

                    // Bulk fetch all referenced entities
                    const [existingClasses, courses, sessions, periods] = await Promise.all([
                        ClassInstance.find({ edlink_class_id: { $in: classIds } }),
                        courseIds.size > 0 ? Course.find({
                            edlink_course_id: { $in: Array.from(courseIds) },
                            school_id: { $in: Array.from(schoolIdsInBatch) }
                        }) : [],
                        sessionIds.size > 0 ? Session.find({
                            edlink_session_id: { $in: Array.from(sessionIds) },
                            school_id: { $in: Array.from(schoolIdsInBatch) }
                        }) : [],
                        periodIds.size > 0 ? Period.find({
                            edlink_period_id: { $in: Array.from(periodIds) },
                            school_id: { $in: Array.from(schoolIdsInBatch) }
                        }) : []
                    ]);

                    // Build lookup maps
                    const existingMap = new Map(existingClasses.map(c => [c.edlink_class_id, c]));
                    const courseMap = new Map(courses.map(c => [`${c.edlink_course_id}:${c.school_id}`, c._id]));
                    const sessionMap = new Map(sessions.map(s => [`${s.edlink_session_id}:${s.school_id}`, s._id]));
                    const periodMap = new Map(periods.map(p => [`${p.edlink_period_id}:${p.school_id}`, p._id]));

                    const bulkOps = [];

                    for (const { edlinkClass, mongoSchoolId } of validClasses) {
                        try {
                            // Map course ID
                            let courseId = null;
                            if (edlinkClass.course_id) {
                                courseId = courseMap.get(`${edlinkClass.course_id}:${mongoSchoolId}`);
                            }

                            // Map session IDs
                            const mappedSessionIds = [];
                            if (edlinkClass.session_ids && edlinkClass.session_ids.length > 0) {
                                for (const sessionUuid of edlinkClass.session_ids) {
                                    const sessionId = sessionMap.get(`${sessionUuid}:${mongoSchoolId}`);
                                    if (sessionId) mappedSessionIds.push(sessionId);
                                }
                            }

                            // Map period IDs
                            const mappedPeriodIds = [];
                            if (edlinkClass.period_ids && edlinkClass.period_ids.length > 0) {
                                for (const periodUuid of edlinkClass.period_ids) {
                                    const periodId = periodMap.get(`${periodUuid}:${mongoSchoolId}`);
                                    if (periodId) mappedPeriodIds.push(periodId);
                                }
                            }

                            const classData = {
                                name: edlinkClass.name,
                                description: edlinkClass.description,
                                state: edlinkClass.state || 'active',
                                grade_levels: edlinkClass.grade_levels || [],
                                session_ids: mappedSessionIds,
                                period_ids: mappedPeriodIds,
                                course_id: courseId,
                                properties: edlinkClass.properties || {},
                                identifiers: edlinkClass.identifiers || [],
                                is_edlink_managed: true,
                                last_edlink_sync: new Date()
                            };

                            const existing = existingMap.get(edlinkClass.id);

                            if (existing) {
                                bulkOps.push({
                                    updateOne: {
                                        filter: { edlink_class_id: edlinkClass.id },
                                        update: { $set: classData }
                                    }
                                });
                                results.classInstancesUpdated++;
                            } else {
                                bulkOps.push({
                                    insertOne: {
                                        document: {
                                            ...classData,
                                            school_id: mongoSchoolId,
                                            edlink_class_id: edlinkClass.id
                                        }
                                    }
                                });
                                results.classInstancesCreated++;
                            }
                        } catch (error) {
                            logger.error(`Error preparing class ${edlinkClass.id}`, error);
                            results.errors.push({
                                class_id: edlinkClass.id,
                                error: error.message
                            });
                        }
                    }

                    // Execute bulk operations
                    if (bulkOps.length > 0) {
                        await ClassInstance.bulkWrite(bulkOps, { ordered: false });
                    }

                } catch (error) {
                    logger.error('Error syncing batch of class instances', error);
                    for (const edlinkClass of batch) {
                        results.errors.push({
                            class_id: edlinkClass.id,
                            error: error.message
                        });
                    }
                }
            }

            logger.info(`Class instances sync complete: ${results.classInstancesCreated} created, ${results.classInstancesUpdated} updated`);

            return results;
        } catch (error) {
            logger.error('Error syncing class instances', error);
            throw error;
        }
    }

    /**
     * Sync enrollments (student-class assignments) from EdLink
     *
     * Enrollments represent the many-to-many relationship between students/teachers
     * and class sections. They answer: "Who is in which class?"
     *
     * Enrollment Roles:
     * - 'student': Student enrolled in class
     * - 'teacher': Primary teacher for class
     * - 'ta': Teaching assistant
     *
     * Performance Optimization (CRITICAL):
     * This is the most data-intensive sync operation. A typical high school can have
     * 50,000+ enrollments (2,000 students × 7 classes + teacher assignments).
     *
     * Optimization Strategies:
     * 1. Pre-fetch ALL people and classes for the school into memory Maps
     * 2. Use Maps for O(1) lookup instead of database queries per enrollment
     * 3. Process API pages in batches with bulk inserts/updates
     * 4. Only sync enrollments for the specified school (not all schools)
     *
     * School Scoping:
     * Unlike other sync methods, this only syncs ONE school's enrollments at a time
     * to avoid memory issues with large multi-school districts.
     *
     * @async
     * @param {Object} integration - EdLinkIntegration Mongoose document
     * @param {string} integration.access_token - Access token for API requests
     * @param {mongoose.Types.ObjectId} schoolMongoId - MongoDB _id of specific school to sync
     * @returns {Promise<Object>} Sync results
     * @returns {number} return.enrollmentsCreated - Count of new enrollments created
     * @returns {number} return.enrollmentsUpdated - Count of existing enrollments updated
     * @returns {Array} return.errors - Any errors encountered per enrollment
     * @throws {Error} Throws if enrollments fetch fails
     *
     * @example
     * const enrollmentResults = await edLinkService.syncEnrollments(integration, schoolId);
     * console.log(`Synced ${enrollmentResults.enrollmentsCreated} student-class assignments`);
     */
    async syncEnrollments(integration, schoolMongoId) {
        const results = {
            enrollmentsCreated: 0,
            enrollmentsUpdated: 0,
            errors: []
        };

        try {
            logger.info(`Syncing enrollments for school ${schoolMongoId}...`);

            // OPTIMIZATION: Fetch all people and class instances upfront - ONLY FOR THIS SCHOOL
            const allPeople = await User.find({
                edlink_person_id: { $exists: true, $ne: null },
                $or: [
                    { school_id: schoolMongoId },
                    { primary_school_id: schoolMongoId },
                    { school_ids: schoolMongoId }
                ]
            }).select('_id edlink_person_id').lean();

            const allClasses = await ClassInstance.find({
                edlink_class_id: { $exists: true, $ne: null },
                school_id: schoolMongoId
            }).select('_id edlink_class_id').lean();

            // Create lookup maps for O(1) access
            const personMap = new Map(allPeople.map(p => [p.edlink_person_id, p._id]));
            const classMap = new Map(allClasses.map(c => [c.edlink_class_id, c._id]));

            let processedCount = 0;

            for await (const batch of this._fetchAllPages('/graph/enrollments', integration.access_token)) {
                try {
                    const bulkOps = [];

                    for (const edlinkEnrollment of batch) {
                        try {
                            processedCount++;

                            // Find corresponding person using map
                            const personMongoId = personMap.get(edlinkEnrollment.person_id);
                            if (!personMongoId) {
                                continue;
                            }

                            // Find corresponding class instance using map
                            const classMongoId = classMap.get(edlinkEnrollment.class_id);
                            if (!classMongoId) {
                                continue;
                            }

                            const enrollmentData = {
                                person_id: personMongoId,
                                class_instance_id: classMongoId,
                                role: edlinkEnrollment.role,
                                state: edlinkEnrollment.state || 'active',
                                primary: edlinkEnrollment.primary,
                                start_date: edlinkEnrollment.start_date ? new Date(edlinkEnrollment.start_date) : null,
                                end_date: edlinkEnrollment.end_date ? new Date(edlinkEnrollment.end_date) : null,
                                properties: edlinkEnrollment.properties || {},
                                identifiers: edlinkEnrollment.identifiers || [],
                                is_edlink_managed: true,
                                last_edlink_sync: new Date()
                            };

                            // Use upsert by edlink_enrollment_id to handle both create and update
                            // This avoids duplicate key errors when enrollments exist but weren't
                            // found in the pre-fetch (e.g., student moved to a different class)
                            bulkOps.push({
                                updateOne: {
                                    filter: { edlink_enrollment_id: edlinkEnrollment.id },
                                    update: { $set: enrollmentData },
                                    upsert: true
                                }
                            });

                        } catch (error) {
                            logger.error(`Error processing enrollment ${edlinkEnrollment.id}`, error);
                            results.errors.push({
                                enrollment_id: edlinkEnrollment.id,
                                error: error.message
                            });
                        }
                    }

                    if (bulkOps.length > 0) {
                        const bulkResult = await Enrollment.bulkWrite(bulkOps, { ordered: false });
                        results.enrollmentsCreated += bulkResult.upsertedCount;
                        results.enrollmentsUpdated += bulkResult.modifiedCount;
                    }

                } catch (error) {
                    logger.error('Error syncing batch of enrollments', error);
                    for (const enrollment of batch) {
                        results.errors.push({
                            enrollment_id: enrollment.id,
                            error: error.message
                        });
                    }
                }
            }

            logger.info(`Enrollments sync complete: ${results.enrollmentsCreated} created, ${results.enrollmentsUpdated} updated`);

            return results;
        } catch (error) {
            logger.error('Error syncing enrollments', error);
            throw error;
        }
    }

    /**
     * Fetch schools from EdLink without saving to database
     *
     * Retrieves school list from EdLink API without creating/updating database records.
     * Used by fullSync() to determine which school to sync before clearing existing data.
     *
     * This is a read-only operation that doesn't modify the database.
     *
     * @async
     * @param {Object} integration - EdLinkIntegration Mongoose document
     * @param {string} integration.access_token - Access token for API requests
     * @returns {Promise<Array>} Array of EdLink school objects (raw API data)
     *
     * @example
     * const schools = await edLinkService.fetchSchoolsFromEdLink(integration);
     * console.log(`Found ${schools.length} schools: ${schools.map(s => s.name).join(', ')}`);
     */
    async fetchSchoolsFromEdLink(integration) {
        return await this._fetchAll('/graph/schools', integration.access_token);
    }

    /**
     * List available schools from EdLink using just an access token
     *
     * Utility method for development and debugging. Fetches schools without
     * requiring a full integration object. Useful for:
     * - Dev scripts to preview available schools
     * - Testing EdLink connections
     * - School selection UI before integration setup
     *
     * @async
     * @param {string} accessToken - EdLink integration access token
     * @returns {Promise<Array>} Array of EdLink school objects (raw API data)
     *
     * @example
     * // Dev script usage
     * const schools = await edLinkService.listSchools(process.env.EDLINK_TOKEN);
     * schools.forEach((s, i) => console.log(`${i}: ${s.name}`));
     */
    async listSchools(accessToken) {
        return await this._fetchAll('/graph/schools', accessToken);
    }

    /**
     * Clear all EdLink-managed data from the database
     *
     * DESTRUCTIVE OPERATION - Development utility only.
     * Deletes all EdLink-synced data from all collections to enable clean re-sync.
     *
     * What Gets Deleted:
     * - All users with is_edlink_managed: true (students, teachers)
     * - All EdLink-managed classes, periods, sessions, courses
     * - All enrollments with is_edlink_managed: true
     * - All EdLink-managed schools, calendars, days
     * - ALL districts (no flag to check)
     * - ALL EdLinkIntegration records
     *
     * What's Preserved:
     * - Manually created users (admins, non-EdLink users)
     * - Manually created schools and classes
     * - Policies and other app configuration
     *
     * WARNING: This is irreversible. Use only for development/testing.
     *
     * @async
     * @returns {Promise<Object>} Delete counts for each collection
     * @returns {number} return.users - Users deleted
     * @returns {number} return.classes - ClassInstances deleted
     * @returns {number} return.periods - Periods deleted
     * @returns {number} return.sessions - Sessions deleted
     * @returns {number} return.courses - Courses deleted
     * @returns {number} return.enrollments - Enrollments deleted
     * @returns {number} return.schools - Schools deleted
     * @returns {number} return.calendars - Calendars deleted
     * @returns {number} return.days - Days deleted
     * @returns {number} return.districts - Districts deleted
     * @returns {number} return.integrations - EdLinkIntegrations deleted
     *
     * @example
     * // Development environment reset
     * const results = await edLinkService.dangerouslyDeleteAllEdLinkData();
     * console.log(`Cleared ${results.users} users, ${results.classes} classes`);
     */
    async dangerouslyDeleteAllEdLinkData() {
        logger.info('Clearing all EdLink-managed data...');

        const deleteResults = await Promise.all([
            User.deleteMany({ is_edlink_managed: true }),
            ClassInstance.deleteMany({ is_edlink_managed: true }),
            Period.deleteMany({ is_edlink_managed: true }),
            Session.deleteMany({ is_edlink_managed: true }),
            Course.deleteMany({ is_edlink_managed: true }),
            Enrollment.deleteMany({ is_edlink_managed: true }),
            School.deleteMany({ is_edlink_managed: true }),
            Calendar.deleteMany({ is_edlink_managed: true }),
            Day.deleteMany({ is_edlink_managed: true }),
            District.deleteMany({}), // Districts don't have is_edlink_managed flag
            EdLinkIntegration.deleteMany({})
        ]);

        const results = {
            users: deleteResults[0].deletedCount,
            classes: deleteResults[1].deletedCount,
            periods: deleteResults[2].deletedCount,
            sessions: deleteResults[3].deletedCount,
            courses: deleteResults[4].deletedCount,
            enrollments: deleteResults[5].deletedCount,
            schools: deleteResults[6].deletedCount,
            calendars: deleteResults[7].deletedCount,
            days: deleteResults[8].deletedCount,
            districts: deleteResults[9].deletedCount,
            integrations: deleteResults[10].deletedCount
        };

        logger.info(`Cleared: ${results.users} users, ${results.classes} classes, ${results.periods} periods, ${results.sessions} sessions, ${results.courses} courses, ${results.enrollments} enrollments, ${results.schools} schools, ${results.districts} districts, ${results.integrations} integrations`);

        return results;
    }

    /**
     * Master sync orchestrator - coordinates entire EdLink data synchronization
     *
     * This is the main entry point for syncing all school data from EdLink.
     * Orchestrates the complete sync pipeline in the correct dependency order.
     *
     * Sync Pipeline (9 steps):
     * 1. Sync district (always exactly one)
     * 2. Fetch schools list from EdLink
     * 3. Select primary school by index
     * 4. Upsert primary school (create or update by EdLink ID)
     * 5. Sync sessions (academic terms)
     * 6. Sync courses (course catalog)
     * 7. Sync people (students, teachers)
     * 8. Sync class instances (course sections)
     * 9. Sync enrollments (student-class assignments) - for primary school only
     * 10. Deactivate stale records not seen in this sync
     *
     * Single-School Strategy:
     * Pawse uses a single-school-per-admin model. Even if a district has
     * multiple schools in EdLink, we only sync ONE school per integration.
     * This simplifies permissions and data scoping.
     *
     * Incremental Upsert Strategy:
     * Records are created or updated by their EdLink IDs (never deleted).
     * After sync, records with last_edlink_sync older than syncStartTime
     * are soft-deleted (deactivated/inactive) — they were removed from the SIS.
     * This preserves MongoDB _id references for dependent models like
     * DeviceEnrollment, ComplianceLog, TeacherException, etc.
     *
     * Admin Linking:
     * If adminUserId provided (first sync only), associates the admin user with the synced school.
     *
     * Error Handling:
     * - Updates integration.sync_status to 'error' on failure
     * - Logs errors to integration.error_log
     * - Increments integration.sync_stats.failed_syncs
     *
     * Performance Tracking:
     * - Records sync duration in integration.last_sync_duration_ms
     * - Updates sync_stats with counts of synced entities
     *
     * @async
     * @param {mongoose.Types.ObjectId} integrationId - EdLinkIntegration MongoDB _id
     * @param {mongoose.Types.ObjectId} [adminUserId=null] - Admin user to link to all schools
     * @returns {Promise<Object>} Combined sync results from all steps
     * @returns {boolean} return.success - Whether sync completed successfully
     * @returns {number} return.duration_ms - Total sync duration in milliseconds
     * @returns {Object} return.district - District sync results
     * @returns {Object} return.schools - Schools sync results (includes allSchoolMongoIds)
     * @returns {Object} return.sessions - Sessions sync results
     * @returns {Object} return.courses - Courses sync results
     * @returns {Object} return.people - People sync results (students + teachers)
     * @returns {Object} return.classes - ClassInstances sync results
     * @returns {Object} return.enrollments - Enrollments sync results (aggregated across all schools)
     * @throws {Error} Throws if any critical sync step fails
     *
     * @example
     * // Sync all schools in district for admin user
     * const results = await edLinkService.fullSync(integrationId, adminUserId);
     * console.log(`Synced ${results.schools.allSchoolMongoIds.length} schools in ${results.duration_ms}ms`);
     */
    async fullSync(integrationId, adminUserId = null) {
        const startTime = Date.now();

        try {
            logger.info(`Starting full sync for integration ${integrationId}${adminUserId ? ` (linking admin ${adminUserId})` : ''}`);

            const integration = await EdLinkIntegration.findById(integrationId);
            if (!integration) {
                throw new Error('EdLink integration not found');
            }

            // Step 1: Sync district (there's always exactly one)
            const districtResults = await this.syncDistricts(integration);

            // Step 2: Sync ALL schools via syncSchools() (handles bulk create/update)
            const schoolResults = await this.syncSchools(integration, districtResults.districtMongoId);
            const allSchoolMongoIds = Object.values(schoolResults.schoolMappings);
            const primarySchoolMongoId = allSchoolMongoIds[0] || null;

            logger.info(`Synced ${allSchoolMongoIds.length} school(s)`);

            // Step 3: Link integration to all schools and set edlink_integration_id on each school
            if (allSchoolMongoIds.length > 0) {
                // Set edlink_integration_id on all synced schools
                await School.updateMany(
                    { _id: { $in: allSchoolMongoIds } },
                    { $set: { edlink_integration_id: integration._id } }
                );

                // Seed recommended policies for newly created schools
                if (schoolResults.schoolsCreated > 0) {
                    for (const schoolMongoId of allSchoolMongoIds) {
                        try {
                            await seedRecommendedPolicies(schoolMongoId);
                        } catch (policyError) {
                            logger.error(`Failed to seed policies for school ${schoolMongoId}`, policyError);
                        }
                    }
                    logger.info(`Seeded recommended policies for ${schoolResults.schoolsCreated} new school(s)`);
                }

                // Link admin to ALL schools on first sync
                if (adminUserId) {
                    await User.findByIdAndUpdate(adminUserId, {
                        school_id: primarySchoolMongoId,
                        primary_school_id: primarySchoolMongoId,
                        school_ids: allSchoolMongoIds
                    });
                    logger.info(`Linked admin to ${allSchoolMongoIds.length} school(s)`);
                }

                // Link integration to schools
                // Use updateOne to avoid triggering pre-save hook which re-encrypts
                // the access_token in memory (breaking subsequent API calls)
                await EdLinkIntegration.updateOne(
                    { _id: integration._id },
                    { $set: { school_id: primarySchoolMongoId, school_ids: allSchoolMongoIds } }
                );
                integration.school_id = primarySchoolMongoId;
                integration.school_ids = allSchoolMongoIds;
            }

            // Step 4: Sync sessions (academic terms)
            const sessionResults = await this.syncSessions(integration, schoolResults.schoolMappings);

            // Step 5: Sync courses (templates)
            const courseResults = await this.syncCourses(integration, schoolResults.schoolMappings);

            // Step 6: Sync people (students, teachers)
            const peopleResults = await this.syncPeople(integration, schoolResults.schoolMappings);

            // Step 7: Sync class instances (actual classes students attend)
            const classResults = await this.syncClassInstances(integration, schoolResults.schoolMappings);

            // Step 8: Sync enrollments per school (memory-efficient for large districts)
            const enrollmentResults = { enrollmentsCreated: 0, enrollmentsUpdated: 0, errors: [] };
            for (const schoolMongoId of allSchoolMongoIds) {
                const schoolEnrollments = await this.syncEnrollments(integration, schoolMongoId);
                enrollmentResults.enrollmentsCreated += schoolEnrollments.enrollmentsCreated;
                enrollmentResults.enrollmentsUpdated += schoolEnrollments.enrollmentsUpdated;
                enrollmentResults.errors.push(...schoolEnrollments.errors);
            }

            // Step 9: Deactivate stale records per school
            let staleResults = {};
            for (const schoolMongoId of allSchoolMongoIds) {
                const schoolStale = await this._deactivateStaleRecords(schoolMongoId);
                for (const [key, count] of Object.entries(schoolStale)) {
                    staleResults[key] = (staleResults[key] || 0) + count;
                }
            }

            const duration = Date.now() - startTime;

            // Update integration stats
            integration.last_sync_at = new Date();
            integration.last_sync_duration_ms = duration;
            integration.sync_stats.total_syncs++;
            integration.sync_stats.successful_syncs++;
            integration.sync_stats.last_sync_result = {
                students_synced: peopleResults.studentsCreated + peopleResults.studentsUpdated,
                teachers_synced: peopleResults.teachersCreated + peopleResults.teachersUpdated,
                classes_synced: classResults.classInstancesCreated + classResults.classInstancesUpdated,
                sessions_synced: sessionResults.sessionsCreated + sessionResults.sessionsUpdated,
                schools_synced: allSchoolMongoIds.length
            };
            integration.sync_status = 'active';
            await integration.save();

            logger.info(`Full sync complete in ${duration}ms — ${allSchoolMongoIds.length} school(s)`);

            return {
                success: true,
                duration_ms: duration,
                district: districtResults,
                schools: { ...schoolResults, allSchoolMongoIds },
                sessions: sessionResults,
                courses: courseResults,
                people: peopleResults,
                classes: classResults,
                enrollments: enrollmentResults,
                staleRecordsDeactivated: staleResults
            };
        } catch (error) {
            logger.error('Full sync failed', error);

            const integration = await EdLinkIntegration.findById(integrationId);
            if (integration) {
                integration.sync_stats.failed_syncs++;
                integration.sync_status = 'error';
                await this._logError(integration, 'full_sync', error.message);
            }

            throw error;
        }
    }

    /**
     * Deactivate EdLink-managed records not seen in the current sync
     *
     * After a full sync, any EdLink-managed record with last_edlink_sync older
     * than syncStartTime was NOT present in the EdLink API response — meaning
     * it was removed from the SIS. Instead of deleting (which would orphan
     * references in DeviceEnrollment, ComplianceLog, TeacherException, etc.),
     * we soft-delete by setting appropriate status fields.
     *
     * Deactivation Rules:
     * - Users: account_status → 'deactivated' (preserves DeviceEnrollment, ComplianceLog refs)
     * - ClassInstances: state → 'inactive'
     * - Enrollments: state → 'inactive'
     * - Sessions: is_active → false
     * - Courses: is_active → false
     *
     * @private
     * @async
     * @param {mongoose.Types.ObjectId} schoolId - School to scope deactivation to
     * @param {Date} syncStartTime - Timestamp captured before sync began
     * @returns {Promise<Object>} Counts of deactivated records per model
     */
    async _deactivateStaleRecords(schoolId) {
        // Only deactivate records not seen in 7+ days of syncs.
        // This prevents a single failed/partial sync from breaking a school's data.
        // Records must be missing from multiple consecutive daily syncs before deactivation.
        const STALE_THRESHOLD_DAYS = 7;
        const staleThreshold = new Date(Date.now() - STALE_THRESHOLD_DAYS * 24 * 60 * 60 * 1000);

        logger.debug(`Checking for records not synced since ${staleThreshold.toISOString()}...`);

        const staleFilter = (extraFilter = {}) => ({
            is_edlink_managed: true,
            last_edlink_sync: { $lt: staleThreshold },
            ...extraFilter
        });

        const [
            usersResult,
            classesResult,
            enrollmentsResult,
            sessionsResult,
            coursesResult
        ] = await Promise.all([
            // Users: deactivate students/teachers not seen in this sync
            User.updateMany(
                staleFilter({ school_ids: schoolId }),
                { $set: { account_status: 'deactivated' } }
            ),
            // ClassInstances: mark inactive
            ClassInstance.updateMany(
                staleFilter({ school_id: schoolId, state: { $ne: 'inactive' } }),
                { $set: { state: 'inactive' } }
            ),
            // Enrollments: mark inactive (scoped via class instances in this school)
            (async () => {
                const schoolClassIds = await ClassInstance.find({ school_id: schoolId }).select('_id').lean();
                return Enrollment.updateMany(
                    staleFilter({ class_instance_id: { $in: schoolClassIds.map(c => c._id) }, state: { $ne: 'inactive' } }),
                    { $set: { state: 'inactive' } }
                );
            })(),
            // Sessions: mark inactive
            Session.updateMany(
                staleFilter({ school_id: schoolId, is_active: { $ne: false } }),
                { $set: { is_active: false } }
            ),
            // Courses: mark inactive
            Course.updateMany(
                staleFilter({ school_id: schoolId, is_active: { $ne: false } }),
                { $set: { is_active: false } }
            )
        ]);

        const results = {
            usersDeactivated: usersResult.modifiedCount,
            classesDeactivated: classesResult.modifiedCount,
            enrollmentsDeactivated: enrollmentsResult.modifiedCount,
            sessionsDeactivated: sessionsResult.modifiedCount,
            coursesDeactivated: coursesResult.modifiedCount
        };

        const totalDeactivated = Object.values(results).reduce((sum, count) => sum + count, 0);

        if (totalDeactivated > 0) {
            logger.info(`Deactivated stale records: ${results.usersDeactivated} users, ${results.classesDeactivated} classes, ${results.enrollmentsDeactivated} enrollments, ${results.sessionsDeactivated} sessions, ${results.coursesDeactivated} courses`);
        } else {
            logger.debug('No stale records found');
        }

        return results;
    }

    /**
     * Log error to integration error log for debugging
     *
     * Appends error to integration.error_log array with timestamp.
     * Errors are marked unresolved by default and can be reviewed by admins.
     *
     * Error Types:
     * - 'full_sync': fullSync() failures
     * - 'oauth': Token exchange failures
     * - 'api_call': EdLink API request failures
     * - 'data_validation': Data mapping/validation errors
     *
     * @private
     * @async
     * @param {Object} integration - EdLinkIntegration Mongoose document (mutated)
     * @param {string} errorType - Category of error
     * @param {string} errorMessage - Error description
     *
     * @example
     * await this._logError(integration, 'full_sync', 'District not found');
     */
    async _logError(integration, errorType, errorMessage) {
        integration.error_log.push({
            timestamp: new Date(),
            error_type: errorType,
            error_message: errorMessage,
            resolved: false
        });
        await integration.save();
    }
}

module.exports = new EdLinkService();
