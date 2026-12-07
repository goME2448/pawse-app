/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file api.js
 * @description Axios HTTP client with automatic JWT token management and refresh logic
 * @module portal/services/api
 */

import axios from 'axios';
import { useAuthStore } from '../store/authStore';

/**
 * Configured Axios instance for API communication
 * - Automatically attaches JWT token to requests
 * - Handles 401 responses with automatic token refresh
 * - Queues requests during token refresh to prevent race conditions
 */
const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || 'http://localhost:10533/api',
  withCredentials: true,
});

/**
 * Request interceptor - attaches JWT token to all outgoing requests
 */
api.interceptors.request.use(
  (config) => {
    const token = useAuthStore.getState().token;
    if (token) {
      config.headers['Authorization'] = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

/** Flag to prevent multiple simultaneous token refresh attempts */
let isRefreshing = false;

/** Queue of requests waiting for token refresh to complete */
let failedQueue = [];

/**
 * Process queued requests after token refresh completes
 * @param {Error|null} error - Error if refresh failed, null if successful
 * @param {string|null} token - New access token if refresh succeeded
 */
const processQueue = (error, token = null) => {
  failedQueue.forEach((prom) => {
    if (error) {
      prom.reject(error);
    } else {
      prom.resolve(token);
    }
  });
  failedQueue = [];
};

/**
 * Response interceptor - handles 401 errors with automatic token refresh
 *
 * Flow:
 * 1. On 401, check if it's a login/password endpoint (pass through)
 * 2. If refresh already in progress, queue the request
 * 3. Otherwise, attempt token refresh using refresh token
 * 4. On success, retry original request and process queue
 * 5. On failure, logout user and reject all queued requests
 */
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;

    if (error.response?.status === 401 && !originalRequest._retry) {
      // Skip token refresh for auth endpoints - these are credential errors, not token expiry
      if (
        originalRequest.url.includes('/auth/login') ||
        originalRequest.url.includes('/auth/passkey/') ||
        originalRequest.url.includes('/users/verify-password')
      ) {
        return Promise.reject(error);
      }

      // If refresh already in progress, queue this request
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          failedQueue.push({ resolve, reject });
        }).then((token) => {
          originalRequest.headers['Authorization'] = 'Bearer ' + token;
          return api(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      const { refreshToken, setToken, logout } = useAuthStore.getState();

      // No refresh token available - force logout
      if (!refreshToken) {
        logout();
        return Promise.reject(error);
      }

      try {
        // Attempt to get new access token
        const rs = await axios.post(`${api.defaults.baseURL}/auth/refresh-token`, {
          refreshToken: refreshToken,
        });

        const { accessToken } = rs.data;
        setToken(accessToken);

        // Retry queued requests with new token
        processQueue(null, accessToken);
        originalRequest.headers['Authorization'] = `Bearer ${accessToken}`;

        return api(originalRequest);
      } catch (_error) {
        // Refresh failed - logout and reject all queued requests
        processQueue(_error, null);
        logout();
        return Promise.reject(_error);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default api;
