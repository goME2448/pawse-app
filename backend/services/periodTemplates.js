/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file periodTemplates.js
 * @description Pre-configured bell schedule templates for common school schedule types
 * @module services/periodTemplates
 */

/**
 * Period Template Configurations
 *
 * Pre-built bell schedule templates used during school setup wizard.
 * Allows administrators to quickly create a standard period schedule instead
 * of manually entering each period's start/end times.
 *
 * Supports 5 common schedule types:
 * - 8-period traditional day
 * - 7-period traditional day
 * - 6-period traditional day
 * - 4x4 block schedule (semester system)
 * - A/B alternating block schedule
 *
 * Templates can be customized after import via admin period management UI.
 */

const PERIOD_TEMPLATES = {
    /**
     * Traditional 8-Period Day
     * Standard middle/high school schedule
     */
    '8-period': {
        name: '8-Period Day',
        description: 'Traditional 8-period schedule with lunch after 4th period',
        periods: [
            {
                name: 'Period 1',
                start_time: '08:00',
                end_time: '08:50',
                sort_order: 1,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 2',
                start_time: '08:55',
                end_time: '09:45',
                sort_order: 2,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 3',
                start_time: '09:50',
                end_time: '10:40',
                sort_order: 3,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 4',
                start_time: '10:45',
                end_time: '11:35',
                sort_order: 4,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Lunch',
                start_time: '11:40',
                end_time: '12:10',
                sort_order: 5,
                type: 'lunch',
                day_type: 'all'
            },
            {
                name: 'Period 5',
                start_time: '12:15',
                end_time: '13:05',
                sort_order: 6,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 6',
                start_time: '13:10',
                end_time: '14:00',
                sort_order: 7,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 7',
                start_time: '14:05',
                end_time: '14:55',
                sort_order: 8,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 8',
                start_time: '15:00',
                end_time: '15:50',
                sort_order: 9,
                type: 'class',
                day_type: 'all'
            }
        ]
    },

    /**
     * Traditional 7-Period Day
     * Common middle school schedule
     */
    '7-period': {
        name: '7-Period Day',
        description: 'Traditional 7-period schedule with lunch after 4th period',
        periods: [
            {
                name: 'Period 1',
                start_time: '08:00',
                end_time: '09:00',
                sort_order: 1,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 2',
                start_time: '09:05',
                end_time: '10:05',
                sort_order: 2,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 3',
                start_time: '10:10',
                end_time: '11:10',
                sort_order: 3,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 4',
                start_time: '11:15',
                end_time: '12:15',
                sort_order: 4,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Lunch',
                start_time: '12:15',
                end_time: '12:50',
                sort_order: 5,
                type: 'lunch',
                day_type: 'all'
            },
            {
                name: 'Period 5',
                start_time: '12:55',
                end_time: '13:55',
                sort_order: 6,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 6',
                start_time: '14:00',
                end_time: '15:00',
                sort_order: 7,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 7',
                start_time: '15:05',
                end_time: '16:05',
                sort_order: 8,
                type: 'class',
                day_type: 'all'
            }
        ]
    },

    /**
     * Traditional 6-Period Day
     * Common high school schedule
     */
    '6-period': {
        name: '6-Period Day',
        description: 'Traditional 6-period schedule with lunch after 3rd period',
        periods: [
            {
                name: 'Period 1',
                start_time: '08:00',
                end_time: '09:10',
                sort_order: 1,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 2',
                start_time: '09:15',
                end_time: '10:25',
                sort_order: 2,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 3',
                start_time: '10:30',
                end_time: '11:40',
                sort_order: 3,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Lunch',
                start_time: '11:40',
                end_time: '12:20',
                sort_order: 4,
                type: 'lunch',
                day_type: 'all'
            },
            {
                name: 'Period 4',
                start_time: '12:25',
                end_time: '13:35',
                sort_order: 5,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 5',
                start_time: '13:40',
                end_time: '14:50',
                sort_order: 6,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Period 6',
                start_time: '14:55',
                end_time: '16:05',
                sort_order: 7,
                type: 'class',
                day_type: 'all'
            }
        ]
    },

    /**
     * 4x4 Block Schedule (Semester System)
     * Students take 4 classes per semester, 8 total per year
     */
    '4x4-block': {
        name: '4x4 Block Schedule',
        description: '4 longer class periods per day (semester system)',
        periods: [
            {
                name: 'Block 1',
                start_time: '08:00',
                end_time: '09:30',
                sort_order: 1,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Block 2',
                start_time: '09:35',
                end_time: '11:05',
                sort_order: 2,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Lunch',
                start_time: '11:05',
                end_time: '11:45',
                sort_order: 3,
                type: 'lunch',
                day_type: 'all'
            },
            {
                name: 'Block 3',
                start_time: '11:50',
                end_time: '13:20',
                sort_order: 4,
                type: 'class',
                day_type: 'all'
            },
            {
                name: 'Block 4',
                start_time: '13:25',
                end_time: '14:55',
                sort_order: 5,
                type: 'class',
                day_type: 'all'
            }
        ]
    },

    /**
     * A/B Block Schedule (Alternating Days)
     * Different periods on A days vs B days
     * This creates 8 periods total, split across 2 day types
     */
    'ab-block': {
        name: 'A/B Block Schedule',
        description: 'Alternating 4-period days (A days have periods 1-4, B days have periods 5-8)',
        periods: [
            // A Day periods
            {
                name: 'Period 1 (A Day)',
                start_time: '08:00',
                end_time: '09:30',
                sort_order: 1,
                type: 'class',
                day_type: 'a'
            },
            {
                name: 'Period 2 (A Day)',
                start_time: '09:35',
                end_time: '11:05',
                sort_order: 2,
                type: 'class',
                day_type: 'a'
            },
            {
                name: 'Lunch (A Day)',
                start_time: '11:05',
                end_time: '11:45',
                sort_order: 3,
                type: 'lunch',
                day_type: 'a'
            },
            {
                name: 'Period 3 (A Day)',
                start_time: '11:50',
                end_time: '13:20',
                sort_order: 4,
                type: 'class',
                day_type: 'a'
            },
            {
                name: 'Period 4 (A Day)',
                start_time: '13:25',
                end_time: '14:55',
                sort_order: 5,
                type: 'class',
                day_type: 'a'
            },
            // B Day periods
            {
                name: 'Period 5 (B Day)',
                start_time: '08:00',
                end_time: '09:30',
                sort_order: 6,
                type: 'class',
                day_type: 'b'
            },
            {
                name: 'Period 6 (B Day)',
                start_time: '09:35',
                end_time: '11:05',
                sort_order: 7,
                type: 'class',
                day_type: 'b'
            },
            {
                name: 'Lunch (B Day)',
                start_time: '11:05',
                end_time: '11:45',
                sort_order: 8,
                type: 'lunch',
                day_type: 'b'
            },
            {
                name: 'Period 7 (B Day)',
                start_time: '11:50',
                end_time: '13:20',
                sort_order: 9,
                type: 'class',
                day_type: 'b'
            },
            {
                name: 'Period 8 (B Day)',
                start_time: '13:25',
                end_time: '14:55',
                sort_order: 10,
                type: 'class',
                day_type: 'b'
            }
        ]
    }
};

/**
 * Get all available bell schedule templates
 *
 * Returns the complete map of template IDs to template configurations.
 * Use this when you need access to all templates for iteration or bulk operations.
 *
 * @function getAllTemplates
 * @returns {Object} Map of template IDs to template data
 * @returns {Object.<string, Object>} Key is template ID (e.g., '8-period'), value is template config
 *
 * @example
 * const templates = getAllTemplates();
 * console.log(Object.keys(templates)); // ['8-period', '7-period', '6-period', '4x4-block', 'ab-block']
 */
function getAllTemplates() {
    return PERIOD_TEMPLATES;
}

/**
 * Get a specific bell schedule template by ID
 *
 * Returns the period configuration for a specific schedule type.
 * Returns null if the template ID doesn't exist.
 *
 * @function getTemplate
 * @param {string} templateId - Template ID (e.g., '8-period', 'ab-block')
 * @returns {Object|null} Template configuration object or null if not found
 * @returns {string} return.name - Template display name
 * @returns {string} return.description - Template description
 * @returns {Array<Object>} return.periods - Array of period configurations with times and types
 *
 * @example
 * const template = getTemplate('8-period');
 * if (template) {
 *   console.log(template.periods.length); // 9 (8 class periods + 1 lunch)
 * }
 */
function getTemplate(templateId) {
    return PERIOD_TEMPLATES[templateId] || null;
}

/**
 * Get list of template metadata for UI selection dropdowns
 *
 * Returns a simplified array of template information suitable for
 * display in admin UI dropdowns and selection interfaces.
 *
 * Each template summary includes:
 * - id: Template identifier for getTemplate() calls
 * - name: Human-readable template name
 * - description: Brief description of schedule type
 * - period_count: Total number of periods (including lunch/breaks)
 *
 * @function getTemplateList
 * @returns {Array<Object>} Array of template summary objects
 * @returns {string} return[].id - Template ID
 * @returns {string} return[].name - Template display name
 * @returns {string} return[].description - Template description
 * @returns {number} return[].period_count - Total periods in template
 *
 * @example
 * const templates = getTemplateList();
 * templates.forEach(t => {
 *   console.log(`${t.name}: ${t.period_count} periods`);
 * });
 * // Output:
 * // 8-Period Day: 9 periods
 * // 7-Period Day: 8 periods
 * // 6-Period Day: 7 periods
 * // 4x4 Block Schedule: 5 periods
 * // A/B Block Schedule: 10 periods
 */
function getTemplateList() {
    return Object.keys(PERIOD_TEMPLATES).map(id => ({
        id,
        name: PERIOD_TEMPLATES[id].name,
        description: PERIOD_TEMPLATES[id].description,
        period_count: PERIOD_TEMPLATES[id].periods.length
    }));
}

module.exports = {
    PERIOD_TEMPLATES,
    getAllTemplates,
    getTemplate,
    getTemplateList
};
