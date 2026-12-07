/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file ProtectedRoute.jsx
 * @description Route guard for admin portal - requires authentication and redirects by user role
 * @module portal/components/shared/ProtectedRoute
 */

import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';

/**
 * Route guard component for admin portal routes
 * Handles authentication checks and role-based redirects:
 * - Unauthenticated users → /login
 * - Super admins in wrong area → /super-admin/dashboard
 * - Teachers in wrong area → /teacher/dashboard
 *
 * @component
 * @param {Object} props
 * @param {React.ReactNode} props.children - Child components to render if authorized
 * @returns {JSX.Element} Children if authorized, Navigate component if not
 */
const ProtectedRoute = ({ children }) => {
  const { user, isAuthenticated, logout } = useAuthStore();

  // If not authenticated, redirect to login
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // If authenticated but no user (corrupted state), logout and redirect
  if (!user) {
    console.warn('[ProtectedRoute] Authenticated but no user found - logging out');
    logout();
    return <Navigate to="/login" replace />;
  }

  // Redirect super admins to their portal
  if (user.userType === 'super_admin') {
    const isSuperAdminArea = window.location.pathname.startsWith('/super-admin');
    if (!isSuperAdminArea) {
      return <Navigate to="/super-admin/dashboard" replace />;
    }
  }

  // Redirect teachers to their portal
  if (user.userType === 'teacher') {
    const isTeacherArea = window.location.pathname.startsWith('/teacher');
    if (!isTeacherArea) {
      return <Navigate to="/teacher/dashboard" replace />;
    }
  }

  // Redirect to legal acceptance if terms not accepted
  if (!user.termsAccepted && window.location.pathname !== '/accept-terms') {
    return <Navigate to="/accept-terms" replace />;
  }

  return children;
};

export default ProtectedRoute;
