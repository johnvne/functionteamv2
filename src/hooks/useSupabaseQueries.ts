import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { QUERY_KEYS, queryClient } from '../lib/queryClient';
import { Tool, BorrowRequest, Employee, OvertimeRequest, DayConfig, DutyGroup, DutySchedule, SupplyRequest, AttendanceRecord } from '../../types';
import { dutyService, formatLocalDate } from '../services/dutyService';
import { supplyService } from '../services/supplyService';
import { attendanceService } from '../services/attendanceService';

// 1. Tools Query
export const useToolsQuery = () => {
  return useQuery<Tool[]>({
    queryKey: QUERY_KEYS.tools,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tools')
        .select('*')
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data || []) as Tool[];
    },
  });
};

// Helper to transparently paginate past Supabase PostgREST's 1000-row per-request cap
const PAGE_SIZE = 1000;
const fetchPaginated = async <T,>(
  buildQuery: (from: number, to: number) => PromiseLike<{ data: any[] | null; error: any }>
): Promise<T[]> => {
  const all: T[] = [];
  let from = 0;
  while (true) {
    const { data, error } = await buildQuery(from, from + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    all.push(...(data as T[]));
    if (data.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return all;
};

// 2. Requests Query (Borrowing requests)
export const useRequestsQuery = (userId?: string, role?: string, activeTab: 'all' | 'personal' = 'all') => {
  return useQuery<BorrowRequest[]>({
    queryKey: QUERY_KEYS.requests(userId, activeTab),
    queryFn: async () => {
      return fetchPaginated<BorrowRequest>((from, to) => {
        let query = supabase
          .from('requests')
          .select('*')
          .order('borrow_date', { ascending: false })
          .range(from, to);

        if (role !== 'admin' || activeTab === 'personal') {
          if (userId) query = query.eq('user_id', userId);
        }
        return query;
      });
    },
    enabled: Boolean(userId),
    placeholderData: (prev) => prev,
  });
};

// 3. Dashboard Data Query (aggregates tools and requests)
export interface DashboardStatsData {
  stats: {
    totalToolsQuantity: number;
    totalToolsAvailable: number;
    borrowedTools: number;
    pendingRequests: number;
  };
  pieData: { name: string; value: number }[];
  barData: { name: string; requests: number }[];
}

export const useDashboardDataQuery = () => {
  return useQuery<DashboardStatsData>({
    queryKey: QUERY_KEYS.dashboard,
    queryFn: async () => {
      const [toolsRes, requestsRes] = await Promise.all([
        supabase.from('tools').select('quantity, available, status'),
        supabase.from('requests').select('status, borrow_date, quantity')
      ]);

      if (toolsRes.error) throw toolsRes.error;
      if (requestsRes.error) throw requestsRes.error;

      const tools = toolsRes.data || [];
      const requests = requestsRes.data || [];

      const totalToolsQuantity = tools.reduce((sum, tool) => sum + (tool.quantity || 0), 0);
      const totalToolsAvailable = tools.reduce(
        (sum, tool) => sum + (tool.status === 'active' ? (tool.available || 0) : 0),
        0
      );
      const borrowedTools = requests
        .filter(r => r.status === 'approved')
        .reduce((sum, r) => sum + (Number(r.quantity) || 1), 0);
      const pendingRequests = requests.filter(r => r.status === 'pending').length;

      const pieChartData = [
        { name: 'Sẵn có', value: totalToolsAvailable },
        { name: 'Đang mượn', value: borrowedTools },
        { name: 'Khác', value: Math.max(0, totalToolsQuantity - totalToolsAvailable - borrowedTools) },
      ].filter(item => item.value > 0);

      const last7Days = Array.from({ length: 7 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() - (6 - i));
        return {
          dayName: d.toLocaleDateString('vi-VN', { weekday: 'short' }),
          fullDate: formatLocalDate(d)
        };
      });

      const barData = last7Days.map(day => ({
        name: day.dayName,
        requests: requests.filter(r => r.borrow_date && r.borrow_date.startsWith(day.fullDate)).length
      }));

      return {
        stats: {
          totalToolsQuantity,
          totalToolsAvailable,
          borrowedTools,
          pendingRequests
        },
        pieData: pieChartData,
        barData
      };
    },
  });
};

// 4. Employees Query
export const useEmployeesQuery = () => {
  return useQuery<Employee[]>({
    queryKey: QUERY_KEYS.employees,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .order('employee_id', { ascending: true });
      if (error) throw error;
      return (data || []) as Employee[];
    },
  });
};

// 5. History Query (Extended borrow requests with logs, paginated beyond 1000 rows)
export const useHistoryQuery = (userId?: string, role?: string) => {
  return useQuery<any[]>({
    queryKey: QUERY_KEYS.history(userId, role),
    queryFn: async () => {
      return fetchPaginated<any>((from, to) => {
        let query = supabase
          .from('requests')
          .select('*')
          .order('borrow_date', { ascending: false })
          .range(from, to);

        if (role !== 'admin' && userId) {
          query = query.eq('user_id', userId);
        }
        return query;
      });
    },
    enabled: Boolean(userId),
    placeholderData: (prev) => prev,
  });
};

// 6. Overtime Requests Query (paginated beyond 1000 rows so busy 3-month windows never truncate)
export const useOvertimeRequestsQuery = (year: number, month: number) => {
  return useQuery<OvertimeRequest[]>({
    queryKey: QUERY_KEYS.overtime(year, month),
    queryFn: async () => {
      const prevMonth = month === 1 ? 12 : month - 1;
      const prevYear = month === 1 ? year - 1 : year;
      const nextMonth = month === 12 ? 1 : month + 1;
      const nextYear = month === 12 ? year + 1 : year;

      const nextMonthLastDay = new Date(nextYear, nextMonth, 0).getDate();
      const filterStart = `${prevYear}-${String(prevMonth).padStart(2, '0')}-01`;
      const filterEnd = `${nextYear}-${String(nextMonth).padStart(2, '0')}-${String(nextMonthLastDay).padStart(2, '0')}`;

      return fetchPaginated<OvertimeRequest>((from, to) =>
        supabase
          .from('ot_requests')
          .select('*, users(employee_id, name)')
          .gte('date', filterStart)
          .lte('date', filterEnd)
          .order('date', { ascending: false })
          .range(from, to)
      );
    },
    placeholderData: (prev) => prev,
  });
};

// 7. Day Configs Query (Fetch full year once — ~40-60 tiny rows — so switching across all 12 months is instant!)
export const useDayConfigsQuery = (year: number, _month?: number) => {
  return useQuery<Record<string, boolean>>({
    queryKey: QUERY_KEYS.dayConfigsYear(year),
    queryFn: async () => {
      const startOfYear = `${year}-01-01`;
      const endOfYear = `${year}-12-31`;

      const { data, error } = await supabase
        .from('day_configs')
        .select('date, is_working_day')
        .gte('date', startOfYear)
        .lte('date', endOfYear);

      if (error) throw error;
      const configMap: Record<string, boolean> = {};
      if (data) {
        (data as DayConfig[]).forEach(cfg => {
          configMap[cfg.date] = cfg.is_working_day;
        });
      }
      return configMap;
    },
    staleTime: 1000 * 60 * 10,
    placeholderData: (prev) => prev,
  });
};

// 8. Duty Groups & Schedule Queries
export const useDutyGroupsQuery = () => {
  return useQuery<DutyGroup[]>({
    queryKey: QUERY_KEYS.dutyGroups,
    queryFn: async () => {
      return await dutyService.getGroups();
    },
  });
};

export const useDutyScheduleQuery = () => {
  return useQuery<DutySchedule[]>({
    queryKey: QUERY_KEYS.dutySchedule,
    queryFn: async () => {
      return await dutyService.getSchedule();
    },
  });
};

// 9. Supply / Uniform / Equipment Requests Query
export const useSupplyRequestsQuery = (userId?: string, role?: string) => {
  return useQuery<SupplyRequest[]>({
    queryKey: QUERY_KEYS.supplies(userId, role),
    queryFn: async () => {
      return await supplyService.getRequests(userId, role);
    },
    enabled: Boolean(userId),
    placeholderData: (prev) => prev,
  });
};

// 9b. Attendance (Late / Early / Leave) Records Query
export const useAttendanceRecordsQuery = () => {
  return useQuery<AttendanceRecord[]>({
    queryKey: QUERY_KEYS.attendanceAll,
    queryFn: async () => {
      return await attendanceService.getRecords();
    },
    placeholderData: (prev) => prev,
  });
};

// 10. Badge Counts Query (Lightweight exact counts for all 4 tables instead of downloading entire tables)
const isTransientNetworkError = (err: any): boolean => {
  if (!err) return false;
  const msg = String(err.message || '').toLowerCase();
  return !err.code && (msg.includes('failed to fetch') || msg.includes('networkerror') || msg.includes('abort'));
};

const fetchPendingCountSafe = async (
  table: 'requests' | 'ot_requests' | 'supply_requests' | 'attendance_records',
  userId: string,
  isAdmin: boolean,
  fallbackCount: number
): Promise<number> => {
  const runOnce = async () => {
    let query = supabase
      .from(table)
      .select('id', { count: 'exact' })
      .eq('status', 'pending')
      .limit(1);
    if (!isAdmin) query = query.eq('user_id', userId);
    return query;
  };

  let res = await runOnce();
  if (res.error && isTransientNetworkError(res.error)) {
    await new Promise((resolve) => setTimeout(resolve, 450));
    res = await runOnce();
  }

  if (res.error) {
    // Fallback to service only if table missing (legacy mode)
    const code = String(res.error.code || '');
    if (code === 'PGRST205' || code === '42P01') {
      if (table === 'supply_requests') return supplyService.getPendingCount(userId, isAdmin ? 'admin' : 'user');
      if (table === 'attendance_records') return attendanceService.getPendingCount(userId, isAdmin ? 'admin' : 'user');
    }
    if (!isTransientNetworkError(res.error)) {
      console.warn(`[badgeCounts] Could not fetch ${table} pending count:`, res.error.message);
    }
    return fallbackCount;
  }

  return res.count ?? 0;
};

export const useBadgeCountsQuery = (userId?: string, role?: string) => {
  return useQuery<{
    pendingBorrowCount: number;
    pendingOTCount: number;
    pendingSupplyCount: number;
    pendingAttendanceCount: number;
  }>({
    queryKey: QUERY_KEYS.badgeCounts(userId, role),
    queryFn: async () => {
      if (!userId) {
        return {
          pendingBorrowCount: 0,
          pendingOTCount: 0,
          pendingSupplyCount: 0,
          pendingAttendanceCount: 0,
        };
      }
      const prev = queryClient.getQueryData<{
        pendingBorrowCount: number;
        pendingOTCount: number;
        pendingSupplyCount: number;
        pendingAttendanceCount: number;
      }>(QUERY_KEYS.badgeCounts(userId, role)) || {
        pendingBorrowCount: 0,
        pendingOTCount: 0,
        pendingSupplyCount: 0,
        pendingAttendanceCount: 0,
      };

      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return prev;
      }

      const isAdmin = role === 'admin';

      const [bRes, oRes, sRes, aRes] = await Promise.allSettled([
        fetchPendingCountSafe('requests', userId, isAdmin, prev.pendingBorrowCount),
        fetchPendingCountSafe('ot_requests', userId, isAdmin, prev.pendingOTCount),
        fetchPendingCountSafe('supply_requests', userId, isAdmin, prev.pendingSupplyCount),
        fetchPendingCountSafe('attendance_records', userId, isAdmin, prev.pendingAttendanceCount),
      ]);

      return {
        pendingBorrowCount: bRes.status === 'fulfilled' ? bRes.value : prev.pendingBorrowCount,
        pendingOTCount: oRes.status === 'fulfilled' ? oRes.value : prev.pendingOTCount,
        pendingSupplyCount: sRes.status === 'fulfilled' ? sRes.value : prev.pendingSupplyCount,
        pendingAttendanceCount: aRes.status === 'fulfilled' ? aRes.value : prev.pendingAttendanceCount,
      };
    },
    enabled: Boolean(userId),
    refetchInterval: 60000, // Poll every 60s only while tab is active
    refetchIntervalInBackground: false,
    placeholderData: (previousData) => previousData,
  });
};
