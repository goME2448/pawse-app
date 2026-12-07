/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file policyTemplates.js
 * @description Recommended policy templates that are seeded for new schools.
 *              Provides sensible defaults that admins can customize.
 * @module services/policyTemplates
 */

const Policy = require('../models/Policy');
const logger = require('../utils/logger')('PolicyTemplates');

/**
 * Standard Classroom policy template.
 *
 * This is Pawse's recommended policy for standard class periods.
 * Intentionally restrictive - blocks common distractions while preserving
 * essential tools. Teachers can grant exceptions as needed.
 *
 * Philosophy:
 * - Default to blocking distractions
 * - Teachers can easily grant exceptions for legitimate needs
 * - Students can always access educational apps
 * - Emergency communication available via teacher exception
 */
const STANDARD_CLASSROOM_TEMPLATE = {
    name: 'Standard Classroom',
    description: "Pawse's recommended policy for standard class periods. Blocks common distractions while allowing educational tools. Teachers can grant exceptions for Safari (research), Messages (emergencies), or Music as needed.",
    is_recommended: true,
    theme_color: '#1890ff', // Blue - standard, trustworthy
    sort_order: 1, // Primary recommendation - appears first
    mode: 'block_specific',
    active: true,
    rules: {
        block: {
            categoryKeys: [
                'Social',
                'Games',
                'Entertainment',
                'Shopping & Food',
                'Creativity',
                'Productivity & Finance',
                'Information & Reading',
                'Utilities'
            ],
            appKeys: [
                'Safari',
                'Messages'
            ]
        },
        allow: {
            categoryKeys: [],
            appKeys: [
                'Calculator',
                'Camera'
            ]
        }
    },
    recommendation_notes: new Map([
        // Blocked categories
        ['Social', 'Blocks Instagram, Snapchat, TikTok, FaceTime - major classroom distractions'],
        ['Games', 'All games blocked during class time'],
        ['Entertainment', 'Netflix, YouTube, streaming apps, and music apps - teachers can grant music exceptions'],
        ['Shopping & Food', 'Amazon, DoorDash, shopping apps - not needed during class'],
        ['Creativity', 'Video editors, drawing apps - Camera explicitly allowed as exception for note-taking'],
        ['Productivity & Finance', 'Includes AI apps (ChatGPT, etc.) which raise academic integrity concerns'],
        ['Information & Reading', 'News apps, Reddit - distracting during class'],
        ['Utilities', 'Miscellaneous utility apps - Calculator explicitly allowed as exception'],

        // Blocked apps
        ['Safari', 'Web browsing blocked by default - teachers can grant exceptions for research projects'],
        ['Messages', 'Texting blocked by default - teachers can grant exceptions for emergencies'],

        // Allowed apps
        ['Calculator', 'Essential for math classes'],
        ['Camera', 'Students frequently photograph notes, assignments, and the board']
    ])
};

/**
 * Exam Mode policy template.
 *
 * Maximum restriction policy for tests, quizzes, and exams.
 * Blocks everything to ensure academic integrity - no exceptions
 * should be granted during exams.
 *
 * Philosophy:
 * - Academic integrity is paramount during testing
 * - Physical calculators should be used for exams
 * - No camera to prevent photographing test questions
 * - No educational apps (Photomath, Quizlet, Chegg can be used to cheat)
 * - No exceptions expected during exams
 */
const EXAM_MODE_TEMPLATE = {
    name: 'Exam Mode',
    description: "Maximum restriction policy for tests, quizzes, and exams. Blocks everything including educational apps, calculator, and camera to ensure academic integrity. Physical calculators should be provided if needed.",
    is_recommended: true,
    theme_color: '#fa541c', // Orange-red - alert, maximum restriction
    sort_order: 2, // Secondary recommendation - appears after Standard Classroom
    mode: 'block_specific',
    active: true,
    rules: {
        block: {
            categoryKeys: [
                'Social',
                'Games',
                'Entertainment',
                'Shopping & Food',
                'Creativity',
                'Productivity & Finance',
                'Information & Reading',
                'Utilities',
                'Education'
            ],
            appKeys: [
                'Safari',
                'Messages',
                'Calculator',
                'Camera'
            ]
        },
        allow: {
            categoryKeys: [],
            appKeys: []
        }
    },
    recommendation_notes: new Map([
        // Blocked categories
        ['Social', 'All social media blocked - no communication during exams'],
        ['Games', 'All games blocked during testing'],
        ['Entertainment', 'All entertainment and streaming apps blocked'],
        ['Shopping & Food', 'Shopping apps blocked - not needed during exams'],
        ['Creativity', 'Creative apps blocked - no tools that could aid cheating'],
        ['Productivity & Finance', 'AI apps (ChatGPT, Claude, etc.) blocked - major cheating risk'],
        ['Information & Reading', 'News, Reddit, podcasts blocked - no outside information'],
        ['Utilities', 'Utility apps blocked - no potential loopholes'],
        ['Education', 'Educational apps blocked - Photomath, Quizlet, Chegg can be used to cheat on exams'],

        // Blocked apps
        ['Safari', 'Web browsing blocked - no looking up answers'],
        ['Messages', 'Texting blocked - no communicating with others'],
        ['Calculator', 'Phone calculator blocked - physical calculators should be provided if needed'],
        ['Camera', 'Camera blocked - prevents photographing test questions']
    ])
};

/**
 * Study Hall policy template.
 *
 * For independent work periods, study halls, and library time.
 * More permissive than Standard Classroom - allows music for focus
 * and Safari for research, while still blocking major distractions.
 *
 * Philosophy:
 * - Students doing independent work benefit from music
 * - Research access is often needed
 * - Still block social media and games
 * - Trust students with more freedom during unstructured time
 */
const STUDY_HALL_TEMPLATE = {
    name: 'Study Hall',
    description: "For independent work, study halls, and library time. Blocks social media, games, and streaming video. Allows music apps for focus.",
    is_recommended: true,
    theme_color: '#52c41a', // Green - relaxed, productive
    sort_order: 3,
    mode: 'block_specific',
    active: true,
    rules: {
        block: {
            categoryKeys: [
                'Social',
                'Games',
                'Entertainment'
            ],
            appKeys: []
        },
        allow: {
            categoryKeys: [],
            appKeys: [
                'Spotify',
                'Apple Music',
                'SoundCloud',
                'Tidal',
                'Youtube Music',
                'Amazon Music',
                'Pandora',
                'iHeartRadio',
                'SiriusXM'
            ]
        }
    },
    recommendation_notes: new Map([
        // Blocked categories
        ['Social', 'Social media blocked - Instagram, TikTok, Snapchat are attention black holes even during study time'],
        ['Games', 'Games blocked - study hall is for work, not play'],
        ['Entertainment', 'Streaming video blocked - no Netflix or YouTube rabbit holes. Music apps allowed as exception.'],

        // Allowed apps
        ['Music Apps', 'Music helps many students focus during independent work']
    ])
};

/**
 * Free Period policy template.
 *
 * No restrictions - for lunch, passing periods, or designated free time.
 * Gives students full access to their devices.
 *
 * Philosophy:
 * - Students deserve breaks
 * - Lunch and passing time are personal time
 * - Teachers can assign for "phone breaks" as rewards
 * - Builds trust with responsible device use
 */
const FREE_PERIOD_TEMPLATE = {
    name: 'Free Period',
    description: "No restrictions. For lunch, passing periods, or designated free time. Students have full access to all apps.",
    is_recommended: true,
    theme_color: '#8c8c8c', // Gray - neutral, unrestricted
    sort_order: 4,
    mode: 'block_specific',
    active: true,
    rules: {
        block: {
            categoryKeys: [],
            appKeys: []
        },
        allow: {
            categoryKeys: [],
            appKeys: []
        }
    },
    recommendation_notes: new Map([
        ['No Restrictions', 'Students have full access to all apps during free periods'],
        ['Lunch', 'Students should be able to use their phones freely during lunch'],
        ['Passing Periods', 'Brief breaks between classes - no restrictions needed'],
        ['Phone Breaks', 'Teachers can assign this policy as a reward or mental break']
    ])
};

/**
 * Seeds the recommended policy templates for a school.
 *
 * Called automatically when a new school is created via EdLink sync
 * or manual creation. Idempotent - won't create duplicates if called
 * multiple times for the same school.
 *
 * @async
 * @function seedRecommendedPolicies
 * @param {mongoose.Types.ObjectId} schoolId - The school's MongoDB _id
 * @returns {Promise<{created: number, skipped: number}>} Count of policies created/skipped
 *
 * @example
 * // In school creation flow:
 * const newSchool = await School.create(schoolData);
 * await seedRecommendedPolicies(newSchool._id);
 */
async function seedRecommendedPolicies(schoolId, options = {}) {
    const { updateExisting = false } = options;
    const results = { created: 0, skipped: 0, updated: 0 };

    // Helper to seed/update a template
    const seedTemplate = async (template) => {
        const existing = await Policy.findOne({
            school_id: schoolId,
            name: template.name,
            is_recommended: true
        });

        if (existing) {
            if (updateExisting) {
                // Update existing policy with latest template data (except school_id and _id)
                existing.description = template.description;
                existing.theme_color = template.theme_color;
                existing.sort_order = template.sort_order;
                existing.mode = template.mode;
                existing.rules = template.rules;
                existing.recommendation_notes = template.recommendation_notes;
                await existing.save();
                logger.info(`Updated ${template.name} policy for school ${schoolId}`);
                results.updated++;
            } else {
                logger.info(`${template.name} policy already exists for school ${schoolId}`);
                results.skipped++;
            }
        } else {
            const policy = new Policy({
                ...template,
                school_id: schoolId
            });
            await policy.save();
            logger.info(`Created ${template.name} policy for school ${schoolId}`);
            results.created++;
        }
    };

    // Seed all templates
    await seedTemplate(STANDARD_CLASSROOM_TEMPLATE);
    await seedTemplate(EXAM_MODE_TEMPLATE);
    await seedTemplate(STUDY_HALL_TEMPLATE);
    await seedTemplate(FREE_PERIOD_TEMPLATE);

    return results;
}

/**
 * Gets all available policy templates (for documentation/admin reference).
 *
 * @function getAvailableTemplates
 * @returns {Object[]} Array of template objects with name and description
 */
function getAvailableTemplates() {
    const templates = [
        STANDARD_CLASSROOM_TEMPLATE,
        EXAM_MODE_TEMPLATE,
        STUDY_HALL_TEMPLATE,
        FREE_PERIOD_TEMPLATE
    ];

    return templates.map(t => ({
        name: t.name,
        description: t.description,
        blockedCategories: t.rules.block.categoryKeys,
        blockedApps: t.rules.block.appKeys,
        allowedApps: t.rules.allow.appKeys
    }));
}

module.exports = {
    seedRecommendedPolicies,
    getAvailableTemplates,
    STANDARD_CLASSROOM_TEMPLATE,
    EXAM_MODE_TEMPLATE,
    STUDY_HALL_TEMPLATE,
    FREE_PERIOD_TEMPLATE
};
