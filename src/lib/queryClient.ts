import { QueryClient } from '@tanstack/react-query';

// Configure TanStack Query with caching defaults tailored to reduce redundant Supabase queries
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Data remains fresh for 3 minutes before needing a background refetch
      staleTime: 1000 * 60 * 3,
      // Cached data stays in memory for 15 minutes even after component unmounts
      gcTime: 1000 * 60 * 15,
      // Avoid unexpected network bursts when switching browser tabs
      refetchOnWindowFocus: false,
      // Refetch automatically when network reconnects
      refetchOnReconnect: true,
      retry: 1,
    },
    mutations: {
      retry: 0,
    },
  },
});

// Cache query keys constants for strict typing and easy invalidation
export const QUERY_KEYS = {
  tools: ['tools'] as const,
  requests: (userId?: string, activeTab?: string) => ['requests', userId, activeTab] as const,
  requestsAll: ['requests'] as const,
  dashboard: ['dashboard_stats'] as const,
  employees: ['employees'] as const,
  history: (userId?: string, role?: string) => ['history', userId, role] as const,
  historyAll: ['history'] as const,
  overtime: (year: number, month: number) => ['ot_requests', year, month] as const,
  overtimeAll: ['ot_requests'] as const,
  dayConfigs: (year: number, month: number) => ['day_configs', year, month] as const,
  dayConfigsYear: (year: number) => ['day_configs', year] as const,
  dayConfigsAll: ['day_configs'] as const,
  dutyGroups: ['duty_groups'] as const,
  dutySchedule: ['duty_schedule'] as const,
  supplies: (userId?: string, role?: string) => ['supply_requests', userId, role] as const,
  suppliesAll: ['supply_requests'] as const,
  attendanceAll: ['attendance_records'] as const,
  badgeCounts: (userId?: string, role?: string) => ['badge_counts', userId, role] as const,
  badgeCountsAll: ['badge_counts'] as const,
  notifications: (userId?: string, role?: string) => ['notifications', userId, role] as const,
  notificationsAll: ['notifications'] as const,
};

// Invalidation helpers to keep UI fresh when mutations happen
export const invalidateQueries = {
  tools: () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.tools });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
  },
  requests: () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.requestsAll });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.historyAll });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.tools });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.badgeCountsAll });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.notificationsAll });
  },
  history: () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.historyAll });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
  },
  dashboard: () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
  },
  employees: () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.employees });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dutyGroups });
  },
  overtime: () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.overtimeAll });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.badgeCountsAll });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
  },
  duty: () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dutyGroups });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dutySchedule });
  },
  supplies: () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.suppliesAll });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.badgeCountsAll });
  },
  attendance: () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.attendanceAll });
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.badgeCountsAll });
  },
  all: () => {
    queryClient.invalidateQueries();
  },
};
