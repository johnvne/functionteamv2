import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { QUERY_KEYS } from '../lib/queryClient';
import { Tool, BorrowRequest, Employee, OvertimeRequest, DayConfig, DutyGroup, DutySchedule, SupplyRequest, AttendanceRecord } from '../../types';
import { dutyService } from '../services/dutyService';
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

// 2. Requests Query (Borrowing requests)
export const useRequestsQuery = (userId?: string, role?: string, activeTab: 'all' | 'personal' = 'all') => {
  return useQuery<BorrowRequest[]>({
    queryKey: QUERY_KEYS.requests(userId, activeTab),
    queryFn: async () => {
      let query = supabase
        .from('requests')
        .select('*')
        .order('borrow_date', { ascending: false })
        .limit(2000);

      if (role !== 'admin' || activeTab === 'personal') {
        if (userId) query = query.eq('user_id', userId);
      }

      const { data, error } = await query;
      if (error) throw error;
      return (data || []) as BorrowRequest[];
    },
    enabled: Boolean(userId),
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
        supabase.from('requests').select('status, borrow_date')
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
      const borrowedTools = requests.filter(r => r.status === 'approved').length;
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
          fullDate: d.toISOString().split('T')[0]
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

// 5. History Query (Extended borrow requests with logs)
export const useHistoryQuery = (userId?: string, role?: string) => {
  return useQuery<any[]>({
    queryKey: QUERY_KEYS.history(userId, role),
    queryFn: async () => {
      let query = supabase
        .from('requests')
        .select('*')
        .order('borrow_date', { ascending: false });

      if (role !== 'admin' && userId) {
        query = query.eq('user_id', userId);
      }

      const { data, error } = await query;
      if (error) throw error;
      return data || [];
    },
    enabled: Boolean(userId),
  });
};

// 6. Overtime Requests Query (for month range)
export const useOvertimeRequestsQuery = (year: number, month: number) => {
  return useQuery<OvertimeRequest[]>({
    queryKey: QUERY_KEYS.overtime(year, month),
    queryFn: async () => {
      const prevMonth = month === 1 ? 12 : month - 1;
      const prevYear = month === 1 ? year - 1 : year;
      const nextMonth = month === 12 ? 1 : month + 1;
      const nextYear = month === 12 ? year + 1 : year;

      const filterStart = `${prevYear}-${String(prevMonth).padStart(2, '0')}-01`;
      const filterEnd = `${nextYear}-${String(nextMonth).padStart(2, '0')}-31`;

      const { data, error } = await supabase
        .from('ot_requests')
        .select('*, users(employee_id, name)')
        .gte('date', filterStart)
        .lte('date', filterEnd)
        .order('date', { ascending: false })
        .limit(2000);

      if (error) throw error;
      return (data || []) as OvertimeRequest[];
    },
  });
};

// 7. Day Configs Query
export const useDayConfigsQuery = (year: number, month: number) => {
  return useQuery<Record<string, boolean>>({
    queryKey: QUERY_KEYS.dayConfigs(year, month),
    queryFn: async () => {
      const daysInMonth = new Date(year, month, 0).getDate();
      const startOfMonth = `${year}-${String(month).padStart(2, '0')}-01`;
      const endOfMonth = `${year}-${String(month).padStart(2, '0')}-${daysInMonth}`;

      const { data, error } = await supabase
        .from('day_configs')
        .select('*')
        .gte('date', startOfMonth)
        .lte('date', endOfMonth);

      if (error) throw error;
      const configMap: Record<string, boolean> = {};
      if (data) {
        (data as DayConfig[]).forEach(cfg => {
          configMap[cfg.date] = cfg.is_working_day;
        });
      }
      return configMap;
    },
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
  });
};

// 9b. Attendance (Late / Early / Leave) Records Query
export const useAttendanceRecordsQuery = () => {
  return useQuery<AttendanceRecord[]>({
    queryKey: QUERY_KEYS.attendanceAll,
    queryFn: async () => {
      return await attendanceService.getRecords();
    },
  });
};

// 10. Badge Counts Query (Pending borrow, pending overtime, pending supplies, pending attendance)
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
      const isAdmin = role === 'admin';

      let borrowQuery = supabase
        .from('requests')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending');
      if (!isAdmin) borrowQuery = borrowQuery.eq('user_id', userId);

      let otQuery = supabase
        .from('ot_requests')
        .select('*', { count: 'exact', head: true })
        .eq('status', 'pending');
      if (!isAdmin) otQuery = otQuery.eq('user_id', userId);

      const [{ count: bCount, error: bErr }, { count: oCount, error: oErr }, sCount, aCount] = await Promise.all([
        borrowQuery,
        otQuery,
        supplyService.getPendingCount(userId, role),
        attendanceService.getPendingCount(userId, role),
      ]);

      if (bErr) console.error('Error fetching borrow badge count:', bErr);
      if (oErr) console.error('Error fetching OT badge count:', oErr);

      return {
        pendingBorrowCount: bCount || 0,
        pendingOTCount: oCount || 0,
        pendingSupplyCount: sCount || 0,
        pendingAttendanceCount: aCount || 0,
      };
    },
    enabled: Boolean(userId),
    refetchInterval: 30000, // Background poll every 30s for notifications badge
  });
};
