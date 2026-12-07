/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file App.jsx
 * @description Root application component - defines routing structure for all user roles
 * @module portal/App
 */

import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/authStore';
import { message } from 'antd';

// Shared components
import ErrorBoundary from './components/shared/ErrorBoundary';
import ProtectedRoute from './components/shared/ProtectedRoute';
import SuperAdminRoute from './components/shared/SuperAdminRoute';
import TeacherRoute from './components/shared/TeacherRoute';

// Layouts
import SuperAdminLayout from './layouts/SuperAdminLayout';
import TeacherLayout from './layouts/TeacherLayout';
import MainLayout from './layouts/MainLayout';

// Super Admin pages
import SchoolsPage from './pages/super-admin/SchoolsPage';
import AdminsPage from './pages/super-admin/AdminsPage';
import PlatformDashboard from './pages/super-admin/PlatformDashboard';

// Teacher pages
import TeacherDashboardPage from './pages/teacher/TeacherDashboardPage';

import TeacherPoliciesPage from './pages/teacher/TeacherPoliciesPage';

// Admin pages
import DashboardPage from './pages/admin/DashboardPage';
import UsersPage from './pages/admin/UsersPage';
import ClassesByPeriodPage from './pages/admin/ClassesByPeriodPage';
import PeriodsManagementPage from './pages/admin/PeriodsManagementPage';
import SchoolSettingsPage from './pages/admin/SchoolSettingsPage';

import ComplianceDashboardPage from './pages/admin/ComplianceDashboardPage';
import AccommodationsPage from './pages/admin/AccommodationsPage';
import TeacherActivityPage from './pages/admin/TeacherActivityPage';

// Auth pages
import LoginPage from './pages/auth/LoginPage';
import SetPasswordPage from './pages/auth/SetPasswordPage';
import PasswordSetSuccessPage from './pages/auth/PasswordSetSuccessPage';
import LegalAcceptancePage from './pages/auth/LegalAcceptancePage';


// Shared pages
import ProfilePage from './pages/shared/ProfilePage';

// Setup pages
import SetupPage from './pages/setup/SetupPage';

/**
 * Route wrapper for guest-only pages (login, etc.)
 * Redirects authenticated users to their appropriate dashboard based on role
 *
 * @param {Object} props - Component props
 * @param {React.ReactNode} props.children - Child components to render if user is not authenticated
 * @returns {React.ReactNode} Children if guest, Navigate redirect if authenticated
 */
const GuestRoute = ({ children }) => {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  if (isAuthenticated) {
    const user = useAuthStore.getState().user;

    if (user?.userType === 'super_admin') {
      return <Navigate to="/super-admin" replace />;
    }
    if (user?.userType === 'teacher') {
      return <Navigate to="/teacher/dashboard" replace />;
    }
    return <Navigate to="/dashboard" replace />;
  }

  return children;
};

/**
 * Root application component
 * Configures React Router with role-based route protection:
 * - Public routes: login, password setup
 * - Protected routes: admin dashboard (default), teacher portal, super admin portal
 * - Setup route: schedule configuration wizard
 *
 * @returns {JSX.Element} The complete application with routing
 */
function App() {
  const [messageApi, contextHolder] = message.useMessage();

  return (
    <ErrorBoundary>
      <BrowserRouter>
        {contextHolder}
        <Routes>
        {/* Public/Auth Routes */}
        <Route path="/login" element={<GuestRoute><LoginPage messageApi={messageApi} /></GuestRoute>} />
        <Route path="/set-password" element={<SetPasswordPage />} />
        <Route path="/password-set-success" element={<PasswordSetSuccessPage />} />


        {/* Legal Acceptance (must be authenticated but not yet accepted) */}
        <Route path="/accept-terms" element={<LegalAcceptancePage />} />

        {/* Setup Wizard (Protected) */}
        <Route path="/setup" element={<ProtectedRoute><SetupPage /></ProtectedRoute>} />

        {/* Super Admin Portal */}
        <Route path="/super-admin" element={<SuperAdminRoute><SuperAdminLayout messageApi={messageApi} /></SuperAdminRoute>}>
          <Route index element={<Navigate to="/super-admin/dashboard" replace />} />
          <Route path="dashboard" element={<PlatformDashboard />} />
          <Route path="schools" element={<SchoolsPage />} />
          <Route path="admins" element={<AdminsPage />} />
        </Route>

        {/* Teacher Portal */}
        <Route path="/teacher" element={<TeacherRoute><TeacherLayout messageApi={messageApi} /></TeacherRoute>}>
          <Route index element={<Navigate to="/teacher/dashboard" replace />} />
          <Route path="dashboard" element={<TeacherDashboardPage />} />
          <Route path="policies" element={<TeacherPoliciesPage />} />
          <Route path="profile" element={<ProfilePage />} />
        </Route>

        {/* Admin Portal (Default) */}
        <Route path="/*" element={<ProtectedRoute><MainLayout messageApi={messageApi} /></ProtectedRoute>}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="compliance" element={<ComplianceDashboardPage />} />
          <Route path="teacher-activity" element={<TeacherActivityPage />} />
          <Route path="accommodations" element={<AccommodationsPage />} />
          <Route path="users" element={<UsersPage />} />
          <Route path="schedule" element={<PeriodsManagementPage />} />
          <Route path="schedule/:periodId/classes" element={<ClassesByPeriodPage />} />
          <Route path="school-settings" element={<SchoolSettingsPage />} />

          <Route path="profile" element={<ProfilePage />} />
        </Route>
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

export default App;
