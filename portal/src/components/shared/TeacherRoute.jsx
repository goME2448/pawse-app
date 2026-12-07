/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file TeacherRoute.jsx
 * @description Route guard for teacher portal - requires teacher role authentication
 * @module portal/components/shared/TeacherRoute
 */

import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';

/**
 * Route guard component for teacher-only routes
 * Restricts access to users with userType === 'teacher':
 * - Unauthenticated users → /login
 * - Non-teachers → appropriate dashboard by role
 *
 * @component
 * @param {Object} props
 * @param {React.ReactNode} props.children - Child components to render if authorized
 * @returns {JSX.Element} Children if authorized, Navigate component if not
 */
const TeacherRoute = ({ children }) => {
  const { user, isAuthenticated, logout } = useAuthStore();

  // If not authenticated, redirect to login
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  // If authenticated but no user (corrupted state), logout and redirect
  if (!user) {
    console.warn('[TeacherRoute] Authenticated but no user found - logging out');
    logout();
    return <Navigate to="/login" replace />;
  }

  // Only teachers can access teacher routes
  if (user.userType !== 'teacher') {
    if (user.userType === 'super_admin') {
      return <Navigate to="/super-admin/dashboard" replace />;
    }
    return <Navigate to="/dashboard" replace />;
  }

  // Redirect to legal acceptance if terms not accepted
  if (!user.termsAccepted && window.location.pathname !== '/accept-terms') {
    return <Navigate to="/accept-terms" replace />;
  }

  return children;
};

export default TeacherRoute;
