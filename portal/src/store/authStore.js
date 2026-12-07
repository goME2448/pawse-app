/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file authStore.js
 * @description Zustand store for authentication state management with localStorage persistence
 * @module portal/store/authStore
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import queryClient from '../services/queryClient';
import api from '../services/api';

/**
 * Authentication store using Zustand
 * Manages user authentication state with automatic localStorage persistence
 *
 * @typedef {Object} AuthState
 * @property {string|null} token - JWT access token
 * @property {string|null} refreshToken - JWT refresh token
 * @property {Object|null} user - Authenticated user object
 * @property {string} user.userId - User's unique ID
 * @property {string} user.userType - Role: 'admin', 'teacher', 'super_admin', 'student'
 * @property {string} user.firstName - User's first name
 * @property {string} user.lastName - User's last name
 * @property {string} user.schoolMongoId - Associated school's MongoDB ID
 * @property {boolean} isAuthenticated - Whether user is currently authenticated
 *
 * @typedef {Object} AuthActions
 * @property {Function} login - Set authentication state after successful login
 * @property {Function} setToken - Update access token (e.g., after refresh)
 * @property {Function} updateUser - Update user object (e.g., after profile changes)
 * @property {Function} logout - Clear all authentication state
 */
export const useAuthStore = create(
  persist(
    (set) => ({
      // State
      token: null,
      refreshToken: null,
      user: null,
      isAuthenticated: false,

      // Actions
      /**
       * Set authentication state after successful login
       * @param {string} token - JWT access token
       * @param {string} refreshToken - JWT refresh token
       * @param {Object} user - User object from API
       */
      login: (token, refreshToken, user) =>
        set({ token, refreshToken, user, isAuthenticated: true }),

      /**
       * Update access token (used after token refresh)
       * @param {string} token - New JWT access token
       */
      setToken: (token) => set({ token }),

      /**
       * Update user object (used after profile updates)
       * @param {Object} user - Updated user object
       */
      updateUser: (user) => set({ user }),

      /**
       * Clear all authentication state, query cache, and log out user.
       * Calls server-side logout to revoke refresh tokens before clearing local state.
       */
      logout: () => {
        // Fire-and-forget server-side logout (don't block on failure)
        api.post('/auth/logout').catch(() => {});
        queryClient.clear();
        // Clear setup wizard data from localStorage (persists across sessions on shared machines)
        localStorage.removeItem('setupWizardData');
        localStorage.removeItem('setupWizardStep');
        set({ token: null, refreshToken: null, user: null, isAuthenticated: false });
      },
    }),
    {
      name: 'pawse-auth-storage',
      storage: {
        getItem: (name) => {
          const value = sessionStorage.getItem(name);
          return value ? JSON.parse(value) : null;
        },
        setItem: (name, value) => sessionStorage.setItem(name, JSON.stringify(value)),
        removeItem: (name) => sessionStorage.removeItem(name),
      },
    }
  )
);
