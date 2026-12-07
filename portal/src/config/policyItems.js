/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file policyItems.js
 * @description Policy configuration - app categories and individual apps for Screen Time restrictions
 * @module portal/config/policyItems
 *
 * @important These keys MUST match the `key` property in the iOS student app's MappableItem list.
 *            Any changes here require corresponding updates in the iOS app.
 */

/**
 * Policy categories with user-friendly labels and examples
 * Used in policy editor UI for category-based restrictions
 *
 * @type {Array<{key: string, label: string}>}
 */
export const POLICY_CATEGORIES_WITH_EXAMPLES = [
  { key: 'Utilities', label: 'Utilities (App Store, Web Browsers, Calculator)' },
  { key: 'Entertainment', label: 'Entertainment (Netflix, YouTube, Streaming apps)' },
  { key: 'Social', label: 'Social (Instagram, TikTok, Snapchat, Third party messaging apps)' },
  { key: 'Games', label: 'Games (Roblox, Fortnite, Candy Crush, Mobile games)' },
  { key: 'Shopping & Food', label: 'Shopping & Food (Amazon, eBay, Walmart, DoorDash)' },
  { key: 'Creativity', label: 'Creativity (Procreate, Adobe apps, Twitch, GarageBand)' },
  { key: 'Productivity & Finance', label: 'Productivity & Finance (ChatGPT, Claude, Banking, Notes)' },
  { key: 'Information & Reading', label: 'Information & Reading (News apps, E-readers, Podcasts)' },
  { key: 'Education', label: 'Education (Photomath, Quizlet, Chegg, Canvas, Google Classroom)' },
].sort((a, b) => a.label.localeCompare(b.label));

/**
 * Checks if all music apps are present in the given app keys array
 * @param {string[]} appKeys - Array of app keys to check
 * @returns {boolean} True if all music apps are included
 */
export const hasAllMusicApps = (appKeys) => {
  return POLICY_APP_KEYS_MUSIC.every(app => appKeys.includes(app));
};

/**
 * Adds all music app keys to an array (deduped)
 * @param {string[]} appKeys - Existing app keys
 * @returns {string[]} App keys with all music apps added
 */
export const addMusicApps = (appKeys) => {
  const result = [...appKeys];
  POLICY_APP_KEYS_MUSIC.forEach(app => {
    if (!result.includes(app)) {
      result.push(app);
    }
  });
  return result;
};

/**
 * Removes all music app keys from an array
 * @param {string[]} appKeys - Existing app keys
 * @returns {string[]} App keys with music apps removed
 */
export const removeMusicApps = (appKeys) => {
  return appKeys.filter(app => !POLICY_APP_KEYS_MUSIC.includes(app));
};

/**
 * Simple array of category keys (legacy format for backwards compatibility)
 * @type {string[]}
 */
export const POLICY_CATEGORIES = POLICY_CATEGORIES_WITH_EXAMPLES.map((cat) => cat.key).sort();

/**
 * Music streaming apps that can be individually allowed/blocked
 * Separated from other apps for special handling in exception flows
 *
 * @type {string[]}
 */
export const POLICY_APP_KEYS_MUSIC = [
  'Spotify',
  'Apple Music',
  'SoundCloud',
  'Tidal',
  'Youtube Music',
  'Amazon Music',
  'Pandora',
  'iHeartRadio',
  'SiriusXM',
];

/**
 * Core system apps that can be individually allowed/blocked
 * @type {string[]}
 */
export const POLICY_APP_KEYS_OTHER = [
  'Safari',
  'Messages',
  'Calculator',
  'Camera',
];

/**
 * Combined list of all individually controllable apps (excluding music)
 * Used in policy editor for app-level restrictions
 *
 * @type {string[]}
 */
export const POLICY_APP_KEYS = [...POLICY_APP_KEYS_OTHER].sort();
