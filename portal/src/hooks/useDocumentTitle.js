/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file useDocumentTitle.js
 * @description Custom hook for setting the document title dynamically.
 *              Auto-detects Teacher Portal vs Admin Portal based on URL path.
 * @module portal/hooks/useDocumentTitle
 */

import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/**
 * Determines the portal suffix based on current URL path.
 *
 * @param {string} pathname - Current URL pathname
 * @returns {string} Portal suffix ("Teacher Portal", "Admin Portal", or "Pawse")
 */
const getPortalSuffix = (pathname) => {
  if (pathname.startsWith('/teacher')) {
    return 'Teacher Portal';
  }
  // Auth routes (login, set-password, etc.) - just use Pawse
  if (pathname.startsWith('/login') ||
      pathname.startsWith('/set-password') ||
      pathname.startsWith('/password-set')) {
    return 'Pawse';
  }
  // Admin, super-admin, and all other routes
  return 'Admin Portal';
};

/**
 * Sets the document title with a portal-specific suffix.
 * Auto-detects Teacher Portal vs Admin Portal based on current route.
 *
 * @param {string} title - The page-specific title
 * @param {boolean} [withSuffix=true] - Whether to append portal suffix
 *
 * @example
 * // On /teacher/dashboard: "Dashboard | Teacher Portal"
 * useDocumentTitle('Dashboard');
 *
 * @example
 * // On /dashboard: "Dashboard | Admin Portal"
 * useDocumentTitle('Dashboard');
 *
 * @example
 * // On /login: "Login | Pawse"
 * useDocumentTitle('Login');
 */
const useDocumentTitle = (title, withSuffix = true) => {
  const location = useLocation();

  useEffect(() => {
    const previousTitle = document.title;

    if (withSuffix) {
      const suffix = getPortalSuffix(location.pathname);
      document.title = `${title} | ${suffix}`;
    } else {
      document.title = title;
    }

    return () => {
      document.title = previousTitle;
    };
  }, [title, withSuffix, location.pathname]);
};

export default useDocumentTitle;
