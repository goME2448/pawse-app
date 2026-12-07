/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file SuperAdminRoute.jsx
 * @description Route guard for super admin portal - requires super_admin role
 * @module portal/components/shared/SuperAdminRoute
 */

import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';

/**
 * Route guard component for super admin-only routes
 * Restricts access to users with userType === 'super_admin':
 * - Unauthenticated users → /login
 * - Non-super-admins → /dashboard
 *
 * @component
 * @param {Object} props
 * @param {React.ReactNode} props.children - Child components to render if authorized
 * @returns {JSX.Element} Children if authorized, Navigate component if not
 */
const SuperAdminRoute = ({ children }) => {
  const { user, isAuthenticated, logout } = useAuthStore();

  // If not authenticated, redirect to login
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // If authenticated but no user (corrupted state), logout and redirect
  if (!user) {
    console.warn('[SuperAdminRoute] Authenticated but no user found - logging out');
    logout();
    return <Navigate to="/login" replace />;
  }

  // Only super admins can access these routes
  if (user.userType !== 'super_admin') {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

export default SuperAdminRoute;
