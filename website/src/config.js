/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file config.js
 * @description Website configuration for URLs and contact info
 * @module website/config
 */

// Website configuration
export const config = {
  // Portal URL - update this when you deploy the admin portal
  portalUrl: import.meta.env.VITE_PORTAL_URL || 'https://portal.pawseapp.com',

  // API endpoint for form submissions
  apiUrl: import.meta.env.VITE_API_URL || 'https://api.pawseapp.com',

  // Contact email
  contactEmail: 'support@pawseapp.com',
};
