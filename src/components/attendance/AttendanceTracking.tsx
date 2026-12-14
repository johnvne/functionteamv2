import React, { useState, useMemo, useContext, useEffect } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import {
  User,
  AttendanceGrade,
  AttendanceLeaveCategory,
  AttendanceRecord,
  AttendanceRecordType,
  AttendanceSessionType,
  AttendanceStatus,
} from '../../../types';
import { ThemeContext } from '../../../App';
import { Card } from '../ui/Card';
import { useAttendanceRecordsQuery, useEmployeesQuery } from '../../hooks/useSupabaseQueries';
import { queryClient, QUERY_KEYS, invalidateQueries } from '../../lib/queryClient';
import {
  attendanceService,
  ATTENDANCE_GRADE_LABELS,
  ATTENDANCE_STATUS_LABELS,
  buildAttendanceScoreboard,
  buildEmployeeAttendanceSummary,
  calculateAttendanceDuration,
  formatDurationVietnamese,
  formatSessionsVietnamese,
  getAttendanceRecordLabel,
  LEAVE_CATEGORY_LABELS,
  MAX_ATTENDANCE_SCORE,
  RECORD_TYPE_LABELS,
  SESSION_TYPE_LABELS,
} from '../../services/attendanceService';
import {
  Clock,
  CalendarOff,
  AlertTriangle,
  Plus,
  Search,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  RefreshCw,
  Loader2,
  X,
  Check,
  Trash2,
  Pencil,
  CheckCircle2,
  XCircle,
  LogOut,
  LogIn,
  Users,
  Eye,
  ChevronDown,
  ShieldCheck,
  Award,
} from 'lucide-react';

interface AttendanceTrackingProps {
  user: User;
}

type AdminTab = 'pending' | 'watchlist' | 'ranking' | 'logs';
type TimeScope = 'today' | 'month' | 'year' | 'all';
type WatchlistSort = 'total_hours_desc' | 'leave_most' | 'early_most' | 'late_most' | 'alert';
type CleanupPreset = 'last_year' | 'before_this_year' | 'custom';

const PAGE_SIZE = 10;

const getTodayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const formatDateVN = (dateStr: string) => {
  if (!dateStr) return '';
  const parts = dateStr.split('T')[0].split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
};

const addMinutesToTime = (baseTime: string, minutesDelta: number): string => {
  const [h, m] = baseTime.split(':').map(Number);
  const total = Math.max(0, Math.min(23 * 60 + 59, h * 60 + m + minutesDelta));
  const nh = Math.floor(total / 60);
  const nm = total % 60;
  return `${String(nh).padStart(2, '0')}:${String(nm).padStart(2, '0')}`;
};

export const AttendanceTracking: React.FC<AttendanceTrackingProps> = ({ user }) => {
  const { theme } = useContext(ThemeContext);
  const isTet = theme === 'tet';
  const isNoel = theme === 'noel';
  const isAdmin = user.role === 'admin';

  const {
    data: recordsData,
    isLoading: recordsLoading,
    isFetching: isRefreshing,
    refetch: refetchAttendance,
  } = useAttendanceRecordsQuery();
  const { data: employeesData } = useEmployeesQuery();

  const allRecords = recordsData || [];
  const employees = employeesData || [];
  const loading = recordsLoading && allRecords.length === 0;

  // Date & scope cursors
  const todayStr = getTodayStr();
  const thisYear = new Date().getFullYear();
  const lastYear = thisYear - 1;
  const [currentDate, setCurrentDate] = useState(() => new Date());
  const currentMonthKey = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;
  const currentMonthLabel = `Tháng ${currentDate.getMonth() + 1}/${currentDate.getFullYear()}`;
  const selectedYear = currentDate.getFullYear();

  // Workspace tabs, scope & filters (defaults to Today)
  const [activeTab, setActiveTab] = useState<AdminTab>(isAdmin ? 'pending' : 'logs');
  const [timeScope, setTimeScope] = useState<TimeScope>('today');
  const [watchlistSort, setWatchlistSort] = useState<WatchlistSort>('total_hours_desc');
  const [logTypeFilter, setLogTypeFilter] = useState<
    'all' | AttendanceRecordType | `leave:${AttendanceLeaveCategory}`
  >('all');
  const [logStatusFilter, setLogStatusFilter] = useState<'all' | AttendanceStatus>('all');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [isBulkApproving, setIsBulkApproving] = useState(false);

  // Ranking (Bảng xếp loại A/B/C) filters: Month & Year
  const [rankingPeriod, setRankingPeriod] = useState<'month' | 'year'>('month');
  const [rankingMonth, setRankingMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [rankingYear, setRankingYear] = useState<number>(() => new Date().getFullYear());
  const [rankingGradeFilter, setRankingGradeFilter] = useState<'all' | AttendanceGrade>('all');

  // Admin Cleanup old data modal state
  const [isCleanupModalOpen, setIsCleanupModalOpen] = useState(false);
  const [cleanupPreset, setCleanupPreset] = useState<CleanupPreset>('last_year');
  const [cleanupStartDate, setCleanupStartDate] = useState(`${lastYear}-01-01`);
  const [cleanupEndDate, setCleanupEndDate] = useState(`${lastYear}-12-31`);
  const [isCleaningUp, setIsCleaningUp] = useState(false);

  const rankingPeriodKey =
    rankingPeriod === 'month'
      ? `${rankingYear}-${String(rankingMonth).padStart(2, '0')}`
      : String(rankingYear);

  const rankingPeriodLabel =
    rankingPeriod === 'month' ? `Tháng ${rankingMonth}/${rankingYear}` : `Năm ${rankingYear}`;

  const scopeLabel =
    timeScope === 'today'
      ? `Hôm nay (${formatDateVN(todayStr)})`
      : timeScope === 'month'
      ? currentMonthLabel
      : timeScope === 'year'
      ? `Năm ${selectedYear}`
      : 'Tất cả thời gian';

  // Action & Toast state
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Create / Edit Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<AttendanceRecord | null>(null);
  const [modalType, setModalType] = useState<AttendanceRecordType>('early');
  const [modalLeaveCategory, setModalLeaveCategory] = useState<AttendanceLeaveCategory>('annual');
  const [modalSession, setModalSession] = useState<AttendanceSessionType>('full_day');
  const [modalDate, setModalDate] = useState(getTodayStr());
  const [modalStartTime, setModalStartTime] = useState('16:30');
  const [modalEndTime, setModalEndTime] = useState('17:30');
  const [modalTargetUserId, setModalTargetUserId] = useState(user.id);
  const [modalReason, setModalReason] = useState('');
  const [modalIsUnexcused, setModalIsUnexcused] = useState(false);
  const [modalStatus, setModalStatus] = useState<AttendanceStatus>('approved');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3200);
  };

  // Scoped records based on selected timeScope (Hôm nay / Tháng / Năm nay / Tất cả)
  const scopedRecords = useMemo(() => {
    return allRecords.filter((r) => {
      if (!isAdmin && r.user_id !== user.id) return false;
      if (timeScope === 'today') return r.date.startsWith(todayStr);
      if (timeScope === 'month') return r.date.startsWith(currentMonthKey);
      if (timeScope === 'year') return r.date.startsWith(`${selectedYear}-`);
      return true;
    });
  }, [allRecords, timeScope, todayStr, currentMonthKey, selectedYear, isAdmin, user.id]);

  // Records matching cleanup selection (Admin only)
  const cleanupMatchingRecords = useMemo(() => {
    if (!isAdmin) return [];
    if (cleanupPreset === 'last_year') {
      return allRecords.filter((r) => r.date.startsWith(`${lastYear}-`));
    }
    if (cleanupPreset === 'before_this_year') {
      const cutoff = `${thisYear}-01-01`;
      return allRecords.filter((r) => r.date < cutoff);
    }
    if (!cleanupStartDate || !cleanupEndDate || cleanupStartDate > cleanupEndDate) return [];
    return allRecords.filter((r) => r.date >= cleanupStartDate && r.date <= cleanupEndDate);
  }, [isAdmin, allRecords, cleanupPreset, lastYear, thisYear, cleanupStartDate, cleanupEndDate]);

  // Employee summary for Admin Watchlist
  const employeeSummaries = useMemo(() => {
    return buildEmployeeAttendanceSummary(scopedRecords, employees, false);
  }, [scopedRecords, employees]);

  // Filtered & sorted watchlist (Admin only — ranked #1/#2/#3 by total absent hours by default)
  const filteredWatchlist = useMemo(() => {
    const filtered = employeeSummaries.filter((emp) => {
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const hit =
          emp.user_name.toLowerCase().includes(q) ||
          emp.employee_id.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });

    if (watchlistSort === 'alert') {
      return filtered;
    }

    return [...filtered].sort((a, b) => {
      if (watchlistSort === 'total_hours_desc') {
        if (b.totalHours !== a.totalHours) return b.totalHours - a.totalHours;
        if (b.leaveHours !== a.leaveHours) return b.leaveHours - a.leaveHours;
        return b.totalEvents - a.totalEvents;
      }
      if (watchlistSort === 'leave_most') {
        if (b.leaveHours !== a.leaveHours) return b.leaveHours - a.leaveHours;
        if (b.leaveSessions !== a.leaveSessions) return b.leaveSessions - a.leaveSessions;
        return b.totalHours - a.totalHours;
      }
      if (watchlistSort === 'early_most') {
        if (b.earlyCount !== a.earlyCount) return b.earlyCount - a.earlyCount;
        if (b.earlyHours !== a.earlyHours) return b.earlyHours - a.earlyHours;
        return b.totalHours - a.totalHours;
      }
      // late_most
      if (b.lateCount !== a.lateCount) return b.lateCount - a.lateCount;
      if (b.lateHours !== a.lateHours) return b.lateHours - a.lateHours;
      return b.totalHours - a.totalHours;
    });
  }, [employeeSummaries, watchlistSort, searchTerm]);

  const matchesTypeFilter = (rec: AttendanceRecord): boolean => {
    if (logTypeFilter === 'all') return true;
    if (logTypeFilter.startsWith('leave:')) {
      const targetCat = logTypeFilter.slice('leave:'.length) as AttendanceLeaveCategory;
      return rec.record_type === 'leave' && (rec.leave_category || 'annual') === targetCat;
    }
    return rec.record_type === logTypeFilter;
  };

  // All pending requests across all dates (for Admin approval queue — no date/month/year filtering)
  const pendingApprovalRecords = useMemo(() => {
    const allPending = allRecords.filter((r) => r.status === 'pending');
    if (!searchTerm.trim() && logTypeFilter === 'all') return allPending;
    const q = searchTerm.trim().toLowerCase();
    return allPending.filter((rec) => {
      if (!matchesTypeFilter(rec)) return false;
      if (!q) return true;
      return (
        rec.user_name.toLowerCase().includes(q) ||
        rec.employee_id.toLowerCase().includes(q) ||
        (rec.reason || '').toLowerCase().includes(q)
      );
    });
  }, [allRecords, searchTerm, logTypeFilter]);

  const totalPendingCount = useMemo(
    () => allRecords.filter((r) => r.status === 'pending' && (isAdmin || r.user_id === user.id)).length,
    [allRecords, isAdmin, user.id]
  );

  // Filtered log records
  const filteredLogs = useMemo(() => {
    return scopedRecords.filter((rec) => {
      if (!matchesTypeFilter(rec)) return false;
      if (logStatusFilter !== 'all' && rec.status !== logStatusFilter) return false;
      if (isAdmin && selectedEmployeeId !== 'all' && rec.user_id !== selectedEmployeeId) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const hit =
          rec.user_name.toLowerCase().includes(q) ||
          rec.employee_id.toLowerCase().includes(q) ||
          (rec.reason || '').toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [scopedRecords, logTypeFilter, logStatusFilter, isAdmin, selectedEmployeeId, searchTerm]);

  // Available years for Ranking year dropdown
  const availableRankingYears = useMemo(() => {
    const years = new Set<number>([thisYear - 1, thisYear, thisYear + 1]);
    allRecords.forEach((r) => {
      const y = Number(r.date.slice(0, 4));
      if (!isNaN(y) && y > 2020) years.add(y);
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [allRecords, thisYear]);

  // Attendance Scoreboard (12-point scale, A/B/C grading, highest -> lowest)
  const scoreboardAll = useMemo(() => {
    return buildAttendanceScoreboard(allRecords, employees, rankingPeriod, rankingPeriodKey);
  }, [allRecords, employees, rankingPeriod, rankingPeriodKey]);

  const gradeCounts = useMemo(() => {
    const counts: Record<AttendanceGrade, number> = { A: 0, B: 0, C: 0 };
    scoreboardAll.forEach((r) => {
      counts[r.grade] += 1;
    });
    return counts;
  }, [scoreboardAll]);

  const filteredScoreboard = useMemo(() => {
    return scoreboardAll.filter((row) => {
      if (rankingGradeFilter !== 'all' && row.grade !== rankingGradeFilter) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.trim().toLowerCase();
        const hit =
          row.user_name.toLowerCase().includes(q) ||
          row.employee_id.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [scoreboardAll, rankingGradeFilter, searchTerm]);

  // Reset pagination whenever active view/filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [
    activeTab,
    timeScope,
    currentMonthKey,
    searchTerm,
    watchlistSort,
    logTypeFilter,
    logStatusFilter,
    selectedEmployeeId,
    rankingPeriod,
    rankingMonth,
    rankingYear,
    rankingGradeFilter,
  ]);

  const activeTotalItems =
    activeTab === 'ranking'
      ? filteredScoreboard.length
      : isAdmin && activeTab === 'pending'
      ? pendingApprovalRecords.length
      : isAdmin && activeTab === 'watchlist'
      ? filteredWatchlist.length
      : filteredLogs.length;

  const totalPages = Math.max(1, Math.ceil(activeTotalItems / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIdx = (safePage - 1) * PAGE_SIZE;

  const paginatedPending = useMemo(
    () => pendingApprovalRecords.slice(pageStartIdx, pageStartIdx + PAGE_SIZE),
    [pendingApprovalRecords, pageStartIdx]
  );

  const paginatedWatchlist = useMemo(
    () => filteredWatchlist.slice(pageStartIdx, pageStartIdx + PAGE_SIZE),
    [filteredWatchlist, pageStartIdx]
  );

  const paginatedScoreboard = useMemo(
    () => filteredScoreboard.slice(pageStartIdx, pageStartIdx + PAGE_SIZE),
    [filteredScoreboard, pageStartIdx]
  );

  const paginatedLogs = useMemo(
    () => filteredLogs.slice(pageStartIdx, pageStartIdx + PAGE_SIZE),
    [filteredLogs, pageStartIdx]
  );

  // Scoped KPI totals (count approved records as finalized)
  const kpi = useMemo(() => {
    const approved = scopedRecords.filter((r) => r.status === 'approved');
    const lateRecs = approved.filter((r) => r.record_type === 'late');
    const earlyRecs = approved.filter((r) => r.record_type === 'early');
    const leaveRecs = approved.filter((r) => r.record_type === 'leave');

    const lateHours = Number(lateRecs.reduce((s, r) => s + r.duration_hours, 0).toFixed(2));
    const earlyHours = Number(earlyRecs.reduce((s, r) => s + r.duration_hours, 0).toFixed(2));
    const leaveHours = Number(leaveRecs.reduce((s, r) => s + r.duration_hours, 0).toFixed(2));
    const leaveSessions = Number(leaveRecs.reduce((s, r) => s + r.duration_sessions, 0).toFixed(2));
    const flaggedUsers = employeeSummaries.filter((e) => e.alertLevel !== 'normal').length;

    return {
      lateCount: lateRecs.length,
      lateHours,
      earlyCount: earlyRecs.length,
      earlyHours,
      leaveCount: leaveRecs.length,
      leaveHours,
      leaveSessions,
      flaggedUsers,
      totalHours: Number((lateHours + earlyHours + leaveHours).toFixed(2)),
    };
  }, [scopedRecords, employeeSummaries]);

  // Modal helpers
  const computedDuration = useMemo(
    () => calculateAttendanceDuration(modalType, modalSession, modalStartTime, modalEndTime),
    [modalType, modalSession, modalStartTime, modalEndTime]
  );

  const applyTypeDefaults = (type: AttendanceRecordType) => {
    setModalType(type);
    if (type !== 'leave') setModalIsUnexcused(false);
    if (type === 'leave') {
      setModalSession('full_day');
      setModalStartTime('08:00');
      setModalEndTime('17:30');
    } else if (type === 'late') {
      setModalSession('hours');
      setModalStartTime('08:00');
      setModalEndTime('08:30');
    } else {
      setModalSession('hours');
      setModalStartTime('16:30');
      setModalEndTime('17:30');
    }
  };

  const openCreateModal = (presetType: AttendanceRecordType = 'early', presetUserId?: string) => {
    setEditingRecord(null);
    applyTypeDefaults(presetType);
    setModalLeaveCategory('annual');
    setModalDate(getTodayStr());
    setModalTargetUserId(presetUserId || user.id);
    setModalReason('');
    setModalIsUnexcused(false);
    setModalStatus(isAdmin ? 'approved' : 'pending');
    setIsModalOpen(true);
  };

  const openEditModal = (rec: AttendanceRecord) => {
    setEditingRecord(rec);
    setModalType(rec.record_type);
    setModalLeaveCategory(rec.leave_category || 'annual');
    setModalSession(rec.session_type);
    setModalDate(rec.date);
    setModalStartTime(rec.start_time || '08:00');
    setModalEndTime(rec.end_time || '17:30');
    setModalTargetUserId(rec.user_id);
    setModalReason(rec.reason || '');
    setModalIsUnexcused(Boolean(rec.is_unexcused));
    setModalStatus(rec.status);
    setIsModalOpen(true);
  };

  const handleSaveRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (computedDuration.hours <= 0) {
      showToast('Thời gian không hợp lệ. Giờ kết thúc phải lớn hơn giờ bắt đầu.', 'error');
      return;
    }

    let reqUserId = user.id;
    let reqUserName = user.name;
    let reqEmpId = user.employeeCode;

    if (isAdmin && modalTargetUserId !== user.id) {
      const emp = employees.find((em) => em.id === modalTargetUserId);
      if (emp) {
        reqUserId = emp.id;
        reqUserName = emp.name;
        reqEmpId = emp.employee_id;
      }
    }

    setIsSubmitting(true);
    try {
      const effectiveUnexcused =
        modalType === 'leave' && modalLeaveCategory === 'annual' && isAdmin ? modalIsUnexcused : false;
      if (editingRecord) {
        const updated = await attendanceService.updateRecord({
          ...editingRecord,
          user_id: reqUserId,
          user_name: reqUserName,
          employee_id: reqEmpId,
          date: modalDate,
          record_type: modalType,
          leave_category: modalType === 'leave' ? modalLeaveCategory : undefined,
          session_type: modalType === 'leave' ? modalSession : 'hours',
          start_time: computedDuration.start_time,
          end_time: computedDuration.end_time,
          duration_hours: computedDuration.hours,
          duration_sessions: computedDuration.sessions,
          reason: modalReason.trim(),
          is_unexcused: isAdmin ? effectiveUnexcused : Boolean(editingRecord.is_unexcused),
          status: isAdmin ? modalStatus : editingRecord.status,
          approved_by: isAdmin ? user.name : editingRecord.approved_by,
        });
        queryClient.setQueryData<AttendanceRecord[]>(QUERY_KEYS.attendanceAll, (old) =>
          (old || []).map((r) => (r.id === updated.id ? updated : r))
        );
        showToast('Đã cập nhật bản ghi thành công.');
      } else {
        const nextStatus: AttendanceStatus = isAdmin ? modalStatus : 'pending';
        const created = await attendanceService.createRecords([
          {
            user_id: reqUserId,
            user_name: reqUserName,
            employee_id: reqEmpId,
            date: modalDate,
            record_type: modalType,
            leave_category: modalType === 'leave' ? modalLeaveCategory : undefined,
            session_type: modalType === 'leave' ? modalSession : 'hours',
            start_time: computedDuration.start_time,
            end_time: computedDuration.end_time,
            duration_hours: computedDuration.hours,
            duration_sessions: computedDuration.sessions,
            reason: modalReason.trim(),
            is_unexcused: effectiveUnexcused,
            status: nextStatus,
            approved_by: isAdmin && nextStatus !== 'pending' ? user.name : undefined,
          },
        ]);
        queryClient.setQueryData<AttendanceRecord[]>(QUERY_KEYS.attendanceAll, (old) => [
          ...created,
          ...(old || []),
        ]);
        showToast(
          nextStatus === 'pending'
            ? 'Đã gửi yêu cầu, đang chờ Admin phê duyệt.'
            : 'Đã ghi nhận và duyệt thành công.'
        );
      }

      invalidateQueries.attendance();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
      setIsModalOpen(false);
    } catch (err: any) {
      showToast(err.message || 'Không thể lưu dữ liệu.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (rec: AttendanceRecord) => {
    setProcessingId(rec.id);
    try {
      await attendanceService.deleteRecord(rec.id);
      queryClient.setQueryData<AttendanceRecord[]>(QUERY_KEYS.attendanceAll, (old) =>
        (old || []).filter((r) => r.id !== rec.id)
      );
      invalidateQueries.attendance();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
      showToast('Đã xóa bản ghi.');
    } catch (err: any) {
      showToast(err.message || 'Không thể xóa bản ghi.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const handleStatusChange = async (rec: AttendanceRecord, status: AttendanceStatus) => {
    setProcessingId(rec.id);
    try {
      const updated = await attendanceService.updateRecord({
        ...rec,
        status,
        approved_by: user.name,
      });
      queryClient.setQueryData<AttendanceRecord[]>(QUERY_KEYS.attendanceAll, (old) =>
        (old || []).map((r) => (r.id === updated.id ? updated : r))
      );
      invalidateQueries.attendance();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
      showToast(status === 'approved' ? `Đã duyệt đơn của ${rec.user_name}.` : `Đã từ chối đơn của ${rec.user_name}.`);
    } catch (err: any) {
      showToast(err.message || 'Lỗi cập nhật trạng thái.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const handleBulkApproveAll = async () => {
    if (!isAdmin || pendingApprovalRecords.length === 0) return;
    setIsBulkApproving(true);
    try {
      const updatedList = await Promise.all(
        pendingApprovalRecords.map((rec) =>
          attendanceService.updateRecord({
            ...rec,
            status: 'approved',
            approved_by: user.name,
          })
        )
      );
      const updatedMap = new Map(updatedList.map((r) => [r.id, r]));
      queryClient.setQueryData<AttendanceRecord[]>(QUERY_KEYS.attendanceAll, (old) =>
        (old || []).map((r) => updatedMap.get(r.id) || r)
      );
      invalidateQueries.attendance();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
      showToast(`Đã duyệt tất cả ${pendingApprovalRecords.length} yêu cầu.`);
    } catch (err: any) {
      showToast(err.message || 'Không thể duyệt hàng loạt.', 'error');
    } finally {
      setIsBulkApproving(false);
    }
  };

  const handleExportExcel = () => {
    if (scopedRecords.length === 0) {
      showToast(`Chưa có dữ liệu (${scopeLabel}) để xuất Excel.`, 'error');
      return;
    }

    const wb = XLSX.utils.book_new();

    if (isAdmin) {
      const summaryRows = employeeSummaries.map((e, idx) => ({
        STT: idx + 1,
        'Mã NV': e.employee_id,
        'Họ và tên': e.user_name,
        'Số lần đi muộn': e.lateCount,
        'Giờ đi muộn': e.lateHours,
        'Số lần về sớm': e.earlyCount,
        'Giờ về sớm': e.earlyHours,
        'Số buổi nghỉ': e.leaveSessions,
        'Giờ nghỉ': e.leaveHours,
        'Tổng giờ vắng/muộn/sớm': e.totalHours,
        'Mức theo dõi':
          e.alertLevel === 'high'
            ? 'Cần nhắc nhở'
            : e.alertLevel === 'medium'
            ? 'Lưu ý'
            : 'Ổn định',
      }));
      const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
      wsSummary['!cols'] = [
        { wch: 5 },
        { wch: 12 },
        { wch: 24 },
        { wch: 14 },
        { wch: 12 },
        { wch: 14 },
        { wch: 12 },
        { wch: 14 },
        { wch: 12 },
        { wch: 22 },
        { wch: 16 },
      ];
      XLSX.utils.book_append_sheet(wb, wsSummary, 'Tong_hop');

      const rankingRows = scoreboardAll.map((r, idx) => ({
        Hạng: idx + 1,
        'Mã NV': r.employee_id,
        'Họ và tên': r.user_name,
        'Kỳ đánh giá': rankingPeriodLabel,
        'Nghỉ phép (buổi)': r.leaveSessions,
        'Muộn / Về sớm (lần)': r.lateEarlyCount,
        'Nghỉ không phép (lần)': r.unexcusedCount,
        'Điểm trừ': r.totalPenalty > 0 ? -r.totalPenalty : 0,
        [`Tổng điểm (/${MAX_ATTENDANCE_SCORE})`]: r.score,
        'Xếp loại': r.grade,
        'Chi tiết trừ điểm': r.deductionDetails.join('; ') || 'Không vi phạm',
      }));
      const wsRank = XLSX.utils.json_to_sheet(rankingRows);
      wsRank['!cols'] = [
        { wch: 6 },
        { wch: 12 },
        { wch: 24 },
        { wch: 15 },
        { wch: 16 },
        { wch: 18 },
        { wch: 22 },
        { wch: 10 },
        { wch: 15 },
        { wch: 10 },
        { wch: 36 },
      ];
      XLSX.utils.book_append_sheet(wb, wsRank, 'Bang_xep_loai');
    }

    const detailRows = scopedRecords.map((r, idx) => ({
      STT: idx + 1,
      Ngày: formatDateVN(r.date),
      'Mã NV': r.employee_id,
      'Họ và tên': r.user_name,
      'Phân loại': getAttendanceRecordLabel(r),
      'Hình thức': r.record_type === 'leave' ? SESSION_TYPE_LABELS[r.session_type] : 'Theo giờ',
      'Khung giờ': r.start_time && r.end_time ? `${r.start_time} - ${r.end_time}` : '-',
      'Số buổi': r.duration_sessions,
      'Số giờ': r.duration_hours,
      'Lý do': r.reason || '',
      'Trạng thái': r.status === 'approved' ? 'Đã ghi nhận' : r.status === 'rejected' ? 'Từ chối' : 'Chờ duyệt',
    }));
    const wsDetail = XLSX.utils.json_to_sheet(detailRows);
    wsDetail['!cols'] = [
      { wch: 5 },
      { wch: 13 },
      { wch: 12 },
      { wch: 24 },
      { wch: 22 },
      { wch: 14 },
      { wch: 16 },
      { wch: 10 },
      { wch: 10 },
      { wch: 30 },
      { wch: 14 },
    ];
    XLSX.utils.book_append_sheet(wb, wsDetail, 'Chi_tiet_nhat_ky');

    const fileSuffix =
      activeTab === 'ranking'
        ? `xep_loai_${rankingPeriodKey}`
        : timeScope === 'today'
        ? todayStr
        : timeScope === 'month'
        ? currentMonthKey
        : timeScope === 'year'
        ? `nam_${selectedYear}`
        : 'tat_ca';
    XLSX.writeFile(wb, `Theo_doi_cham_cong_${fileSuffix}.xlsx`);
    showToast('Đã xuất báo cáo Excel thành công.');
  };

  const handleConfirmCleanup = async () => {
    if (!isAdmin || cleanupMatchingRecords.length === 0) return;
    setIsCleaningUp(true);
    try {
      const ids = cleanupMatchingRecords.map((r) => r.id);
      const deletedCount = await attendanceService.deleteRecordsByIds(ids);
      const idSet = new Set(ids);
      queryClient.setQueryData<AttendanceRecord[]>(QUERY_KEYS.attendanceAll, (old) =>
        (old || []).filter((r) => !idSet.has(r.id))
      );
      invalidateQueries.attendance();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
      setIsCleanupModalOpen(false);
      showToast(`Đã xóa ${deletedCount} bản ghi dữ liệu cũ thành công.`);
    } catch (err: any) {
      showToast(err.message || 'Không thể xóa dữ liệu cũ.', 'error');
    } finally {
      setIsCleaningUp(false);
    }
  };

  const renderTypeTag = (
    type: AttendanceRecordType,
    isUnexcused?: boolean,
    leaveCategory?: AttendanceLeaveCategory
  ) => {
    if (type === 'leave') {
      if (isUnexcused) {
        return (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold border whitespace-nowrap bg-rose-600 text-white border-rose-700">
            <AlertTriangle className="w-3.5 h-3.5" />
            Không xin phép
          </span>
        );
      }
      const cat = leaveCategory || 'annual';
      const leaveStyles: Record<AttendanceLeaveCategory, string> = {
        annual: 'bg-rose-50 text-rose-700 border-rose-200',
        sick: 'bg-violet-50 text-violet-700 border-violet-200',
        child_sick: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200',
        maternity: 'bg-teal-50 text-teal-700 border-teal-200',
      };
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border whitespace-nowrap ${leaveStyles[cat]}`}
        >
          <CalendarOff className="w-3.5 h-3.5" />
          {LEAVE_CATEGORY_LABELS[cat]}
        </span>
      );
    }
    const map: Record<Exclude<AttendanceRecordType, 'leave'>, { cls: string; icon: React.ReactNode; label: string }> = {
      late: {
        cls: 'bg-amber-50 text-amber-700 border-amber-200',
        icon: <LogIn className="w-3.5 h-3.5" />,
        label: 'Đi muộn',
      },
      early: {
        cls: 'bg-orange-50 text-orange-700 border-orange-200',
        icon: <LogOut className="w-3.5 h-3.5" />,
        label: 'Về sớm',
      },
    };
    const cfg = map[type];
    return (
      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border whitespace-nowrap ${cfg.cls}`}>
        {cfg.icon}
        {cfg.label}
      </span>
    );
  };

  const renderGradeBadge = (grade: AttendanceGrade) => {
    const styles: Record<AttendanceGrade, string> = {
      A: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      B: 'bg-sky-50 text-sky-700 border-sky-200',
      C: 'bg-rose-50 text-rose-700 border-rose-200',
    };
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-extrabold border whitespace-nowrap ${styles[grade]}`}
        title={ATTENDANCE_GRADE_LABELS[grade]}
      >
        Loại {grade}
      </span>
    );
  };

  const renderAlertBadge = (level: 'high' | 'medium' | 'normal') => {
    if (level === 'high') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
          <AlertTriangle className="w-3.5 h-3.5" />
          Cần nhắc nhở
        </span>
      );
    }
    if (level === 'medium') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
          <Clock className="w-3.5 h-3.5" />
          Lưu ý
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5" />
        Ổn định
      </span>
    );
  };

  const renderStatusBadge = (status: AttendanceStatus, approvedBy?: string) => {
    if (status === 'pending') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 whitespace-nowrap">
          <Clock className="w-3 h-3" />
          {ATTENDANCE_STATUS_LABELS.pending}
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap"
          title={approvedBy ? `Từ chối bởi ${approvedBy}` : undefined}
        >
          <XCircle className="w-3 h-3" />
          {ATTENDANCE_STATUS_LABELS.rejected}
        </span>
      );
    }
    return (
      <span
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 whitespace-nowrap"
        title={approvedBy ? `Duyệt bởi ${approvedBy}` : undefined}
      >
        <CheckCircle2 className="w-3 h-3" />
        {ATTENDANCE_STATUS_LABELS.approved}
      </span>
    );
  };

  const primaryBtnCls =
    isNoel || isTet ? 'bg-red-700 hover:bg-red-800 text-white' : 'bg-indigo-600 hover:bg-indigo-700 text-white';

  return (
    <div className="space-y-5 animate-fade-in max-w-7xl mx-auto pb-16">
      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-8 right-8 z-[130] ${
            toast.type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'
          } text-white px-5 py-3.5 rounded-2xl shadow-2xl flex items-center gap-3 border border-white/20`}
        >
          {toast.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          ) : (
            <AlertTriangle className="w-5 h-5 shrink-0" />
          )}
          <span className="text-xs font-bold">{toast.message}</span>
          <button onClick={() => setToast(null)} className="ml-1 hover:bg-white/20 p-1 rounded-full">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Header */}
      <div
        className={`flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-white px-6 py-5 rounded-2xl border ${
          isNoel ? 'border-sky-200/80 shadow-sm' : 'border-slate-200/80'
        }`}
      >
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">
            Đi muộn · Về sớm & Nghỉ phép
          </h2>
          <p className="text-xs text-slate-500 mt-1">
            {isAdmin
              ? 'Theo dõi tình hình chuyên cần, danh sách nhân sự hay về sớm hoặc nghỉ nhiều trong tháng'
              : 'Theo dõi lịch sử đi muộn, về sớm và đăng ký nghỉ phép cá nhân theo tháng'}
          </p>
          <p className="text-xs text-slate-700 mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 leading-relaxed">
            <span className="font-bold text-amber-800 inline-flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              Chú ý quy định phòng:
            </span>
            <span className="tabular-nums">
              <strong className="text-rose-700">&lt;6</strong> không tăng,{' '}
              <strong className="text-sky-700">6–9</strong> (4%),{' '}
              <strong className="text-emerald-700">&gt;9.5</strong> (có thể được xét 8%)
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Month Picker (auto switches to 'Tháng' when navigated) */}
          <div
            className={`inline-flex items-center border rounded-xl p-1 transition-colors ${
              timeScope === 'month'
                ? 'bg-white border-sky-300 shadow-sm'
                : 'bg-slate-50 border-slate-200'
            }`}
          >
            <button
              type="button"
              onClick={() => {
                setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1));
                setTimeScope('month');
              }}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-white hover:text-slate-900 transition-colors"
              aria-label="Tháng trước"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setTimeScope('month')}
              className="px-3 text-xs font-bold text-slate-800 tabular-nums whitespace-nowrap"
              title="Xem theo tháng này"
            >
              {currentMonthLabel}
            </button>
            <button
              type="button"
              onClick={() => {
                setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1));
                setTimeScope('month');
              }}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-white hover:text-slate-900 transition-colors"
              aria-label="Tháng sau"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => openCreateModal('early')}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all active:scale-95 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${primaryBtnCls}`}
          >
            <Plus className="w-4 h-4" />
            Ghi nhận mới
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            Xuất Excel
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setCleanupPreset('last_year');
                setCleanupStartDate(`${lastYear}-01-01`);
                setCleanupEndDate(`${lastYear}-12-31`);
                setIsCleanupModalOpen(true);
              }}
              className="px-3.5 py-2.5 rounded-xl text-xs font-semibold text-rose-700 bg-rose-50/70 hover:bg-rose-100 border border-rose-200 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              title="Xóa dữ liệu cũ theo năm ngoái hoặc khoảng thời gian tùy chọn"
            >
              <Trash2 className="w-4 h-4" />
              Dọn dữ liệu cũ
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`bg-white p-5 rounded-2xl border ${isNoel ? 'border-sky-200/70' : 'border-slate-200/80'}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Đi muộn</span>
            <LogIn className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-extrabold text-slate-900">{kpi.lateCount}</span>
            <span className="text-xs text-slate-500">lần · {formatDurationVietnamese(kpi.lateHours)}</span>
          </div>
        </div>

        <div className={`bg-white p-5 rounded-2xl border ${isNoel ? 'border-sky-200/70' : 'border-slate-200/80'}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Về sớm</span>
            <LogOut className="w-4 h-4 text-orange-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-extrabold text-slate-900">{kpi.earlyCount}</span>
            <span className="text-xs text-slate-500">lần · {formatDurationVietnamese(kpi.earlyHours)}</span>
          </div>
        </div>

        <div className={`bg-white p-5 rounded-2xl border ${isNoel ? 'border-sky-200/70' : 'border-slate-200/80'}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">Nghỉ phép / Việc riêng</span>
            <CalendarOff className="w-4 h-4 text-rose-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-2xl font-extrabold text-slate-900">{kpi.leaveSessions}</span>
            <span className="text-xs text-slate-500">buổi · {kpi.leaveHours}h</span>
          </div>
        </div>

        <div className={`bg-white p-5 rounded-2xl border ${isNoel ? 'border-sky-200/70' : 'border-slate-200/80'}`}>
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">
              {isAdmin ? 'Nhân sự cần lưu ý' : 'Tổng giờ vắng'}
            </span>
            {isAdmin ? (
              <AlertTriangle className="w-4 h-4 text-rose-600" />
            ) : (
              <Clock className="w-4 h-4 text-sky-600" />
            )}
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className={`text-2xl font-extrabold ${isAdmin && kpi.flaggedUsers > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
              {isAdmin ? kpi.flaggedUsers : kpi.totalHours}
            </span>
            <span className="text-xs text-slate-500">
              {isAdmin ? `người · tổng ${kpi.totalHours}h vắng` : 'giờ (muộn + sớm + nghỉ)'}
            </span>
          </div>
        </div>
      </div>

      {/* Pending Approval Callout for Admin */}
      {isAdmin && totalPendingCount > 0 && activeTab !== 'pending' && (
        <div className="bg-amber-50/90 border border-amber-200 rounded-2xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-extrabold text-amber-900 tabular-nums">
                Có {totalPendingCount} yêu cầu đi muộn / về sớm / nghỉ đang chờ phê duyệt
              </p>
              <p className="text-[11px] text-amber-700">
                Các yêu cầu cần được Admin phê duyệt mới được tính vào bảng tổng hợp chuyên cần tháng.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveTab('pending');
              if (pendingApprovalRecords.length === 0) setTimeScope('all');
            }}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            Xem & Phê duyệt ngay
          </button>
        </div>
      )}

      {/* Main Data Card */}
      <Card
        noPadding
        className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${
          isNoel ? 'border-sky-200/80' : 'border-slate-200/80'
        }`}
      >
        {/* Top Tabs */}
        <div className="px-5 pt-4 pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          {isAdmin ? (
            <div className={`flex items-center p-1 rounded-xl self-start max-w-full overflow-x-auto ${isNoel ? 'bg-sky-50/90' : 'bg-slate-100'}`}>
              <button
                type="button"
                onClick={() => setActiveTab('pending')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  activeTab === 'pending'
                    ? isNoel
                      ? 'bg-white text-red-700 shadow-sm'
                      : 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                Chờ phê duyệt
                {totalPendingCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-600 text-white tabular-nums leading-none">
                    {totalPendingCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('watchlist')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  activeTab === 'watchlist'
                    ? isNoel
                      ? 'bg-white text-red-700 shadow-sm'
                      : 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Users className="w-3.5 h-3.5" />
                Theo dõi hay về sớm & nghỉ nhiều ({employeeSummaries.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('ranking')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  activeTab === 'ranking'
                    ? isNoel
                      ? 'bg-white text-red-700 shadow-sm'
                      : 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Award className="w-3.5 h-3.5" />
                Bảng xếp loại (A/B/C)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('logs')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                  activeTab === 'logs'
                    ? isNoel
                      ? 'bg-white text-red-700 shadow-sm'
                      : 'bg-white text-indigo-700 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Nhật ký chi tiết ({scopedRecords.length})
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2 flex-wrap">
              <div className={`flex items-center p-1 rounded-xl ${isNoel ? 'bg-sky-50/90' : 'bg-slate-100'}`}>
                <button
                  type="button"
                  onClick={() => setActiveTab('logs')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                    activeTab !== 'ranking'
                      ? isNoel
                        ? 'bg-white text-red-700 shadow-sm'
                        : 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Lịch sử của bạn ({scopedRecords.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('ranking')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                    activeTab === 'ranking'
                      ? isNoel
                        ? 'bg-white text-red-700 shadow-sm'
                        : 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Award className="w-3.5 h-3.5" />
                  Bảng xếp loại (A/B/C)
                </button>
              </div>
              {totalPendingCount > 0 && (
                <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-50 text-amber-700 border border-amber-200 tabular-nums">
                  {totalPendingCount} đang chờ duyệt
                </span>
              )}
            </div>
          )}

          <div className="text-xs text-slate-500 flex items-center gap-2 tabular-nums">
            <span>
              {activeTab === 'ranking'
                ? rankingPeriodLabel
                : activeTab === 'pending'
                ? 'Tất cả thời gian'
                : scopeLabel}
            </span>
            <span aria-hidden="true">·</span>
            {activeTab === 'ranking' ? (
              <span>
                <strong className="text-slate-800">{scoreboardAll.length}</strong> nhân sự · thang {MAX_ATTENDANCE_SCORE}đ
              </span>
            ) : activeTab === 'pending' ? (
              <span>
                Đang chờ <strong className="text-amber-700">{totalPendingCount}</strong> yêu cầu
              </span>
            ) : (
              <span>
                Đã duyệt <strong className="text-slate-800">{kpi.totalHours}h</strong>
              </span>
            )}
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-5 py-3.5 bg-slate-50/60 border-b border-slate-100 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                activeTab === 'watchlist' || activeTab === 'ranking'
                  ? 'Tìm tên hoặc mã nhân viên...'
                  : 'Tìm nhân viên hoặc lý do...'
              }
              className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 outline-none focus:border-sky-400"
            />
          </div>

          {activeTab === 'ranking' ? (
            <div className="flex items-center gap-2 flex-wrap">
              {/* Ranking Period: Tháng / Năm */}
              <div className="inline-flex bg-white border border-slate-200 rounded-xl p-0.5">
                <button
                  type="button"
                  onClick={() => setRankingPeriod('month')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    rankingPeriod === 'month'
                      ? isNoel
                        ? 'bg-red-50 text-red-700'
                        : 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Theo Tháng
                </button>
                <button
                  type="button"
                  onClick={() => setRankingPeriod('year')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                    rankingPeriod === 'year'
                      ? isNoel
                        ? 'bg-red-50 text-red-700'
                        : 'bg-indigo-50 text-indigo-700'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Theo Năm
                </button>
              </div>

              {rankingPeriod === 'month' && (
                <div className="relative">
                  <select
                    value={rankingMonth}
                    onChange={(e) => setRankingMonth(Number(e.target.value))}
                    className="pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none appearance-none cursor-pointer focus:border-sky-400"
                    aria-label="Chọn tháng xếp loại"
                  >
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>
                        Tháng {m}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                </div>
              )}

              <div className="relative">
                <select
                  value={rankingYear}
                  onChange={(e) => setRankingYear(Number(e.target.value))}
                  className="pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none appearance-none cursor-pointer focus:border-sky-400"
                  aria-label="Chọn năm xếp loại"
                >
                  {availableRankingYears.map((y) => (
                    <option key={y} value={y}>
                      Năm {y}
                    </option>
                  ))}
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              </div>

              <div className="relative">
                <select
                  value={rankingGradeFilter}
                  onChange={(e) => setRankingGradeFilter(e.target.value as 'all' | AttendanceGrade)}
                  className="pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none appearance-none cursor-pointer focus:border-sky-400"
                  aria-label="Lọc theo xếp loại"
                >
                  <option value="all">Tất cả xếp loại ({scoreboardAll.length})</option>
                  <option value="A">Loại A · &gt; 9.5đ ({gradeCounts.A})</option>
                  <option value="B">Loại B · 6–9đ ({gradeCounts.B})</option>
                  <option value="C">Loại C · &lt; 6đ ({gradeCounts.C})</option>
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              </div>
            </div>
          ) : (
            <>
              {/* Period Scope Switcher: Hôm nay · Tháng · Năm nay · Tất cả (hidden in Chờ phê duyệt) */}
              {activeTab !== 'pending' && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'today', label: 'Hôm nay' },
                      { id: 'month', label: 'Tháng' },
                      { id: 'year', label: 'Năm nay' },
                      { id: 'all', label: 'Tất cả' },
                    ] as const
                  ).map((scope) => (
                    <button
                      key={scope.id}
                      type="button"
                      onClick={() => {
                        if (scope.id === 'year' && currentDate.getFullYear() !== thisYear) {
                          setCurrentDate(new Date());
                        }
                        setTimeScope(scope.id);
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors whitespace-nowrap shrink-0 ${
                        timeScope === scope.id
                          ? isNoel
                            ? 'bg-red-50 border-red-300 text-red-700'
                            : 'bg-indigo-50 border-indigo-300 text-indigo-700'
                          : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {scope.label}
                    </button>
                  ))}
                </div>
              )}

              {isAdmin && activeTab === 'watchlist' ? (
                <div className="relative">
                  <select
                    value={watchlistSort}
                    onChange={(e) => setWatchlistSort(e.target.value as WatchlistSort)}
                    className="pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none appearance-none cursor-pointer focus:border-sky-400"
                    aria-label="Sắp xếp danh sách theo dõi"
                  >
                    <option value="total_hours_desc">Sắp xếp: Tổng giờ vắng nhiều nhất</option>
                    <option value="leave_most">Sắp xếp: Nghỉ phép nhiều nhất</option>
                    <option value="early_most">Sắp xếp: Về sớm nhiều nhất</option>
                    <option value="late_most">Sắp xếp: Đi muộn nhiều nhất</option>
                    <option value="alert">Sắp xếp: Ưu tiên mức cảnh báo</option>
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                </div>
              ) : (
            <>
              <div className="relative">
                <select
                  value={logTypeFilter}
                  onChange={(e) => setLogTypeFilter(e.target.value as any)}
                  className="pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none appearance-none cursor-pointer"
                >
                  <option value="all">Tất cả loại</option>
                  <option value="early">Về sớm</option>
                  <option value="late">Đi muộn</option>
                  <option value="leave">Tất cả các loại nghỉ</option>
                  <option value="leave:annual">· Nghỉ phép</option>
                  <option value="leave:sick">· Nghỉ ốm</option>
                  <option value="leave:child_sick">· Nghỉ chế độ con ốm</option>
                  <option value="leave:maternity">· Nghỉ thai sản</option>
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              </div>

              {activeTab === 'logs' && (
                <div className="relative">
                  <select
                    value={logStatusFilter}
                    onChange={(e) => setLogStatusFilter(e.target.value as any)}
                    className="pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none appearance-none cursor-pointer"
                  >
                    <option value="all">Tất cả trạng thái</option>
                    <option value="pending">Chờ duyệt</option>
                    <option value="approved">Đã duyệt</option>
                    <option value="rejected">Từ chối</option>
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                </div>
              )}

              {isAdmin && activeTab === 'logs' && (
                <div className="relative">
                  <select
                    value={selectedEmployeeId}
                    onChange={(e) => setSelectedEmployeeId(e.target.value)}
                    className="pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none appearance-none cursor-pointer max-w-[200px]"
                  >
                    <option value="all">Tất cả nhân viên</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name} ({emp.employee_id})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                </div>
              )}

              {isAdmin && activeTab === 'pending' && pendingApprovalRecords.length > 1 && (
                <button
                  type="button"
                  disabled={isBulkApproving}
                  onClick={handleBulkApproveAll}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  {isBulkApproving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  Duyệt tất cả ({pendingApprovalRecords.length})
                </button>
              )}
            </>
          )}
            </>
          )}

          <button
            type="button"
            onClick={() => refetchAttendance()}
            className="p-2 rounded-xl bg-white hover:bg-slate-100 text-slate-500 border border-slate-200 transition-colors"
            title="Làm mới"
          >
            {isRefreshing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          </button>
        </div>

        {/* Content Body */}
        {loading ? (
          <div className="py-16 text-center flex flex-col items-center gap-3">
            <Loader2 className="w-7 h-7 animate-spin text-sky-600" />
            <p className="text-xs font-medium text-slate-400">Đang tải dữ liệu...</p>
          </div>
        ) : isAdmin && activeTab === 'pending' ? (
          pendingApprovalRecords.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <div className="w-12 h-12 bg-emerald-50 rounded-2xl flex items-center justify-center mx-auto text-emerald-600">
                <CheckCircle2 className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-slate-800">
                Không có yêu cầu nào đang chờ phê duyệt
              </p>
              <p className="text-xs text-slate-500">
                Tất cả đơn đăng ký đi muộn, về sớm hoặc nghỉ phép của nhân viên đã được xử lý.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Pending Approval Table */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200/80 text-[11px] font-bold text-slate-500 bg-slate-50/50">
                      <th className="py-3 px-5">Ngày áp dụng</th>
                      <th className="py-3 px-4">Nhân viên</th>
                      <th className="py-3 px-4">Phân loại</th>
                      <th className="py-3 px-4">Thời gian</th>
                      <th className="py-3 px-4 text-right">Buổi / Giờ</th>
                      <th className="py-3 px-4">Lý do</th>
                      <th className="py-3 px-5 text-right">Phê duyệt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {paginatedPending.map((rec) => (
                      <tr key={rec.id} className="hover:bg-amber-50/30 transition-colors">
                        <td className="py-3.5 px-5 font-mono tabular-nums font-bold text-slate-800 whitespace-nowrap">
                          {formatDateVN(rec.date)}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-bold text-slate-900">{rec.user_name}</div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums">{rec.employee_id}</div>
                        </td>
                        <td className="py-3.5 px-4">{renderTypeTag(rec.record_type, rec.is_unexcused, rec.leave_category)}</td>
                        <td className="py-3.5 px-4 text-slate-700 tabular-nums whitespace-nowrap">
                          {rec.record_type === 'leave' && (
                            <span className="font-semibold text-slate-900">
                              {SESSION_TYPE_LABELS[rec.session_type]}
                              {' · '}
                            </span>
                          )}
                          <span>
                            {rec.start_time || '--'} – {rec.end_time || '--'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-bold text-slate-900">{rec.duration_hours}h</div>
                          {rec.record_type === 'leave' && (
                            <div className="text-[11px] text-slate-400">
                              {formatSessionsVietnamese(rec.duration_sessions)}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 max-w-[240px]">
                          <p className="text-slate-600 truncate" title={rec.reason || ''}>
                            {rec.reason || '—'}
                          </p>
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          {processingId === rec.id ? (
                            <Loader2 className="w-4 h-4 animate-spin text-sky-600 ml-auto" />
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleStatusChange(rec, 'approved')}
                                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] inline-flex items-center gap-1"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Duyệt
                              </button>
                              <button
                                type="button"
                                onClick={() => handleStatusChange(rec, 'rejected')}
                                className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 font-bold text-[11px] inline-flex items-center gap-1 transition-colors"
                              >
                                <X className="w-3.5 h-3.5" />
                                Từ chối
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile Pending Approval Cards */}
              <div className="lg:hidden divide-y divide-slate-100">
                {paginatedPending.map((rec) => (
                  <div key={rec.id} className="p-4 space-y-2.5 bg-amber-50/20">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm text-slate-900">{rec.user_name}</div>
                        <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                          {formatDateVN(rec.date)} · {rec.start_time}–{rec.end_time}
                        </div>
                      </div>
                      {renderTypeTag(rec.record_type, rec.is_unexcused, rec.leave_category)}
                    </div>
                    <div className="text-xs text-slate-700 tabular-nums">
                      {rec.record_type === 'leave'
                        ? `${SESSION_TYPE_LABELS[rec.session_type]} · ${formatSessionsVietnamese(rec.duration_sessions)} (${rec.duration_hours}h)`
                        : formatDurationVietnamese(rec.duration_hours)}
                    </div>
                    {rec.reason && <p className="text-xs text-slate-600">{rec.reason}</p>}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={processingId === rec.id}
                        onClick={() => handleStatusChange(rec, 'approved')}
                        className="flex-1 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        Duyệt
                      </button>
                      <button
                        type="button"
                        disabled={processingId === rec.id}
                        onClick={() => handleStatusChange(rec, 'rejected')}
                        className="flex-1 py-2 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center justify-center gap-1"
                      >
                        <X className="w-3.5 h-3.5" />
                        Từ chối
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )
        ) : isAdmin && activeTab === 'watchlist' ? (
          filteredWatchlist.length === 0 ? (
            <div className="py-16 px-6 text-center space-y-3">
              <div className="w-12 h-12 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto text-slate-400">
                <Users className="w-6 h-6" />
              </div>
              <p className="text-sm font-bold text-slate-800">
                Chưa có dữ liệu đi muộn, về sớm hoặc nghỉ ({scopeLabel})
              </p>
              <p className="text-xs text-slate-500">
                Nhấn &ldquo;Ghi nhận mới&rdquo; hoặc chuyển sang chế độ Tháng / Tất cả để xem thêm dữ liệu.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Watchlist Table */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200/80 text-[11px] font-bold text-slate-500 bg-slate-50/50">
                      <th className="py-3 px-5">Nhân viên</th>
                      <th className="py-3 px-4 text-right">Nghỉ phép</th>
                      <th className="py-3 px-4 text-right">Về sớm</th>
                      <th className="py-3 px-4 text-right">Đi muộn</th>
                      <th className="py-3 px-4 text-right">Tổng giờ vắng</th>
                      <th className="py-3 px-4">Mức theo dõi</th>
                      <th className="py-3 px-5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {paginatedWatchlist.map((row, idx) => {
                      const globalRank = pageStartIdx + idx;
                      const rankBadgeCls =
                        globalRank === 0
                          ? 'bg-rose-600 text-white'
                          : globalRank === 1
                          ? 'bg-orange-500 text-white'
                          : 'bg-slate-800 text-white';
                      return (
                      <tr key={row.user_id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                            {globalRank < 3 && row.totalHours > 0 && watchlistSort !== 'alert' && (
                              <span className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums ${rankBadgeCls}`}>
                                #{globalRank + 1}
                              </span>
                            )}
                            <span>{row.user_name}</span>
                            {row.pendingCount > 0 && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 tabular-nums">
                                +{row.pendingCount} chờ duyệt
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums mt-0.5">
                            {row.employee_id}
                            {row.alertReasons.length > 0 && (
                              <span className="font-sans text-rose-600 ml-2">
                                · {row.alertReasons.join(' · ')}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums">
                          <div className={`font-bold ${row.leaveSessions >= 2 ? 'text-rose-700' : 'text-slate-800'}`}>
                            {row.leaveSessions} buổi
                          </div>
                          <div className="text-[11px] text-slate-400">{row.leaveHours}h ({row.leaveCount} lượt)</div>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums">
                          <div className={`font-bold ${row.earlyCount >= 2 ? 'text-orange-700' : 'text-slate-800'}`}>
                            {row.earlyCount} lần
                          </div>
                          <div className="text-[11px] text-slate-400">{row.earlyHours}h</div>
                        </td>
                        <td className="py-3.5 px-4 text-right tabular-nums">
                          <div className={`font-bold ${row.lateCount >= 2 ? 'text-amber-700' : 'text-slate-800'}`}>
                            {row.lateCount} lần
                          </div>
                          <div className="text-[11px] text-slate-400">{row.lateHours}h</div>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-extrabold text-slate-900">
                          {row.totalHours}h
                        </td>
                        <td className="py-3.5 px-4">{renderAlertBadge(row.alertLevel)}</td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedEmployeeId(row.user_id);
                                setActiveTab('logs');
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-[11px] inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Chi tiết
                            </button>
                            <button
                              type="button"
                              onClick={() => openCreateModal('early', row.user_id)}
                              className="px-2.5 py-1.5 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-700 font-semibold text-[11px] inline-flex items-center gap-1"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Ghi nhận
                            </button>
                          </div>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Watchlist Rows */}
              <div className="lg:hidden divide-y divide-slate-100">
                {paginatedWatchlist.map((row, idx) => {
                  const globalRank = pageStartIdx + idx;
                  const rankBadgeCls =
                    globalRank === 0
                      ? 'bg-rose-600 text-white'
                      : globalRank === 1
                      ? 'bg-orange-500 text-white'
                      : 'bg-slate-800 text-white';
                  return (
                  <div key={row.user_id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                          {globalRank < 3 && row.totalHours > 0 && watchlistSort !== 'alert' && (
                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums ${rankBadgeCls}`}>
                              #{globalRank + 1}
                            </span>
                          )}
                          <span>{row.user_name}</span>
                        </div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums">
                          {row.employee_id}
                        </div>
                      </div>
                      {renderAlertBadge(row.alertLevel)}
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs tabular-nums bg-slate-50 rounded-xl p-2.5">
                      <div>
                        <div className="text-[11px] text-slate-400">Nghỉ</div>
                        <div className="font-bold text-slate-900">{row.leaveSessions} buổi ({row.leaveHours}h)</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">Về sớm</div>
                        <div className="font-bold text-slate-900">{row.earlyCount} lần ({row.earlyHours}h)</div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">Đi muộn</div>
                        <div className="font-bold text-slate-900">{row.lateCount} lần ({row.lateHours}h)</div>
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-xs text-slate-500 tabular-nums">
                        Tổng vắng: <strong className="text-slate-900">{row.totalHours}h</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedEmployeeId(row.user_id);
                          setActiveTab('logs');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold"
                      >
                        Xem chi tiết
                      </button>
                    </div>
                  </div>
                  );
                })}
              </div>
            </>
          )
        ) : activeTab === 'ranking' ? (
          <>
            {/* Scoring Rules & Grade Distribution Strip */}
            <div className="px-5 py-3 bg-slate-50/40 border-b border-slate-100 flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 text-[11px]">
              <div className="text-slate-600 leading-relaxed space-y-0.5">
                <div>
                  <strong className="text-slate-900">Quy tắc chấm điểm (thang {MAX_ATTENDANCE_SCORE}đ):</strong>{' '}
                  Nghỉ 2 buổi/tháng <span className="font-bold text-rose-700">-0.5đ</span> (sau đó mỗi lần -0.5đ) · Đi muộn/Về sớm 3 lần/tháng{' '}
                  <span className="font-bold text-orange-700">-1đ</span> (sau đó mỗi lần -1đ) · Nghỉ không phép{' '}
                  <span className="font-bold text-rose-700">-1đ/lần</span>
                </div>
                <div className="tabular-nums">
                  <strong className="text-amber-800">Chú ý quy định phòng:</strong>{' '}
                  <span className="font-bold text-rose-700">&lt;6</span> không tăng,{' '}
                  <span className="font-bold text-sky-700">6–9</span> (4%),{' '}
                  <span className="font-bold text-emerald-700">&gt;9.5</span> (có thể được xét 8%)
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap shrink-0 tabular-nums">
                {(
                  [
                    { g: 'A', label: 'A (>9.5)', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
                    { g: 'B', label: 'B (6–9)', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
                    { g: 'C', label: 'C (<6)', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.g}
                    type="button"
                    onClick={() =>
                      setRankingGradeFilter((prev) => (prev === item.g ? 'all' : item.g))
                    }
                    className={`px-2 py-0.5 rounded-md border font-bold transition-all ${item.cls} ${
                      rankingGradeFilter === item.g ? 'ring-2 ring-offset-1 ring-slate-400' : 'opacity-85 hover:opacity-100'
                    }`}
                  >
                    {item.label}: {gradeCounts[item.g]}
                  </button>
                ))}
              </div>
            </div>

            {filteredScoreboard.length === 0 ? (
              <div className="py-16 px-6 text-center space-y-3">
                <div className="w-12 h-12 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto text-slate-400">
                  <Award className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-slate-800">
                  Không tìm thấy nhân sự phù hợp trong bảng xếp loại ({rankingPeriodLabel})
                </p>
              </div>
            ) : (
              <>
                {/* Desktop Ranking Table */}
                <div className="hidden lg:block overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200/80 text-[11px] font-bold text-slate-500 bg-slate-50/50">
                        <th className="py-3 px-5 w-16">Hạng</th>
                        <th className="py-3 px-4">Nhân viên</th>
                        <th className="py-3 px-4 text-right">Nghỉ phép</th>
                        <th className="py-3 px-4 text-right">Muộn / Sớm</th>
                        <th className="py-3 px-4 text-right">Không xin phép</th>
                        <th className="py-3 px-4">Chi tiết trừ điểm</th>
                        <th className="py-3 px-4 text-right">Điểm (/{MAX_ATTENDANCE_SCORE})</th>
                        <th className="py-3 px-5 text-right">Xếp loại</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {paginatedScoreboard.map((row, idx) => {
                        const globalRank = pageStartIdx + idx;
                        const isSelf = row.user_id === user.id;
                        const scoreColor =
                          row.grade === 'A'
                            ? 'text-emerald-700'
                            : row.grade === 'B'
                            ? 'text-sky-700'
                            : 'text-rose-700';
                        const barColor =
                          row.grade === 'A'
                            ? 'bg-emerald-500'
                            : row.grade === 'B'
                            ? 'bg-sky-500'
                            : 'bg-rose-500';
                        return (
                          <tr
                            key={row.user_id}
                            className={`hover:bg-slate-50/70 transition-colors ${isSelf ? 'bg-sky-50/35' : ''}`}
                          >
                            <td className="py-3.5 px-5 font-mono tabular-nums">
                              <span
                                className={`inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded text-[11px] font-extrabold ${
                                  globalRank === 0
                                    ? 'bg-emerald-600 text-white'
                                    : globalRank === 1
                                    ? 'bg-sky-600 text-white'
                                    : globalRank === 2
                                    ? 'bg-indigo-600 text-white'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                #{globalRank + 1}
                              </span>
                            </td>
                            <td className="py-3.5 px-4">
                              <div className="font-bold text-slate-900">
                                {row.user_name}
                                {isSelf && <span className="text-sky-700 font-semibold"> (Bạn)</span>}
                              </div>
                              <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                                {row.employee_id}
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right tabular-nums">
                              <div className="font-semibold text-slate-800">{row.leaveSessions} buổi</div>
                              <div className="text-[11px] text-slate-400">{row.leaveHours}h</div>
                            </td>
                            <td className="py-3.5 px-4 text-right tabular-nums">
                              <div className="font-semibold text-slate-800">{row.lateEarlyCount} lần</div>
                              <div className="text-[11px] text-slate-400">
                                {row.lateCount} muộn · {row.earlyCount} sớm
                              </div>
                            </td>
                            <td className="py-3.5 px-4 text-right tabular-nums">
                              <span
                                className={`font-bold ${
                                  row.unexcusedCount > 0 ? 'text-rose-700' : 'text-slate-400'
                                }`}
                              >
                                {row.unexcusedCount} lần
                              </span>
                            </td>
                            <td className="py-3.5 px-4 max-w-[240px]">
                              {row.deductionDetails.length > 0 ? (
                                <div className="text-[11px] text-rose-700 font-medium leading-snug">
                                  {row.deductionDetails.join(' · ')}
                                </div>
                              ) : (
                                <span className="text-[11px] text-emerald-700 font-medium">
                                  Đủ công, không bị trừ
                                </span>
                              )}
                            </td>
                            <td className="py-3.5 px-4 text-right tabular-nums">
                              <div className={`font-mono text-sm font-extrabold ${scoreColor}`}>
                                {row.score}
                                <span className="text-[11px] font-medium text-slate-400">/{MAX_ATTENDANCE_SCORE}</span>
                              </div>
                              <div className="w-20 h-1.5 bg-slate-100 rounded-full overflow-hidden ml-auto mt-1">
                                <div
                                  className={`h-full rounded-full ${barColor}`}
                                  style={{ width: `${Math.min(100, Math.max(0, (row.score / MAX_ATTENDANCE_SCORE) * 100))}%` }}
                                />
                              </div>
                            </td>
                            <td className="py-3.5 px-5 text-right whitespace-nowrap">
                              {renderGradeBadge(row.grade)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Ranking Cards */}
                <div className="lg:hidden divide-y divide-slate-100">
                  {paginatedScoreboard.map((row, idx) => {
                    const globalRank = pageStartIdx + idx;
                    const isSelf = row.user_id === user.id;
                    return (
                      <div key={row.user_id} className={`p-4 space-y-2.5 ${isSelf ? 'bg-sky-50/35' : ''}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px] font-extrabold tabular-nums">
                              #{globalRank + 1}
                            </span>
                            <div>
                              <div className="font-bold text-sm text-slate-900">
                                {row.user_name}
                                {isSelf ? ' (Bạn)' : ''}
                              </div>
                              <div className="text-xs text-slate-400 font-mono tabular-nums">{row.employee_id}</div>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-extrabold text-sm text-slate-900 tabular-nums">
                              {row.score}/{MAX_ATTENDANCE_SCORE}
                            </span>
                            {renderGradeBadge(row.grade)}
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-xs tabular-nums bg-slate-50 rounded-xl p-2.5">
                          <div>
                            <div className="text-[11px] text-slate-400">Nghỉ phép</div>
                            <div className="font-bold text-slate-900">{row.leaveSessions} buổi</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400">Muộn/Sớm</div>
                            <div className="font-bold text-slate-900">{row.lateEarlyCount} lần</div>
                          </div>
                          <div>
                            <div className="text-[11px] text-slate-400">Không phép</div>
                            <div className={`font-bold ${row.unexcusedCount > 0 ? 'text-rose-700' : 'text-slate-900'}`}>
                              {row.unexcusedCount} lần
                            </div>
                          </div>
                        </div>

                        {row.deductionDetails.length > 0 && (
                          <div className="text-[11px] font-medium text-rose-700">
                            Trừ điểm: {row.deductionDetails.join(' · ')}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </>
        ) : filteredLogs.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-3">
            <div className="w-12 h-12 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto text-slate-400">
              <CalendarOff className="w-6 h-6" />
            </div>
            <p className="text-sm font-bold text-slate-800">Không có bản ghi nào phù hợp</p>
            <p className="text-xs text-slate-500">
              Bạn có thể đăng ký nghỉ phép, đi muộn hoặc về sớm ngay tại đây hoặc trên lịch trang Tăng ca.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop Detailed Logs Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 text-[11px] font-bold text-slate-500 bg-slate-50/50">
                    <th className="py-3 px-5">Ngày</th>
                    <th className="py-3 px-4">Nhân viên</th>
                    <th className="py-3 px-4">Phân loại</th>
                    <th className="py-3 px-4">Thời gian</th>
                    <th className="py-3 px-4 text-right">Buổi / Giờ</th>
                    <th className="py-3 px-4">Lý do</th>
                    <th className="py-3 px-4">Trạng thái</th>
                    <th className="py-3 px-5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {paginatedLogs.map((rec) => {
                    const isSelf = rec.user_id === user.id;
                    const canModify = isAdmin || (isSelf && rec.status === 'pending');
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-5 font-mono tabular-nums font-bold text-slate-800 whitespace-nowrap">
                          {formatDateVN(rec.date)}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-900">
                            {rec.user_name}
                            {isSelf && <span className="text-sky-700 font-medium"> (Bạn)</span>}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums">{rec.employee_id}</div>
                        </td>
                        <td className="py-3.5 px-4">{renderTypeTag(rec.record_type, rec.is_unexcused, rec.leave_category)}</td>
                        <td className="py-3.5 px-4 text-slate-700 tabular-nums whitespace-nowrap">
                          {rec.record_type === 'leave' && (
                            <span className="font-semibold text-slate-900">
                              {SESSION_TYPE_LABELS[rec.session_type]}
                              {' · '}
                            </span>
                          )}
                          <span>
                            {rec.start_time || '--'} – {rec.end_time || '--'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                          <div className="font-bold text-slate-900">{rec.duration_hours}h</div>
                          {rec.record_type === 'leave' && (
                            <div className="text-[11px] text-slate-400">
                              {formatSessionsVietnamese(rec.duration_sessions)}
                            </div>
                          )}
                        </td>
                        <td className="py-3.5 px-4 max-w-[200px]">
                          <p className="text-slate-600 truncate" title={rec.reason || ''}>
                            {rec.reason || '—'}
                          </p>
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {renderStatusBadge(rec.status, rec.approved_by)}
                        </td>
                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          {processingId === rec.id ? (
                            <Loader2 className="w-4 h-4 animate-spin text-sky-600 ml-auto" />
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              {isAdmin && rec.status === 'pending' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleStatusChange(rec, 'approved')}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px]"
                                  >
                                    Duyệt
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleStatusChange(rec, 'rejected')}
                                    className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 font-semibold text-[11px] transition-colors"
                                  >
                                    Từ chối
                                  </button>
                                </>
                              )}
                              {canModify && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(rec)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-sky-600 hover:bg-sky-50"
                                    title="Chỉnh sửa"
                                  >
                                    <Pencil className="w-4 h-4" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(rec)}
                                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                    title="Xóa"
                                  >
                                    <Trash2 className="w-4 h-4" />
                                  </button>
                                </>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Detailed Logs */}
            <div className="lg:hidden divide-y divide-slate-100">
              {paginatedLogs.map((rec) => {
                const isSelf = rec.user_id === user.id;
                const canModify = isAdmin || (isSelf && rec.status === 'pending');
                return (
                  <div key={rec.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm text-slate-900">
                          {rec.user_name}
                          {isSelf ? ' (Bạn)' : ''}
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums mt-0.5">
                          {formatDateVN(rec.date)} · {rec.start_time}–{rec.end_time}
                        </div>
                      </div>
                      {renderTypeTag(rec.record_type, rec.is_unexcused, rec.leave_category)}
                    </div>
                    <div className="text-xs text-slate-700 flex items-center justify-between gap-2 tabular-nums flex-wrap">
                      <span>
                        {rec.record_type === 'leave'
                          ? `${SESSION_TYPE_LABELS[rec.session_type]} · ${formatSessionsVietnamese(rec.duration_sessions)} (${rec.duration_hours}h)`
                          : formatDurationVietnamese(rec.duration_hours)}
                      </span>
                      {renderStatusBadge(rec.status, rec.approved_by)}
                    </div>
                    {rec.reason && <p className="text-xs text-slate-500">{rec.reason}</p>}
                    <div className="flex items-center justify-between gap-2 pt-1">
                      {isAdmin && rec.status === 'pending' ? (
                        <div className="flex items-center gap-1.5 flex-1">
                          <button
                            type="button"
                            disabled={processingId === rec.id}
                            onClick={() => handleStatusChange(rec, 'approved')}
                            className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold"
                          >
                            Duyệt
                          </button>
                          <button
                            type="button"
                            disabled={processingId === rec.id}
                            onClick={() => handleStatusChange(rec, 'rejected')}
                            className="flex-1 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold"
                          >
                            Từ chối
                          </button>
                        </div>
                      ) : (
                        <span />
                      )}
                      {canModify && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(rec)}
                            className="p-1.5 rounded-lg bg-slate-100 text-slate-600"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(rec)}
                            className="p-1.5 rounded-lg bg-rose-50 text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Bottom Pagination Navigation (10 rows per page) */}
        {!loading && activeTotalItems > PAGE_SIZE && (
          <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-500 tabular-nums">
              Hiển thị{' '}
              <strong className="text-slate-800">
                {pageStartIdx + 1}–{Math.min(pageStartIdx + PAGE_SIZE, activeTotalItems)}
              </strong>{' '}
              / <strong className="text-slate-800">{activeTotalItems}</strong> dòng
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Trước
              </button>

              {(() => {
                const pages: (number | 'ellipsis')[] = [];
                for (let p = 1; p <= totalPages; p++) {
                  if (p === 1 || p === totalPages || Math.abs(p - safePage) <= 1) {
                    pages.push(p);
                  } else if (pages[pages.length - 1] !== 'ellipsis') {
                    pages.push('ellipsis');
                  }
                }
                return pages.map((item, i) =>
                  item === 'ellipsis' ? (
                    <span key={`el-${i}`} className="px-1.5 text-xs text-slate-400">
                      …
                    </span>
                  ) : (
                    <button
                      key={item}
                      type="button"
                      onClick={() => setCurrentPage(item)}
                      className={`min-w-[32px] h-8 px-2 rounded-lg text-xs font-bold tabular-nums border transition-colors ${
                        item === safePage
                          ? isNoel || isTet
                            ? 'bg-red-700 border-red-700 text-white'
                            : 'bg-indigo-600 border-indigo-600 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {item}
                    </button>
                  )
                );
              })()}

              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1"
              >
                Tiếp
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </Card>

      {/* Create / Edit Modal (Portaled to body) */}
      {isModalOpen &&
        createPortal(
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[115] flex items-center justify-center p-4 pt-12 overflow-y-auto animate-fade-in">
            <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[calc(100dvh-4rem)] flex flex-col border border-slate-100 overflow-hidden animate-zoom-in">
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {editingRecord ? 'Chỉnh sửa thông tin' : 'Ghi nhận Đi muộn · Về sớm · Nghỉ'}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Giờ chuẩn tham chiếu: 08:00 – 17:30 (8.5 giờ = 1 ngày công)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleSaveRecord} className="flex-1 overflow-y-auto p-6 space-y-4">
                {/* Record Type Segmented Control */}
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
                  {(
                    [
                      { id: 'early', label: 'Về sớm' },
                      { id: 'late', label: 'Đi muộn' },
                      { id: 'leave', label: 'Đăng ký nghỉ' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => applyTypeDefaults(tab.id)}
                      className={`py-2 px-3 rounded-lg text-xs font-bold transition-all ${
                        modalType === tab.id
                          ? isNoel || isTet
                            ? 'bg-white text-red-700 shadow-sm'
                            : 'bg-white text-indigo-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {isAdmin && (
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Nhân viên</label>
                      <select
                        value={modalTargetUserId}
                        onChange={(e) => setModalTargetUserId(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none"
                      >
                        <option value={user.id}>
                          {user.name} ({user.employeeCode})
                        </option>
                        {employees
                          .filter((e) => e.id !== user.id)
                          .map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.name} ({emp.employee_id})
                            </option>
                          ))}
                      </select>
                    </div>
                  )}

                  <div className={isAdmin ? '' : 'sm:col-span-2'}>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Ngày áp dụng</label>
                    <input
                      type="date"
                      required
                      value={modalDate}
                      onChange={(e) => setModalDate(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none"
                    />
                  </div>
                </div>

                {modalType === 'leave' ? (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5">Phân loại nghỉ</label>
                      <div className="grid grid-cols-2 gap-2">
                        {(
                          [
                            { id: 'annual', label: 'Nghỉ phép', sub: 'Nghỉ phép năm / việc riêng' },
                            { id: 'sick', label: 'Nghỉ ốm', sub: 'Chế độ ốm đau bản thân' },
                            { id: 'child_sick', label: 'Nghỉ chế độ con ốm', sub: 'Chăm sóc con ốm' },
                            { id: 'maternity', label: 'Nghỉ thai sản', sub: 'Chế độ thai sản / khám thai' },
                          ] as const
                        ).map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                              setModalLeaveCategory(cat.id);
                              if (cat.id !== 'annual') setModalIsUnexcused(false);
                            }}
                            className={`p-2.5 rounded-xl border text-left transition-all ${
                              modalLeaveCategory === cat.id
                                ? isNoel || isTet
                                  ? 'border-red-600 bg-red-50/70 text-red-900'
                                  : 'border-indigo-600 bg-indigo-50/70 text-indigo-900'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div className="text-xs font-bold">{cat.label}</div>
                            <div className="text-[10px] text-slate-500 mt-0.5">{cat.sub}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="block text-xs font-bold text-slate-700">Hình thức nghỉ</label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {(
                        [
                          { id: 'full_day', label: 'Cả ngày', sub: '1 buổi · 8.5h' },
                          { id: 'morning', label: 'Buổi sáng', sub: '0.5 buổi · 4h' },
                          { id: 'afternoon', label: 'Buổi chiều', sub: '0.5 buổi · 4.5h' },
                          { id: 'hours', label: 'Theo giờ', sub: 'Tự chọn' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setModalSession(opt.id);
                            if (opt.id === 'full_day') {
                              setModalStartTime('08:00');
                              setModalEndTime('17:30');
                            } else if (opt.id === 'morning') {
                              setModalStartTime('08:00');
                              setModalEndTime('12:00');
                            } else if (opt.id === 'afternoon') {
                              setModalStartTime('13:00');
                              setModalEndTime('17:30');
                            } else {
                              setModalStartTime('08:00');
                              setModalEndTime('10:00');
                            }
                          }}
                          className={`p-2.5 rounded-xl border text-left transition-all ${
                            modalSession === opt.id
                              ? isNoel || isTet
                                ? 'border-red-600 bg-red-50/70 text-red-900'
                                : 'border-indigo-600 bg-indigo-50/70 text-indigo-900'
                              : 'border-slate-200 bg-white text-slate-700'
                          }`}
                        >
                          <div className="text-xs font-bold">{opt.label}</div>
                          <div className="text-[10px] text-slate-500 mt-0.5 tabular-nums">{opt.sub}</div>
                        </button>
                      ))}
                    </div>

                    {modalSession === 'hours' && (
                      <div className="grid grid-cols-2 gap-3 pt-1">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Từ giờ</label>
                          <input
                            type="time"
                            required
                            value={modalStartTime}
                            onChange={(e) => setModalStartTime(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">Đến giờ</label>
                          <input
                            type="time"
                            required
                            value={modalEndTime}
                            onChange={(e) => setModalEndTime(e.target.value)}
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                          />
                        </div>
                      </div>
                    )}

                    {isAdmin && modalLeaveCategory === 'annual' && (
                      <label className="flex items-start gap-2.5 p-3 rounded-xl border border-rose-200/80 bg-rose-50/50 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={modalIsUnexcused}
                          onChange={(e) => setModalIsUnexcused(e.target.checked)}
                          className="mt-0.5 rounded border-rose-300 text-rose-600 focus:ring-rose-500"
                        />
                        <span className="text-xs leading-snug">
                          <span className="font-bold text-rose-800 block">
                            Nghỉ không phép (-1 điểm)
                          </span>
                          <span className="text-[11px] text-rose-700/80">
                            Đánh dấu nếu nhân sự tự ý nghỉ không báo trước để hệ thống trừ 1 điểm vào bảng xếp loại (thang 12).
                          </span>
                        </span>
                      </label>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-bold text-slate-700">
                        {modalType === 'late' ? 'Thời gian đi muộn' : 'Thời gian về sớm'}
                      </label>
                      <div className="flex items-center gap-1.5">
                        {[15, 30, 60, 120].map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() => {
                              if (modalType === 'late') {
                                setModalStartTime('08:00');
                                setModalEndTime(addMinutesToTime('08:00', mins));
                              } else {
                                setModalStartTime(addMinutesToTime('17:30', -mins));
                                setModalEndTime('17:30');
                              }
                            }}
                            className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-sky-50 text-[11px] font-semibold text-slate-700"
                          >
                            {mins < 60 ? `${mins}p` : `${mins / 60}h`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {modalType === 'late' ? 'Giờ vào ca' : 'Giờ về thực tế'}
                        </label>
                        <input
                          type="time"
                          required
                          value={modalStartTime}
                          onChange={(e) => setModalStartTime(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-slate-700 mb-1">
                          {modalType === 'late' ? 'Giờ có mặt thực tế' : 'Giờ tan ca chuẩn'}
                        </label>
                        <input
                          type="time"
                          required
                          value={modalEndTime}
                          onChange={(e) => setModalEndTime(e.target.value)}
                          className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Computed Summary Line */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between text-xs tabular-nums">
                  <span className="text-slate-600 font-medium">Thời lượng ghi nhận</span>
                  <span className="font-extrabold text-slate-900">
                    {formatDurationVietnamese(computedDuration.hours)}
                    {modalType === 'leave' && ` · ${formatSessionsVietnamese(computedDuration.sessions)}`}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Lý do</label>
                  <textarea
                    rows={2}
                    value={modalReason}
                    onChange={(e) => setModalReason(e.target.value)}
                    placeholder="Nhập lý do đi muộn / về sớm / xin nghỉ..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 outline-none focus:bg-white focus:border-sky-400 resize-none"
                  />
                </div>

                {isAdmin ? (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Trạng thái phê duyệt</label>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'approved', label: 'Đã duyệt', cls: 'bg-emerald-50 border-emerald-400 text-emerald-800' },
                          { id: 'pending', label: 'Chờ duyệt', cls: 'bg-amber-50 border-amber-400 text-amber-800' },
                          { id: 'rejected', label: 'Từ chối', cls: 'bg-rose-50 border-rose-400 text-rose-800' },
                        ] as const
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setModalStatus(st.id)}
                          className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all ${
                            modalStatus === st.id
                              ? st.cls
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="px-3 py-2.5 rounded-xl bg-amber-50 border border-amber-200/80 text-[11px] font-medium text-amber-800 flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    Yêu cầu sau khi gửi sẽ ở trạng thái Chờ duyệt cho đến khi Admin phê duyệt.
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    disabled={isSubmitting}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || computedDuration.hours <= 0}
                    className={`px-5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 ${primaryBtnCls}`}
                  >
                    {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                    {editingRecord ? 'Lưu thay đổi' : isAdmin ? 'Xác nhận ghi nhận' : 'Gửi yêu cầu duyệt'}
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* Admin Cleanup Old Data Modal (Portaled to body) */}
      {isAdmin &&
        isCleanupModalOpen &&
        createPortal(
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[120] flex items-center justify-center p-4 pt-12 overflow-y-auto animate-fade-in">
            <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full border border-slate-100 overflow-hidden animate-zoom-in">
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">Dọn dữ liệu đi muộn / nghỉ cũ</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Xóa vĩnh viễn các bản ghi theo năm ngoái hoặc khoảng ngày tự chọn
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsCleanupModalOpen(false)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <div className="space-y-2">
                  <label className="block text-xs font-bold text-slate-700">Chọn phạm vi xóa</label>
                  <div className="grid grid-cols-1 gap-2">
                    {(
                      [
                        {
                          id: 'last_year',
                          title: `Toàn bộ dữ liệu năm ngoái (${lastYear})`,
                          sub: `Từ 01/01/${lastYear} đến 31/12/${lastYear}`,
                        },
                        {
                          id: 'before_this_year',
                          title: `Tất cả dữ liệu trước năm nay (< ${thisYear})`,
                          sub: `Mọi bản ghi trước ngày 01/01/${thisYear}`,
                        },
                        {
                          id: 'custom',
                          title: 'Tự điều chỉnh khoảng thời gian',
                          sub: 'Chọn ngày bắt đầu và ngày kết thúc cụ thể',
                        },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCleanupPreset(opt.id)}
                        className={`p-3 rounded-xl border text-left transition-all ${
                          cleanupPreset === opt.id
                            ? 'bg-rose-50/70 border-rose-400 text-rose-900 ring-1 ring-rose-300'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                        }`}
                      >
                        <div className="text-xs font-bold">{opt.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{opt.sub}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {cleanupPreset === 'custom' && (
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Từ ngày</label>
                      <input
                        type="date"
                        value={cleanupStartDate}
                        onChange={(e) => setCleanupStartDate(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:border-rose-400"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Đến ngày</label>
                      <input
                        type="date"
                        value={cleanupEndDate}
                        onChange={(e) => setCleanupEndDate(e.target.value)}
                        className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:border-rose-400"
                      />
                    </div>
                  </div>
                )}

                <div
                  className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                    cleanupMatchingRecords.length > 0
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="leading-relaxed">
                    {cleanupMatchingRecords.length > 0 ? (
                      <>
                        Tìm thấy <strong className="tabular-nums">{cleanupMatchingRecords.length} bản ghi</strong> phù hợp.
                        Sau khi xóa sẽ không thể khôi phục.
                      </>
                    ) : (
                      'Không có bản ghi nào trong khoảng thời gian đã chọn.'
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={isCleaningUp}
                    onClick={() => setIsCleanupModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={isCleaningUp || cleanupMatchingRecords.length === 0}
                    onClick={handleConfirmCleanup}
                    className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    {isCleaningUp ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                    Xác nhận xóa ({cleanupMatchingRecords.length})
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
