/**
 * Pawse - K-12 Smartphone Management System
 *
 * Copyright (c) 2025-2026 Jackson Thorn
 *
 * @file queryClient.js
 * @description Shared TanStack Query client instance
 * @module portal/services/queryClient
 */

import { QueryClient } from '@tanstack/react-query';

/**
 * TanStack Query client instance
 * Shared across the app so it can be cleared on logout
 */
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * 60 * 1000,       // Data considered fresh for 5 minutes
      retry: 1,                        // Retry failed requests once
      refetchOnWindowFocus: true,      // Refetch when user returns to tab
    },
  },
});

export default queryClient;
