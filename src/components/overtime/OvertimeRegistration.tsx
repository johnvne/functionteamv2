
import React, { useState, useEffect, useMemo, useContext } from 'react';
import { createPortal } from 'react-dom';
import {
  User,
  OvertimeRequest,
  DayConfig,
  Employee,
  DutyGroup,
  DutySchedule,
  AttendanceLeaveCategory,
  AttendanceRecord,
  AttendanceRecordType,
  AttendanceSessionType,
  AttendanceStatus,
} from '../../../types';
import { supabase } from '../../lib/supabase';
import { dutyService, formatLocalDate } from '../../services/dutyService';
import {
  attendanceService,
  ATTENDANCE_STATUS_LABELS,
  calculateAttendanceDuration,
  formatDurationVietnamese,
  formatSessionsVietnamese,
  getAttendanceRecordLabel,
  LEAVE_CATEGORY_LABELS,
  RECORD_TYPE_LABELS,
  SESSION_TYPE_LABELS,
} from '../../services/attendanceService';
import { DutyManager } from './DutyManager';
import { Card } from '../ui/Card';
import * as XLSX from 'xlsx';
import { 
  Clock, Calendar as CalendarIcon, X, 
  Timer, Loader2, ChevronLeft, ChevronRight, ChevronDown, Download, BarChart3, Users, User as UserIcon, Settings, Check, Trash2, RefreshCw,
  Activity, Home, Briefcase, FileText, CalendarRange, UserCheck, Search, Filter,
  FileSpreadsheet, FileDown, CalendarDays, Eye, Trophy, Target, Award, Info, Undo2, ArrowRight, Snowflake, Sparkles, UserPlus, UserRoundPen, ChevronUp, Gift, Send, Save, Edit,
  CalendarOff, LogIn, LogOut, AlertTriangle, CheckCircle2, Plus
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { ThemeContext } from '../../../App';
import { 
  useOvertimeRequestsQuery, 
  useDayConfigsQuery, 
  useEmployeesQuery, 
  useDutyGroupsQuery, 
  useDutyScheduleQuery,
  useAttendanceRecordsQuery
} from '../../hooks/useSupabaseQueries';
import { queryClient, QUERY_KEYS, invalidateQueries } from '../../lib/queryClient';

interface OvertimeRegistrationProps {
  user: User;
}

const getDaysInMonth = (year: number, month: number) => new Date(year, month + 1, 0).getDate();
const getFirstDayOfMonth = (year: number, month: number) => new Date(year, month, 1).getDay();

const timeToNumber = (timeStr: string) => {
  const [h, m] = timeStr.split(':').map(Number);
  return h + m / 60;
};

const getTodayStr = () => formatLocalDate(new Date());

const getDayOfWeek = (dateStr: string) => {
    if (!dateStr) return 1;
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d).getDay();
};

export const OvertimeRegistration: React.FC<OvertimeRegistrationProps> = ({ user }) => {
  const { theme } = useContext(ThemeContext);
  const [activeTab, setActiveTab] = useState<'calendar' | 'personal' | 'stats'>('calendar');
  const [currentDate, setCurrentDate] = useState(new Date());

  const currentYear = currentDate.getFullYear();
  const currentMonth = currentDate.getMonth() + 1;

  const { data: otData, isLoading: otLoading, refetch: refetchRequests } = useOvertimeRequestsQuery(currentYear, currentMonth);
  const requests = otData || [];

  const { data: dayConfigsData, refetch: refetchDayConfigs } = useDayConfigsQuery(currentYear, currentMonth);
  const dayConfigs = dayConfigsData || {};

  const { data: employeesData } = useEmployeesQuery();
  const allEmployees = employeesData || [];

  const { data: groupsData, refetch: refetchDutyGroups } = useDutyGroupsQuery();
  const dutyGroups = groupsData || [];

  const { data: schedData, refetch: refetchDutySchedule } = useDutyScheduleQuery();
  const dutySchedule = schedData || [];

  const { data: attendanceData, refetch: refetchAttendance } = useAttendanceRecordsQuery();
  const attendanceRecords = attendanceData || [];

  const loading = otLoading && requests.length === 0;
  
  // Duty states
  const [isDutyManagerOpen, setIsDutyManagerOpen] = useState(false);
  const [rotationStartDate, setRotationStartDate] = useState<string | null>(null);
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'ot' | 'leave'>('ot');
  const [isConfirmCancelOpen, setIsConfirmCancelOpen] = useState(false); 
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isConfigUpdating, setIsConfigUpdating] = useState(false);
  const [isListExpanded, setIsListExpanded] = useState(false); 
  
  const [selectedDateStr, setSelectedDateStr] = useState('');
  const [targetUserId, setTargetUserId] = useState(user.id);
  const [startTime, setStartTime] = useState('17:30');
  const [endTime, setEndTime] = useState('20:00');
  const [reason, setReason] = useState('');

  // Leave / Late / Early form states inside calendar modal
  const [leaveRecordType, setLeaveRecordType] = useState<AttendanceRecordType>('leave');
  const [leaveCategory, setLeaveCategory] = useState<AttendanceLeaveCategory>('annual');
  const [leaveSessionType, setLeaveSessionType] = useState<AttendanceSessionType>('full_day');
  const [leaveStartTime, setLeaveStartTime] = useState('08:00');
  const [leaveEndTime, setLeaveEndTime] = useState('17:30');
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveIsUnexcused, setLeaveIsUnexcused] = useState(false);
  const [leaveSubmitStatus, setLeaveSubmitStatus] = useState<AttendanceStatus>('approved');
  const [deletingAttId, setDeletingAttId] = useState<string | null>(null);
  const [processingAttId, setProcessingAttId] = useState<string | null>(null);
  
  const [editingRequestId, setEditingRequestId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [empSearchTerm, setEmpSearchTerm] = useState('');

  const [isMultiSelectMode, setIsMultiSelectMode] = useState(false);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [isEmployeeDropdownOpen, setIsEmployeeDropdownOpen] = useState(false);

  const todayStr = getTodayStr();
  const [exportStartDate, setExportStartDate] = useState(todayStr);
  const [exportEndDate, setExportEndDate] = useState(todayStr);
  const [statsViewDate, setStatsViewDate] = useState(todayStr);

  const isAdmin = user.role === 'admin';
  const currentMonthStr = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;
  const isTet = theme === 'tet';
  const isNoel = theme === 'noel';

  const isSelectedDayWorking = useMemo(() => {
    if (!selectedDateStr) return true;
    const dayOfWeek = getDayOfWeek(selectedDateStr);
    return dayConfigs[selectedDateStr] ?? (dayOfWeek !== 0 && dayOfWeek !== 6);
  }, [selectedDateStr, dayConfigs]);

  // Sync rotation start date from localStorage
  useEffect(() => {
    const storedStart = localStorage.getItem('v1_duty_rotation_start_date');
    if (storedStart) {
      setRotationStartDate(storedStart);
    } else {
      setRotationStartDate(null);
    }
  }, [user.id]);

  const isSameDay = (d1: string, d2: string) => {
    if (!d1 || !d2) return false;
    return d1.split('T')[0] === d2.split('T')[0];
  };

  const currentSelectedRequest = useMemo(() => {
    if (!selectedDateStr || !targetUserId) return null;
    return requests.find(r => isSameDay(r.date, selectedDateStr) && r.user_id === targetUserId) || null;
  }, [requests, selectedDateStr, targetUserId]);

  const dayRequestsInModal = useMemo(() => {
    const dayReqs = requests.filter(r => isSameDay(r.date, selectedDateStr));
    const uniqueReqs: OvertimeRequest[] = [];
    const seenUsers = new Set();
    
    dayReqs.forEach(req => {
      if (!seenUsers.has(req.user_id)) {
        seenUsers.add(req.user_id);
        uniqueReqs.push(req);
      }
    });
    return uniqueReqs.sort((a, b) => (a.users?.name || "").localeCompare(b.users?.name || ""));
  }, [requests, selectedDateStr]);

  useEffect(() => {
    if (!selectedDateStr) return;
    
    const matchedEmp = allEmployees.find(e => e.id === targetUserId);
    if (matchedEmp) {
      setEmpSearchTerm(`${matchedEmp.name} • ${matchedEmp.employee_id}`);
    } else if (targetUserId === user.id) {
      setEmpSearchTerm(`${user.name} • ${user.employeeCode || ''}`);
    } else {
      setEmpSearchTerm('');
    }
    
    if (currentSelectedRequest) {
        setStartTime(currentSelectedRequest.start_time);
        setEndTime(currentSelectedRequest.end_time);
        setReason(currentSelectedRequest.reason || '');
        setEditingRequestId(currentSelectedRequest.id);
    } else {
        const dayOfWeek = getDayOfWeek(selectedDateStr);
        const defaultIsWorking = dayOfWeek !== 0 && dayOfWeek !== 6;
        const isWorkingDay = dayConfigs[selectedDateStr] ?? defaultIsWorking;

        if (isWorkingDay) {
            setStartTime(dayOfWeek === 6 ? '14:30' : '17:30');
            setEndTime('20:00');
        } else {
            setStartTime('08:00');
            setEndTime('20:00');
        }
        setReason('');
        setEditingRequestId(null);
    }
  }, [selectedDateStr, targetUserId, currentSelectedRequest, dayConfigs, allEmployees, user]);

  const fetchRequests = async () => {
    await refetchRequests();
  };

  const fetchEmployees = async () => {
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.employees });
  };

  const fetchDutyData = async () => {
    try {
      await Promise.all([
        refetchDutyGroups(),
        refetchDutySchedule()
      ]);
      const storedStart = localStorage.getItem('v1_duty_rotation_start_date');
      setRotationStartDate(storedStart);
    } catch (e) {
      console.error("Error loading duty roster data", e);
    }
  };

  const fetchDayConfigs = async () => {
    await refetchDayConfigs();
  };

  const updateDayWorkingStatus = async (status: boolean) => {
    if (!isAdmin || !selectedDateStr) return;
    setIsConfigUpdating(true);
    try {
      const { error } = await supabase.from('day_configs').upsert({ date: selectedDateStr, is_working_day: status });
      if (error) throw error;
      const targetYear = Number(selectedDateStr.slice(0, 4)) || currentYear;
      queryClient.setQueryData<Record<string, boolean>>(QUERY_KEYS.dayConfigsYear(targetYear), (old) => ({
        ...(old || {}),
        [selectedDateStr]: status,
      }));
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dayConfigsAll });
      setMessage(`Đã lưu: ${status ? 'Ngày đi làm' : 'Ngày nghỉ'}`);
      setTimeout(() => setMessage(null), 1800);
    } catch (err: any) {
      console.error("Day config error:", err);
      setMessage("Lỗi: " + (err.message || "Không rõ nguyên nhân"));
      setTimeout(() => setMessage(null), 2800);
    } finally {
      setIsConfigUpdating(false);
    }
  };

  const calculateHours = (start: string, end: string, dateStr: string) => {
    if (!dateStr || !start || !end) return 0;
    const s = timeToNumber(start);
    const e = timeToNumber(end);
    const diff = e - s;
    if (diff <= 0) return 0;
    
    const dayOfWeek = getDayOfWeek(dateStr);
    const defaultIsWorking = dayOfWeek !== 0 && dayOfWeek !== 6;
    const isWorkDay = dayConfigs[dateStr] ?? defaultIsWorking;
    
    let ded = 0;
    if (diff > 8) ded = 1.0;
    else if (isWorkDay) {
        if (diff > 5) ded = 0.5;
    } else {
        if (diff > 4) ded = 0.5;
    }
    return parseFloat(Math.max(0, diff - ded).toFixed(2));
  };

  const calculatedHours = useMemo(() => calculateHours(startTime, endTime, selectedDateStr), [startTime, endTime, selectedDateStr, dayConfigs]);

  const resolveTargetUserMeta = (uid: string) => {
    const matched = allEmployees.find(e => e.id === uid);
    if (matched) return { employee_id: matched.employee_id, name: matched.name };
    if (uid === user.id) return { employee_id: user.employeeCode || '', name: user.name };
    return { employee_id: '', name: 'Nhân viên' };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMultiSelectMode && calculatedHours <= 0) {
      setMessage(`Giờ làm không hợp lệ (${calculatedHours}h). Vui lòng kiểm tra lại khung giờ.`);
      setTimeout(() => setMessage(null), 2600);
      return;
    }

    setIsSubmitting(true);
    try {
      const targetUserMeta = resolveTargetUserMeta(targetUserId);
      const otQueryKey = QUERY_KEYS.overtime(currentYear, currentMonth);

      if (isMultiSelectMode && selectedDates.length > 1) {
        const toInsert: any[] = [];
        const toUpdate: { id: string; payload: any }[] = [];

        for (const dateItem of selectedDates) {
          const hrs = calculateHours(startTime, endTime, dateItem);
          if (hrs <= 0) continue;

          const existingReq = requests.find(r => isSameDay(r.date, dateItem) && r.user_id === targetUserId);
          const payload = {
            user_id: targetUserId,
            date: dateItem,
            start_time: startTime,
            end_time: endTime,
            total_hours: hrs,
            reason: reason.trim(),
            status: 'approved'
          };

          if (existingReq?.id) {
            toUpdate.push({ id: existingReq.id, payload });
          } else {
            toInsert.push(payload);
          }
        }

        const ops: Promise<any>[] = [];
        if (toInsert.length > 0) {
          ops.push(Promise.resolve(supabase.from('ot_requests').insert(toInsert).select()));
        }
        for (const item of toUpdate) {
          ops.push(Promise.resolve(supabase.from('ot_requests').update(item.payload).eq('id', item.id).select()));
        }

        const results = await Promise.all(ops);
        const firstError = results.find(res => res && res.error);
        if (firstError?.error) {
          throw new Error(firstError.error.message);
        }

        const savedRows: OvertimeRequest[] = results
          .flatMap(res => (Array.isArray(res?.data) ? res.data : []))
          .map((row: any) => ({ ...row, users: targetUserMeta }));

        if (savedRows.length > 0) {
          const savedIdSet = new Set(savedRows.map(r => r.id));
          queryClient.setQueryData<OvertimeRequest[]>(otQueryKey, (old) => [
            ...savedRows,
            ...(old || []).filter(r => !savedIdSet.has(r.id)),
          ]);
        }

        setMessage(`Đăng ký thành công ${selectedDates.length} ngày!`);
        setSelectedDates([]);
        setIsMultiSelectMode(false);
      } else {
        const targetDate = selectedDateStr;
        let finalEditingId = editingRequestId;

        if (!finalEditingId) {
          const { data: dbExistingData } = await supabase
            .from('ot_requests')
            .select('id')
            .eq('user_id', targetUserId)
            .eq('date', targetDate)
            .limit(1);
          finalEditingId = dbExistingData?.[0]?.id || null;
        }

        const payload = {
          user_id: targetUserId,
          date: targetDate,
          start_time: startTime,
          end_time: endTime,
          total_hours: calculatedHours,
          reason: reason.trim(),
          status: 'approved'
        };

        const res = finalEditingId
          ? await supabase.from('ot_requests').update(payload).eq('id', finalEditingId).select().single()
          : await supabase.from('ot_requests').insert([payload]).select().single();

        if (res.error) {
          throw new Error(res.error.message || 'Lỗi database');
        }

        if (res.data) {
          const savedRow: OvertimeRequest = { ...(res.data as any), users: targetUserMeta };
          queryClient.setQueryData<OvertimeRequest[]>(otQueryKey, (old) => {
            const list = old || [];
            const exists = list.some(r => r.id === savedRow.id);
            return exists ? list.map(r => (r.id === savedRow.id ? savedRow : r)) : [savedRow, ...list];
          });
        }

        setMessage(finalEditingId ? 'Cập nhật thành công!' : 'Đăng ký thành công!');
      }

      invalidateQueries.overtime();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
      setTimeout(() => {
        setMessage(null);
        setIsModalOpen(false);
      }, 450);
    } catch (err: any) {
      console.error('Submit error:', err);
      setMessage('Lỗi: ' + (err.message || 'Không rõ nguyên nhân'));
      setTimeout(() => setMessage(null), 2800);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelRequest = async () => {
    if (!editingRequestId) return;
    const deletedId = editingRequestId;
    setIsDeleting(true);
    try {
      const { error } = await supabase.from('ot_requests').delete().eq('id', deletedId);
      if (error) throw error;
      queryClient.setQueryData<OvertimeRequest[]>(QUERY_KEYS.overtime(currentYear, currentMonth), (old) =>
        (old || []).filter(r => r.id !== deletedId)
      );
      invalidateQueries.overtime();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
      setIsConfirmCancelOpen(false);
      setIsModalOpen(false);
    } catch (err: any) {
      setMessage('Lỗi: ' + (err.message || 'Không thể hủy đăng ký.'));
      setTimeout(() => setMessage(null), 2800);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleExportExcelPro = async (mode: 'today' | 'range') => {
    const startFilter = mode === 'today' ? todayStr : exportStartDate;
    const endFilter = mode === 'today' ? todayStr : exportEndDate;

    let dataToExport: OvertimeRequest[] = [];
    if (mode === 'today') {
      dataToExport = requests.filter(r => r.date === todayStr);
    }

    if (dataToExport.length === 0) {
      // Query Supabase directly (paginated) so exports spanning outside the viewed month always have complete data
      const allExportRows: OvertimeRequest[] = [];
      let from = 0;
      const PAGE_SIZE = 1000;
      while (true) {
        const { data, error } = await supabase
          .from('ot_requests')
          .select('*, users(employee_id, name)')
          .gte('date', startFilter)
          .lte('date', endFilter)
          .order('date', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);
        if (error || !data || data.length === 0) break;
        allExportRows.push(...(data as OvertimeRequest[]));
        if (data.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }
      dataToExport = allExportRows;
    }

    if (dataToExport.length === 0) {
      setMessage('Không có dữ liệu trong khoảng ngày này để xuất Excel.');
      setTimeout(() => setMessage(null), 2500);
      return;
    }

    const workbook = XLSX.utils.book_new();
    const wscols = [
      {wch: 6},  {wch: 15}, {wch: 25}, {wch: 12}, {wch: 12}, {wch: 12}, {wch: 40}, {wch: 15}
    ];

    const groupedByDate: Record<string, OvertimeRequest[]> = {};
    dataToExport.forEach(req => {
        if (!groupedByDate[req.date]) groupedByDate[req.date] = [];
        groupedByDate[req.date].push(req);
    });

    const sortedDates = Object.keys(groupedByDate).sort();

    sortedDates.forEach(date => {
        const userMap = new Map();
        groupedByDate[date].forEach(r => userMap.set(r.user_id, r));
        
        const dayRequests = Array.from(userMap.values())
          .sort((a, b) => (a.users?.employee_id || "").localeCompare(b.users?.employee_id || ""));
          
        const formattedData = dayRequests.map((req, idx) => ({
          'STT': idx + 1,
          'Mã nhân viên': req.users?.employee_id || 'N/A',
          'Họ và tên': req.users?.name || 'Ẩn danh',
          'Giờ bắt đầu': req.start_time,
          'Giờ kết thúc': req.end_time,
          'Tổng giờ': req.total_hours,
          'Nội dung công việc': req.reason,
          'Trạng thái': req.status === 'approved' ? 'Đã duyệt' : 'Đang xử lý'
        }));
        const worksheet = XLSX.utils.json_to_sheet(formattedData);
        worksheet['!cols'] = wscols;
        XLSX.utils.book_append_sheet(workbook, worksheet, date);
    });

    const fileName = `Bao_cao_tang_ca_${mode === 'today' ? todayStr : (exportStartDate + '_den_' + exportEndDate)}.xlsx`;
    XLSX.writeFile(workbook, fileName);
  };

  const handleDateClick = (dateStr: string, initialMode: 'ot' | 'leave' = 'ot') => {
    if (isMultiSelectMode) {
      if (selectedDates.includes(dateStr)) {
        setSelectedDates(prev => prev.filter(d => d !== dateStr));
      } else {
        setSelectedDates(prev => [...prev, dateStr]);
      }
    } else {
      setSelectedDateStr(dateStr);
      setTargetUserId(user.id);
      setModalMode(initialMode);
      setLeaveRecordType('leave');
      setLeaveCategory('annual');
      setLeaveSessionType('full_day');
      setLeaveStartTime('08:00');
      setLeaveEndTime('17:30');
      setLeaveReason('');
      setLeaveIsUnexcused(false);
      setLeaveSubmitStatus('approved');
      setIsModalOpen(true);
      setIsListExpanded(false); 
    }
  };

  const calculatedLeaveDuration = useMemo(
    () => calculateAttendanceDuration(leaveRecordType, leaveSessionType, leaveStartTime, leaveEndTime),
    [leaveRecordType, leaveSessionType, leaveStartTime, leaveEndTime]
  );

  const dayAttendanceInModal = useMemo(() => {
    if (!selectedDateStr) return [];
    return attendanceRecords.filter((r) => isSameDay(r.date, selectedDateStr) && (isAdmin || r.user_id === user.id));
  }, [attendanceRecords, selectedDateStr, isAdmin, user.id]);

  const handleLeaveTypeSwitch = (nextType: AttendanceRecordType) => {
    setLeaveRecordType(nextType);
    if (nextType !== 'leave') {
      setLeaveIsUnexcused(false);
    }
    if (nextType === 'leave') {
      setLeaveSessionType('full_day');
      setLeaveStartTime('08:00');
      setLeaveEndTime('17:30');
    } else if (nextType === 'late') {
      setLeaveSessionType('hours');
      setLeaveStartTime('08:00');
      setLeaveEndTime('08:30');
    } else {
      setLeaveSessionType('hours');
      setLeaveStartTime('16:30');
      setLeaveEndTime('17:30');
    }
  };

  const handleLeaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (calculatedLeaveDuration.hours <= 0) {
      setMessage('Thời gian nghỉ/đi muộn/về sớm không hợp lệ.');
      setTimeout(() => setMessage(null), 2500);
      return;
    }

    let reqUserId = user.id;
    let reqUserName = user.name;
    let reqEmpId = user.employeeCode;
    if (isAdmin && targetUserId !== user.id) {
      const emp = allEmployees.find((em) => em.id === targetUserId);
      if (emp) {
        reqUserId = emp.id;
        reqUserName = emp.name;
        reqEmpId = emp.employee_id;
      }
    }

    const datesToRegister =
      isMultiSelectMode && selectedDates.length > 0 ? [...selectedDates].sort() : [selectedDateStr];

    setIsSubmitting(true);
    try {
      const nextStatus: AttendanceStatus = isAdmin ? leaveSubmitStatus : 'pending';
      const effectiveUnexcused =
        leaveRecordType === 'leave' && leaveCategory === 'annual' && isAdmin ? leaveIsUnexcused : false;
      const payloads = datesToRegister.map((d) => ({
        user_id: reqUserId,
        user_name: reqUserName,
        employee_id: reqEmpId,
        date: d,
        record_type: leaveRecordType,
        leave_category: leaveRecordType === 'leave' ? leaveCategory : undefined,
        session_type: leaveRecordType === 'leave' ? leaveSessionType : ('hours' as AttendanceSessionType),
        start_time: calculatedLeaveDuration.start_time,
        end_time: calculatedLeaveDuration.end_time,
        duration_hours: calculatedLeaveDuration.hours,
        duration_sessions: calculatedLeaveDuration.sessions,
        reason: leaveReason.trim(),
        is_unexcused: effectiveUnexcused,
        status: nextStatus,
        approved_by: isAdmin && nextStatus === 'approved' ? user.name : undefined,
      }));

      const created = await attendanceService.createRecords(payloads);
      queryClient.setQueryData<AttendanceRecord[]>(QUERY_KEYS.attendanceAll, (old) => [
        ...created,
        ...(old || []),
      ]);
      invalidateQueries.attendance();
      window.dispatchEvent(new CustomEvent('refresh-counts'));

      const actionLabel =
        leaveRecordType === 'leave' ? LEAVE_CATEGORY_LABELS[leaveCategory] : RECORD_TYPE_LABELS[leaveRecordType];
      setMessage(
        nextStatus === 'pending'
          ? datesToRegister.length > 1
            ? `Đã gửi yêu cầu ${actionLabel} (${datesToRegister.length} ngày), chờ Admin duyệt!`
            : `Đã gửi yêu cầu ${actionLabel}, chờ Admin duyệt!`
          : datesToRegister.length > 1
          ? `Đã đăng ký ${actionLabel} ${datesToRegister.length} ngày!`
          : `Đã đăng ký ${actionLabel} thành công!`
      );
      if (isMultiSelectMode) {
        setSelectedDates([]);
        setIsMultiSelectMode(false);
      }
      setTimeout(() => {
        setMessage(null);
        setIsModalOpen(false);
      }, 500);
    } catch (err: any) {
      setMessage('Lỗi: ' + (err.message || 'Không thể lưu đăng ký.'));
      setTimeout(() => setMessage(null), 2800);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteAttendanceRecord = async (recordId: string) => {
    setDeletingAttId(recordId);
    try {
      await attendanceService.deleteRecord(recordId);
      queryClient.setQueryData<AttendanceRecord[]>(QUERY_KEYS.attendanceAll, (old) =>
        (old || []).filter((r) => r.id !== recordId)
      );
      invalidateQueries.attendance();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
    } catch (err: any) {
      setMessage('Lỗi: ' + (err.message || 'Không thể xóa bản ghi.'));
      setTimeout(() => setMessage(null), 2500);
    } finally {
      setDeletingAttId(null);
    }
  };

  const handleApproveAttendanceRecord = async (rec: AttendanceRecord, status: AttendanceStatus) => {
    if (!isAdmin) return;
    setProcessingAttId(rec.id);
    try {
      const updated = await attendanceService.updateRecord({
        ...rec,
        status,
        approved_by: user.name,
      });
      queryClient.setQueryData<AttendanceRecord[]>(QUERY_KEYS.attendanceAll, (old) =>
        (old || []).map((r) => (r.id === rec.id ? updated : r))
      );
      invalidateQueries.attendance();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
    } catch (err: any) {
      setMessage('Lỗi: ' + (err.message || 'Không thể cập nhật trạng thái duyệt.'));
      setTimeout(() => setMessage(null), 2500);
    } finally {
      setProcessingAttId(null);
    }
  };

  // Monthly Attendance dataset (for Personal tab)
  const monthlyAttendanceAllRecords = useMemo(() => {
    return attendanceRecords.filter((r) => r.date.startsWith(currentMonthStr));
  }, [attendanceRecords, currentMonthStr]);

  const myMonthlyAttendance = useMemo(() => {
    const mineAll = monthlyAttendanceAllRecords.filter((r) => r.user_id === user.id);
    const mineApproved = mineAll.filter((r) => r.status === 'approved');
    const minePending = mineAll.filter((r) => r.status === 'pending');
    const leaveRecs = mineApproved.filter((r) => r.record_type === 'leave');
    const earlyRecs = mineApproved.filter((r) => r.record_type === 'early');
    const lateRecs = mineApproved.filter((r) => r.record_type === 'late');

    const leaveSessions = Number(leaveRecs.reduce((s, r) => s + r.duration_sessions, 0).toFixed(2));
    const leaveHours = Number(leaveRecs.reduce((s, r) => s + r.duration_hours, 0).toFixed(2));
    const earlyHours = Number(earlyRecs.reduce((s, r) => s + r.duration_hours, 0).toFixed(2));
    const lateHours = Number(lateRecs.reduce((s, r) => s + r.duration_hours, 0).toFixed(2));

    return {
      records: mineAll,
      pendingCount: minePending.length,
      leaveCount: leaveRecs.length,
      leaveSessions,
      leaveHours,
      earlyCount: earlyRecs.length,
      earlyHours,
      lateCount: lateRecs.length,
      lateHours,
      totalHours: Number((leaveHours + earlyHours + lateHours).toFixed(2)),
      totalSessions: Number(mineApproved.reduce((s, r) => s + r.duration_sessions, 0).toFixed(2)),
    };
  }, [monthlyAttendanceAllRecords, user.id]);

  const myStats = useMemo(() => {
    const my = requests.filter(r => r.user_id === user.id && r.date.includes(currentMonthStr));
    const total = my.filter(r => r.status === 'approved').reduce((sum, r) => sum + Number(r.total_hours || 0), 0);
    const trend = Array.from({length: getDaysInMonth(currentDate.getFullYear(), currentDate.getMonth())}, (_, i) => {
        const d = i + 1;
        const dStr = `${currentMonthStr}-${String(d).padStart(2, '0')}`;
        const dayReq = my.find(r => isSameDay(r.date, dStr));
        return { day: d, hours: dayReq?.total_hours || 0 };
    });
    return { total, count: my.length, pending: my.filter(r => r.status === 'pending').length, trend };
  }, [requests, user.id, currentMonthStr, currentDate]);

  const teamMonthlyStats = useMemo(() => {
    const monthlyApproved = requests.filter(r => r.date.includes(currentMonthStr) && r.status === 'approved');
    const uniqueUserIds = new Set(monthlyApproved.map(r => r.user_id));
    const totalHours = monthlyApproved.reduce((sum, r) => sum + Number(r.total_hours || 0), 0);
    return { totalHours, activeMembers: uniqueUserIds.size };
  }, [requests, currentMonthStr]);

  const topRankings = useMemo(() => {
    const employeeMap: Record<string, { name: string; hours: number; count: number }> = {};
    const monthlyApproved = requests.filter(r => r.date.includes(currentMonthStr) && r.status === 'approved');
    monthlyApproved.forEach(req => {
        const id = req.user_id;
        if (!employeeMap[id]) employeeMap[id] = { name: req.users?.name || 'Ẩn danh', hours: 0, count: 0 };
        employeeMap[id].hours = Number((employeeMap[id].hours + Number(req.total_hours || 0)).toFixed(2));
        employeeMap[id].count += 1;
    });
    return Object.values(employeeMap).sort((a, b) => b.hours - a.hours).slice(0, 10);
  }, [requests, currentMonthStr]);

  const targetedRegistrations = useMemo(() => {
    const dayReqs = requests.filter(r => isSameDay(r.date, statsViewDate));
    const uniqueMap = new Map();
    dayReqs.forEach(r => uniqueMap.set(r.user_id, r));
    return Array.from(uniqueMap.values()).sort((a, b) => a.start_time.localeCompare(b.start_time));
  }, [requests, statsViewDate]);

  const myDutyDaysThisMonth = useMemo(() => {
    return dutySchedule.filter(s => {
      if (!s.date.includes(currentMonthStr)) return false;
      const group = dutyGroups.find(g => g.id === s.group_id);
      return group && group.member_ids?.includes(user?.id);
    });
  }, [dutySchedule, dutyGroups, currentMonthStr, user?.id]);

  // Pre-indexed O(1) lookup maps for 60fps calendar rendering
  const requestsByDate = useMemo(() => {
    const map = new Map<string, OvertimeRequest[]>();
    for (const r of requests) {
      const key = r.date ? r.date.split('T')[0] : '';
      if (!key) continue;
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }
    return map;
  }, [requests]);

  const dutyGroupById = useMemo(() => {
    const map = new Map<string, DutyGroup>();
    for (const g of dutyGroups) map.set(g.id, g);
    return map;
  }, [dutyGroups]);

  const dutyByDate = useMemo(() => {
    const map = new Map<string, DutySchedule>();
    for (const s of dutySchedule) {
      if (s.date) map.set(s.date, s);
    }
    return map;
  }, [dutySchedule]);

  const employeeById = useMemo(() => {
    const map = new Map<string, Employee>();
    for (const emp of allEmployees) map.set(emp.id, emp);
    return map;
  }, [allEmployees]);

  const attendanceByDate = useMemo(() => {
    const map = new Map<string, AttendanceRecord[]>();
    for (const r of attendanceRecords) {
      if (r.status === 'rejected') continue;
      const key = r.date ? r.date.split('T')[0] : '';
      if (!key) continue;
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }
    return map;
  }, [attendanceRecords]);

  const selectedDateSet = useMemo(() => new Set(selectedDates), [selectedDates]);

  const renderCalendarDays = () => {
    const days = [];
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();
    const firstDay = getFirstDayOfMonth(year, month);
    const startOffset = firstDay === 0 ? 6 : firstDay - 1; 
    const totalDays = getDaysInMonth(year, month);

    for (let i = 0; i < startOffset; i++) {
        days.push(<div key={`empty-${i}`} className="h-16 md:h-32 bg-slate-50/10 border border-slate-100"></div>);
    }

    for (let d = 1; d <= totalDays; d++) {
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const dayRequestsLocal = requestsByDate.get(dateStr) || [];
        const myRequest = dayRequestsLocal.find(r => r.user_id === user.id);
        const isToday = todayStr === dateStr;
        const isPast = dateStr < todayStr;
        const dayOfWeek = getDayOfWeek(dateStr);
        const isActuallyWorking = dayConfigs[dateStr] ?? (dayOfWeek !== 0 && dayOfWeek !== 6);
        const isSelectedInMulti = selectedDateSet.has(dateStr);

        const dayDutyScheduled = dutyByDate.get(dateStr);
        const dayAssignedGroup = dayDutyScheduled ? dutyGroupById.get(dayDutyScheduled.group_id) || null : null;
        const isMyDutyDay = !!(dayAssignedGroup && dayAssignedGroup.member_ids?.includes(user?.id));
        const dayAttRecords = attendanceByDate.get(dateStr) || [];
        const myAttRecord = dayAttRecords.find((r) => r.user_id === user.id);
        
        days.push(
            <div 
                key={d} 
                onClick={() => handleDateClick(dateStr)}
                className={`h-16 md:h-32 border p-1 md:p-2 relative transition-all cursor-pointer group flex flex-col 
                  ${isToday 
                    ? (isMyDutyDay 
                        ? 'bg-sky-50/80 hover:bg-sky-100/90 ring-2 ring-red-500 border-sky-400 shadow-[0_0_14px_rgba(239,68,68,0.4)] z-10'
                        : 'bg-sky-50/80 hover:bg-sky-100/90 ring-2 ring-sky-500 border-sky-400 shadow-[0_0_14px_rgba(14,165,233,0.45)] z-10'
                      )
                    : (isMyDutyDay ? 'bg-red-50/10 ring-2 ring-red-500 border-red-500 shadow-[0_0_12px_rgba(239,68,68,0.4)] hover:shadow-[0_0_16px_rgba(239,68,68,0.55)] z-10' : 'bg-white hover:bg-slate-50 border-slate-100')
                  } 
                  ${isSelectedInMulti ? 'ring-2 ring-indigo-600 bg-indigo-50/15 border-indigo-200 shadow-md scale-[0.98] z-20' : ''}
                  ${isPast && !isToday ? 'opacity-80' : 'opacity-100'}`}
            >
                <div className="flex justify-between items-start">
                    <div className="flex items-center gap-1.5">
                        <span className={`text-[9px] md:text-[11px] font-bold ${isToday ? 'bg-sky-600 text-white w-3.5 h-3.5 md:w-5 md:h-5 rounded-md flex items-center justify-center shadow-sm' : 'text-slate-500'}`}>
                            {d}
                        </span>
                        {isToday && (
                          <span className="text-[6px] md:text-[8px] font-black px-1.5 py-0.5 rounded bg-sky-100 text-sky-700 uppercase tracking-wider shrink-0">Hôm nay</span>
                        )}
                        {isMultiSelectMode && (
                            <div className={`w-3 h-3 md:w-4.5 md:h-4.5 rounded border flex items-center justify-center transition-colors ${isSelectedInMulti ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-300 bg-white group-hover:border-indigo-400'}`}>
                                {isSelectedInMulti && <Check className="w-2 h-2 md:w-3 md:h-3 stroke-[3px]" />}
                            </div>
                        )}
                    </div>
                    {!isActuallyWorking && (
                      <span className="text-[6px] md:text-[7px] font-black px-1 py-0.5 rounded bg-rose-50 text-rose-500 uppercase">NGÀY NGHỈ</span>
                    )}
                </div>
                
                <div className="flex-1 flex flex-col justify-start gap-0.5 md:gap-1 overflow-hidden mt-0.5">
                    {dayAssignedGroup && (() => {
                      const groupMembers = (dayAssignedGroup.member_ids || [])
                        .map(id => employeeById.get(id))
                        .filter((emp): emp is Employee => Boolean(emp));
                      
                      const getShortName = (fullName: string) => {
                        if (!fullName) return '';
                        const parts = fullName.trim().split(/\s+/);
                        return parts[parts.length - 1];
                      };

                      const shortMemberNames = groupMembers.map(m => m.id === user?.id ? "Bạn" : getShortName(m.name)).join(', ');
                      const fullMemberNames = groupMembers.map(m => m.id === user?.id ? "Bạn" : m.name).join(', ');
                      
                      return (
                        <div className="flex flex-col gap-0.5">
                          {isMyDutyDay ? (
                            <div className="w-fit flex items-center gap-0.5 md:gap-1 bg-red-600 text-white px-1 py-0.5 rounded-md shrink-0 shadow-sm border border-red-500">
                              <Sparkles className="w-1.5 h-1.5 md:w-2 md:h-2 text-white" />
                              <span className="text-[5.5px] md:text-[6.5px] font-black truncate uppercase leading-none">BẠN TRỰC NHẬT</span>
                            </div>
                          ) : (
                            <div className="w-fit flex items-center gap-0.5 md:gap-1 bg-amber-50/15 text-amber-700 border border-amber-500/20 px-1 py-0.5 rounded-md shrink-0">
                              <Sparkles className="w-1.5 h-1.5 md:w-2 md:h-2 text-amber-500" />
                              <span className="text-[5.5px] md:text-[6.5px] font-extrabold truncate uppercase leading-none">{dayAssignedGroup.name}</span>
                            </div>
                          )}
                          {shortMemberNames && (
                            <span 
                              className={`text-[8px] md:text-[10px] font-extrabold truncate leading-tight mt-0.5 max-w-full ${
                                isMyDutyDay ? 'text-red-600 font-extrabold bg-red-500/10 px-1 py-0.5 rounded' : 'text-slate-500'
                              }`} 
                              title={`Thành viên trực nhật: ${fullMemberNames}`}
                            >
                              👥 {shortMemberNames}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                    <div className="flex flex-wrap items-center gap-0.5">
                      {myRequest && (
                        <div className={`w-fit flex items-center gap-0.5 md:gap-1 text-white px-1 py-0.5 rounded-md shrink-0 border border-white/10 ${isTet ? 'bg-red-600' : 'bg-emerald-600'}`}>
                          <UserIcon className="w-1.5 h-1.5 md:w-2 md:h-2" />
                          <span className="text-[6px] md:text-[7px] font-black truncate uppercase leading-none">OT {myRequest.total_hours}h</span>
                        </div>
                      )}
                      {myAttRecord && (
                        <div
                          className={`w-fit flex items-center gap-0.5 px-1 py-0.5 rounded-md shrink-0 ${
                            myAttRecord.status === 'pending'
                              ? 'bg-amber-50 text-amber-800 border border-dashed border-amber-400'
                              : myAttRecord.record_type === 'leave'
                              ? 'bg-rose-600 text-white'
                              : myAttRecord.record_type === 'early'
                              ? 'bg-orange-500 text-white'
                              : 'bg-amber-600 text-white'
                          }`}
                          title={`${getAttendanceRecordLabel(myAttRecord)} (${myAttRecord.duration_hours}h) · ${ATTENDANCE_STATUS_LABELS[myAttRecord.status]}`}
                        >
                          <span className="text-[6px] md:text-[7px] font-black truncate uppercase leading-none">
                            {myAttRecord.record_type === 'leave'
                              ? `Nghỉ ${myAttRecord.duration_sessions}b`
                              : myAttRecord.record_type === 'early'
                              ? `Sớm ${myAttRecord.duration_hours}h`
                              : `Muộn ${myAttRecord.duration_hours}h`}
                            {myAttRecord.status === 'pending' ? ' · chờ' : ''}
                          </span>
                        </div>
                      )}
                      {isAdmin && (() => {
                        const dayPendingAtt = dayAttRecords.filter((r) => r.status === 'pending').length;
                        const dayApprovedAtt = dayAttRecords.filter((r) => r.status === 'approved').length;
                        return (
                          <>
                            {dayPendingAtt > 0 && (
                              <span
                                className="text-[6px] md:text-[7px] font-extrabold px-1 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 leading-none"
                                title={`${dayPendingAtt} đơn nghỉ/muộn/sớm chờ duyệt`}
                              >
                                {dayPendingAtt} chờ duyệt
                              </span>
                            )}
                            {dayApprovedAtt > (myAttRecord && myAttRecord.status === 'approved' ? 1 : 0) && (
                              <span
                                className="text-[6px] md:text-[7px] font-bold px-1 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 leading-none"
                                title={dayAttRecords.map((r) => `${r.user_name}: ${getAttendanceRecordLabel(r)}`).join(', ')}
                              >
                                {dayApprovedAtt} vắng
                              </span>
                            )}
                          </>
                        );
                      })()}
                    </div>
                    <div className="flex flex-wrap gap-0.5 max-h-6 md:max-h-12 overflow-hidden">
                      {dayRequestsLocal.length > (myRequest ? 1 : 0) && (
                        <div className="flex -space-x-1 overflow-hidden">
                          {dayRequestsLocal.filter(r => r.user_id !== user.id).slice(0, 3).map((req, idx) => (
                            <div key={idx} className="w-3 h-3 md:w-4.5 md:h-4.5 rounded-md bg-slate-100 text-slate-500 border border-white ring-1 ring-slate-200 flex items-center justify-center shrink-0 shadow-sm" title={req.users?.name}>
                               <span className="text-[5px] md:text-[7px] font-black uppercase leading-none">{req.users?.name?.charAt(0)}</span>
                            </div>
                          ))}
                          {dayRequestsLocal.length > 4 && (
                            <div className="w-3 h-3 md:w-4.5 md:h-4.5 rounded-md bg-slate-800 text-white flex items-center justify-center shrink-0 border border-white z-10 shadow-sm">
                               <span className="text-[4px] md:text-[6px] font-black">{dayRequestsLocal.length - 4}+</span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                </div>
            </div>
        );
    }
    return days;
  };

  return (
    <div className="space-y-6 h-full flex flex-col animate-fade-in max-w-[1200px] mx-auto w-full px-4 md:px-0 pb-20">
        {/* HEADER */}
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 glass-card p-5 md:p-6 rounded-[1.5rem] vibrant-shadow">
            <div className="flex items-center gap-4">
                <div className={`p-4 rounded-2xl shadow-lg text-white transform hover:rotate-3 transition-transform ${isTet ? 'bg-red-600' : 'bg-indigo-600'}`}>
                    <Clock className="w-6 h-6" />
                </div>
                <div>
                    <h2 className="text-xl md:text-2xl font-extrabold text-slate-900 tracking-tight leading-none uppercase">
                        Tăng ca
                        {isTet && <Sparkles className="inline ml-2 w-5 h-5 text-orange-500 animate-pulse" />}
                    </h2>
                    <div className="text-[10px] font-bold text-slate-500 uppercase tracking-widest mt-1.5 flex items-center gap-2">
                       <div className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse"></div>
                       {requests.length} bản ghi được tải
                    </div>
                </div>
            </div>
            <div className="flex bg-slate-100/50 p-1 rounded-xl border border-slate-200 w-full lg:w-auto">
                {['calendar', 'personal', 'stats'].map(t => (
                    <button key={t} onClick={() => setActiveTab(t as any)} className={`flex-1 lg:flex-none px-5 py-2 rounded-lg text-[10px] font-bold transition-all uppercase tracking-widest ${activeTab === t ? (isTet ? 'bg-red-600 text-white shadow-md' : 'bg-white text-indigo-700 shadow-sm') : 'text-slate-500 hover:text-slate-900'}`}>
                        {t === 'calendar' ? 'Lịch' : t === 'personal' ? 'Cá nhân' : 'Thống kê'}
                    </button>
                ))}
            </div>
        </div>

        <div className="flex-1 min-h-0">
            {activeTab === 'calendar' && (
                <div className="rounded-[2rem] overflow-hidden bg-white border border-slate-200 shadow-sm">
                    <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between p-5 md:p-6 bg-white border-b border-slate-100 gap-4">
                        <div className="flex items-center justify-between md:justify-start gap-2 sm:gap-3 flex-wrap">
                            <button onClick={() => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth()-1, 1))} className="p-2 hover:bg-slate-100 rounded-xl text-slate-400 hover:text-indigo-600 transition-all"><ChevronLeft className="w-6 h-6"/></button>
                            <button onClick={() => fetchRequests()} className="p-2 hover:bg-slate-100 rounded-xl text-slate-400 hover:text-indigo-600 transition-all" title="Làm mới"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
                            <h3 className="text-base md:text-xl font-extrabold text-slate-900 italic min-w-[125px] text-center">Tháng {currentDate.getMonth()+1} / {currentDate.getFullYear()}</h3>
                            <button onClick={() => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth()+1, 1))} className="p-2 hover:bg-slate-100 rounded-xl text-slate-400 hover:text-indigo-600 transition-all"><ChevronRight className="w-6 h-6"/></button>
                            <select
                                aria-label="Chọn năm"
                                value={currentDate.getFullYear()}
                                onChange={(e) => setCurrentDate(new Date(Number(e.target.value), currentDate.getMonth(), 1))}
                                className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-extrabold text-slate-700 outline-none focus:border-indigo-500 cursor-pointer"
                            >
                                {[2025, 2026, 2027, 2028].map(y => (
                                    <option key={y} value={y}>{y}</option>
                                ))}
                            </select>
                            <button
                                type="button"
                                onClick={() => setCurrentDate(new Date())}
                                className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] font-bold text-slate-600 transition-colors"
                            >
                                Hôm nay
                            </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            {isAdmin && (
                                <button
                                    onClick={() => setIsDutyManagerOpen(true)}
                                    className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all bg-amber-500 hover:bg-amber-600 text-white inline-flex items-center justify-center gap-1.5 shadow-sm active:scale-95 whitespace-nowrap shrink-0"
                                >
                                    <Sparkles className="w-3.5 h-3.5" />
                                    Trực nhật
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={() => handleDateClick(todayStr, 'leave')}
                                className="px-3.5 py-2 rounded-xl text-xs font-bold transition-all bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                            >
                                <CalendarOff className="w-3.5 h-3.5" />
                                Đăng ký nghỉ / Về sớm
                            </button>

                            <button
                                onClick={() => {
                                    setIsMultiSelectMode(!isMultiSelectMode);
                                    setSelectedDates([]);
                                }}
                                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all inline-flex items-center justify-center gap-1.5 border shadow-sm whitespace-nowrap shrink-0 ${isMultiSelectMode ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-200 hover:border-indigo-400'}`}
                            >
                                <CalendarDays className="w-3.5 h-3.5" />
                                {isMultiSelectMode ? 'Hủy chọn nhiều ngày' : 'Chọn nhiều ngày'}
                            </button>

                            {isMultiSelectMode && (
                                <button
                                    disabled={selectedDates.length === 0}
                                    onClick={() => {
                                        if (selectedDates.length > 0) {
                                            setSelectedDateStr(selectedDates[0]);
                                            setTargetUserId(user.id);
                                            setModalMode('ot');
                                            setIsModalOpen(true);
                                            setIsListExpanded(false);
                                        }
                                    }}
                                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold shadow-sm transition-all inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                                >
                                    <Check className="w-3.5 h-3.5 stroke-[3px]" />
                                    Đăng ký ({selectedDates.length} ngày)
                                </button>
                            )}
                        </div>
                    </div>

                    {/* BANNER TRỰC NHẬT HÔM NAY & LỊCH TRỰC NHẬT CỦA BẠN */}
                    {(() => {
                        const todayScheduleItem = dutySchedule.find(s => s.date === todayStr);
                        const assignedGroup = todayScheduleItem ? dutyGroups.find(g => g.id === todayScheduleItem.group_id) : null;
                        const groupMembers = assignedGroup 
                            ? allEmployees.filter(emp => assignedGroup.member_ids?.includes(emp.id)).map(e => e.name).join(', ')
                            : '';
                        const isTodayMyDuty = assignedGroup && assignedGroup.member_ids?.includes(user?.id);
                        
                        return (
                            <div className="flex flex-col border-b border-slate-200">
                                {/* Banner Trực Nhật Hôm nay */}
                                <div className={`px-6 py-4.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                                    isTodayMyDuty 
                                        ? 'bg-gradient-to-r from-rose-500/15 via-rose-500/5 to-transparent border-b border-rose-100' 
                                        : 'bg-slate-50/30'
                                }`}>
                                    <div className="flex items-center gap-3">
                                        <div className={`p-2 ml-1 text-white rounded-xl shadow-md rotate-3 transition-transform hover:rotate-0 ${
                                            isTodayMyDuty ? 'bg-red-600 animate-bounce' : 'bg-amber-500'
                                        }`}>
                                            <Sparkles className="w-4 h-4 text-white" />
                                        </div>
                                        <div>
                                            <div className="text-[9px] text-slate-450 font-black uppercase tracking-widest leading-none">
                                                {isTodayMyDuty ? '🔥 HÔM NAY ĐẾN LƯỢT TRỰC NHẬT CỦA BẠN!' : 'Hôm nay trực nhật'}
                                            </div>
                                            <div className="text-sm font-black text-slate-900 mt-1 capitalize leading-tight">
                                                {assignedGroup ? (
                                                    <span className={isTodayMyDuty ? 'text-red-600 font-extrabold' : 'text-amber-650 font-extrabold'}>
                                                        {assignedGroup.name} {isTodayMyDuty && '(Nhóm của bạn)'}
                                                    </span>
                                                ) : (
                                                    <span className="text-slate-400 italic font-semibold">Chưa phân công nhóm trực nhật</span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                    {assignedGroup ? (
                                        <div className="sm:text-right shrink-0">
                                            <p className="text-[9px] font-black text-slate-450 uppercase tracking-widest leading-none mb-1">Thành viên trực</p>
                                            <p className="text-xs font-bold text-slate-600 max-w-[280px] sm:max-w-md truncate">{groupMembers || 'Chưa có thành viên'}</p>
                                        </div>
                                    ) : (
                                        <span className="text-[10px] text-slate-350 font-medium">Bấm vào bất kỳ ngày nào để cấu hình nhanh</span>
                                    )}
                                </div>

                                {/* Banner thông báo các ngày trực nhật của bạn trong tháng */}
                                {myDutyDaysThisMonth.length > 0 && (
                                    <div className="bg-red-500/[0.04] px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-rose-100/50">
                                        <div className="flex items-center gap-3">
                                            <div className="p-1.5 ml-1 bg-red-50 text-red-600 border border-red-100 rounded-xl shadow-sm animate-pulse">
                                                <CalendarDays className="w-4 h-4" />
                                            </div>
                                            <div>
                                                <p className="text-[9px] text-red-500 font-black uppercase tracking-widest leading-none">LỊCH TRỰC CỦA BẠN</p>
                                                <p className="text-xs font-bold text-slate-700 mt-1">
                                                    Tháng {currentDate.getMonth() + 1} này bạn được phân công <span className="text-red-600 font-black underline">{myDutyDaysThisMonth.length} ngày trực nhật</span>:
                                                </p>
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap gap-1.5 max-w-full md:max-w-xl">
                                            {myDutyDaysThisMonth.map(s => {
                                                const dateNum = parseInt(s.date.split('-')[2], 10);
                                                const isSDateToday = s.date === todayStr;
                                                return (
                                                    <span 
                                                        key={s.date} 
                                                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider shadow-sm transition-all border ${
                                                            isSDateToday 
                                                                ? 'bg-red-600 text-white border-red-500 animate-pulse' 
                                                                : 'bg-white text-rose-600 border-rose-200 hover:bg-rose-55'
                                                        }`}
                                                    >
                                                        <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping"></span>
                                                        Ngày {dateNum}
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })()}

                    <div className="grid grid-cols-7 bg-slate-50/50 text-[8px] md:text-[9px] font-bold uppercase text-slate-400 border-b border-slate-100">
                        {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((d, i) => (
                            <div key={d} className={`py-3 md:py-4 text-center tracking-widest ${i >= 5 ? 'text-rose-500' : ''}`}>{d}</div>
                        ))}
                    </div>
                    <div className="grid grid-cols-7 auto-rows-fr bg-slate-100 gap-[1px]">
                        {renderCalendarDays()}
                    </div>
                </div>
            )}

            {activeTab === 'personal' && (
                <div className="space-y-6 animate-page-transition">
                    {/* Month Switcher Bar for Personal View */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white px-5 py-3.5 rounded-2xl border border-slate-200/80">
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                onClick={() => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1, 1))}
                                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
                            >
                                <ChevronLeft className="w-4 h-4" />
                            </button>
                            <span className="text-sm font-extrabold text-slate-900 tabular-nums">
                                Tháng {currentDate.getMonth() + 1} / {currentDate.getFullYear()}
                            </span>
                            <button
                                type="button"
                                onClick={() => setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1))}
                                className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500"
                            >
                                <ChevronRight className="w-4 h-4" />
                            </button>
                        </div>
                        <button
                            type="button"
                            onClick={() => handleDateClick(todayStr, 'leave')}
                            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 inline-flex items-center gap-1.5 transition-colors self-start sm:self-auto"
                        >
                            <CalendarOff className="w-3.5 h-3.5" />
                            Đăng ký nghỉ / Về sớm
                        </button>
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className={`p-5 rounded-2xl shadow-sm text-white relative overflow-hidden ${isNoel || isTet ? 'bg-gradient-to-br from-red-700 to-rose-800' : 'bg-gradient-to-br from-indigo-600 to-purple-800'}`}>
                            <h3 className="text-[11px] font-semibold opacity-80 mb-2">Tổng giờ OT T{currentDate.getMonth()+1}</h3>
                            <div className="flex items-baseline gap-1.5 tabular-nums">
                                <span className="text-3xl font-extrabold leading-none">{myStats.total.toFixed(1)}</span>
                                <span className="text-xs font-semibold opacity-75">giờ · {myStats.count} buổi</span>
                            </div>
                        </div>
                        
                        <Card className="p-5 border border-slate-200/80 bg-white rounded-2xl shadow-sm flex items-center gap-4">
                            <div className="p-3 bg-rose-50 rounded-xl text-rose-600"><CalendarOff className="w-5 h-5"/></div>
                            <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-500">Nghỉ phép T{currentDate.getMonth()+1}</p>
                                <p className="text-xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                                    {myMonthlyAttendance.leaveSessions} <span className="text-xs font-semibold text-slate-500">buổi · {myMonthlyAttendance.leaveHours}h</span>
                                </p>
                            </div>
                        </Card>

                        <Card className="p-5 border border-slate-200/80 bg-white rounded-2xl shadow-sm flex items-center gap-4">
                            <div className="p-3 bg-orange-50 rounded-xl text-orange-600"><LogOut className="w-5 h-5"/></div>
                            <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-500">Về sớm / Đi muộn</p>
                                <p className="text-xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                                    {myMonthlyAttendance.earlyCount + myMonthlyAttendance.lateCount}{' '}
                                    <span className="text-xs font-semibold text-slate-500">
                                        lần · {Number((myMonthlyAttendance.earlyHours + myMonthlyAttendance.lateHours).toFixed(2))}h
                                    </span>
                                </p>
                            </div>
                        </Card>

                        <Card className="p-5 border border-slate-200/80 bg-white rounded-2xl shadow-sm flex items-center gap-4">
                            <div className="p-3 bg-amber-50 rounded-xl text-amber-600"><Timer className="w-5 h-5"/></div>
                            <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-500">Đang chờ duyệt</p>
                                <p className="text-xl font-extrabold text-slate-900 tabular-nums mt-0.5">
                                    {myStats.pending + myMonthlyAttendance.pendingCount}{' '}
                                    <span className="text-xs font-semibold text-slate-500">
                                        ({myMonthlyAttendance.pendingCount} nghỉ/sớm)
                                    </span>
                                </p>
                            </div>
                        </Card>
                    </div>

                    {/* Personal Leave / Early / Late Tracking Table */}
                    <Card noPadding className="rounded-2xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
                        <div className="px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div>
                                <h4 className="text-sm font-extrabold text-slate-900">
                                    Theo dõi Nghỉ · Đi muộn · Về sớm của bạn (Tháng {currentDate.getMonth() + 1}/{currentDate.getFullYear()})
                                </h4>
                                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                                    Đã duyệt: <strong className="text-slate-800">{myMonthlyAttendance.leaveSessions} buổi nghỉ</strong> ({myMonthlyAttendance.leaveHours}h) ·{' '}
                                    <strong className="text-slate-800">{myMonthlyAttendance.earlyCount} lần về sớm</strong> ({myMonthlyAttendance.earlyHours}h) ·{' '}
                                    <strong className="text-slate-800">{myMonthlyAttendance.lateCount} lần đi muộn</strong> ({myMonthlyAttendance.lateHours}h)
                                </p>
                            </div>
                        </div>

                        {myMonthlyAttendance.records.length === 0 ? (
                            <div className="py-10 px-6 text-center text-xs text-slate-500">
                                Tháng {currentDate.getMonth() + 1} bạn chưa có ghi nhận nghỉ, đi muộn hay về sớm nào.
                            </div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left border-collapse">
                                    <thead>
                                        <tr className="border-b border-slate-200/80 text-[11px] font-bold text-slate-500 bg-slate-50/50">
                                            <th className="py-2.5 px-5">Ngày</th>
                                            <th className="py-2.5 px-4">Phân loại</th>
                                            <th className="py-2.5 px-4">Thời gian</th>
                                            <th className="py-2.5 px-4 text-right">Buổi / Giờ</th>
                                            <th className="py-2.5 px-4">Lý do</th>
                                            <th className="py-2.5 px-4">Trạng thái</th>
                                            <th className="py-2.5 px-5 text-right">Hủy</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-slate-100 text-xs">
                                        {myMonthlyAttendance.records.map((rec) => (
                                            <tr key={rec.id} className="hover:bg-slate-50/70">
                                                <td className="py-3 px-5 font-mono tabular-nums font-bold text-slate-800 whitespace-nowrap">
                                                    {rec.date.split('-').reverse().join('/')}
                                                </td>
                                                <td className="py-3 px-4 whitespace-nowrap">
                                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                                                        rec.record_type === 'leave'
                                                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                            : rec.record_type === 'early'
                                                            ? 'bg-orange-50 text-orange-700 border-orange-200'
                                                            : 'bg-amber-50 text-amber-700 border-amber-200'
                                                    }`}>
                                                        {getAttendanceRecordLabel(rec)}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-4 text-slate-700 tabular-nums whitespace-nowrap">
                                                    {rec.record_type === 'leave' ? `${SESSION_TYPE_LABELS[rec.session_type]} · ` : ''}
                                                    {rec.start_time} – {rec.end_time}
                                                </td>
                                                <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap">
                                                    <span className="font-bold text-slate-900">{rec.duration_hours}h</span>
                                                    {rec.record_type === 'leave' && (
                                                        <span className="text-slate-400 ml-1">({rec.duration_sessions}b)</span>
                                                    )}
                                                </td>
                                                <td className="py-3 px-4 text-slate-600 max-w-[200px] truncate" title={rec.reason || ''}>
                                                    {rec.reason || '—'}
                                                </td>
                                                <td className="py-3 px-4 whitespace-nowrap">
                                                    <span
                                                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-bold border ${
                                                            rec.status === 'pending'
                                                                ? 'bg-amber-50 text-amber-700 border-amber-200'
                                                                : rec.status === 'rejected'
                                                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                        }`}
                                                        title={rec.approved_by ? `Xử lý bởi ${rec.approved_by}` : undefined}
                                                    >
                                                        {ATTENDANCE_STATUS_LABELS[rec.status]}
                                                    </span>
                                                </td>
                                                <td className="py-3 px-5 text-right">
                                                    {(isAdmin || rec.status === 'pending') ? (
                                                        <button
                                                            type="button"
                                                            disabled={deletingAttId === rec.id}
                                                            onClick={() => handleDeleteAttendanceRecord(rec.id)}
                                                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                                                            title="Hủy yêu cầu"
                                                        >
                                                            {deletingAttId === rec.id ? (
                                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                            ) : (
                                                                <Trash2 className="w-3.5 h-3.5" />
                                                            )}
                                                        </button>
                                                    ) : (
                                                        <span className="text-[11px] text-slate-300">—</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </Card>

                    <Card className="rounded-2xl p-6 md:p-8 shadow-sm border border-slate-200/80 bg-white">
                        <div className="flex justify-between items-center mb-6">
                            <h4 className="text-base font-extrabold text-slate-900 flex items-center gap-2.5">
                                <Activity className={isNoel || isTet ? 'text-red-700 w-5 h-5' : 'text-indigo-600 w-5 h-5'} />
                                Biểu đồ giờ OT trong tháng
                            </h4>
                        </div>
                        <div className="h-64 md:h-72 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={myStats.trend}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                    <XAxis dataKey="day" axisLine={false} tickLine={false} tick={{fontSize: 9, fontWeight: 700, fill: '#94a3b8'}} dy={10} />
                                    <YAxis axisLine={false} tickLine={false} tick={{fontSize: 9, fontWeight: 700, fill: '#94a3b8'}} />
                                    <Tooltip cursor={{fill: '#f8fafc'}} contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 30px rgba(0,0,0,0.05)' }} />
                                    <Bar dataKey="hours" fill={isNoel || isTet ? "#b91c1c" : "#4f46e5"} radius={[4, 4, 0, 0]} barSize={14} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </Card>
                </div>
            )}

            {activeTab === 'stats' && (
                <div className="space-y-6 animate-page-transition">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                        <Card className="bg-white p-6 border-none shadow-sm rounded-[1.5rem] flex items-center gap-5">
                            <div className={`p-4 ${isTet ? 'bg-red-50 text-red-600' : 'bg-indigo-50 text-indigo-600'} rounded-2xl`}><Users className="w-7 h-7"/></div>
                            <div>
                                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Thành viên OT</p>
                                <p className="text-2xl font-extrabold text-slate-900">{teamMonthlyStats.activeMembers}</p>
                            </div>
                        </Card>
                        <Card className="bg-white p-6 border-none shadow-sm rounded-[1.5rem] flex items-center gap-5">
                            <div className={`p-4 bg-emerald-50 text-emerald-600 rounded-2xl`}><Timer className="w-7 h-7"/></div>
                            <div>
                                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest">Giờ nhóm</p>
                                <p className="text-2xl font-extrabold text-slate-900">{teamMonthlyStats.totalHours.toFixed(1)}h</p>
                            </div>
                        </Card>
                        <Card className={`${isTet ? 'bg-gradient-to-br from-red-600 to-red-800' : 'bg-gradient-to-br from-slate-800 to-slate-900'} text-white p-6 border-none shadow-lg rounded-[1.5rem] flex items-center gap-5`}>
                            <div className="p-4 bg-white/10 rounded-2xl"><Target className="w-7 h-7 text-white"/></div>
                            <div>
                                <p className="text-[10px] font-bold text-white/70 uppercase tracking-widest">Hôm nay</p>
                                <p className="text-2xl font-extrabold text-white">{requests.filter(r => r.date === todayStr).length} NV</p>
                            </div>
                        </Card>
                    </div>

                    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                        <div className="xl:col-span-8 space-y-5">
                            <div className="bg-white rounded-[2rem] p-0 overflow-hidden shadow-sm border border-slate-200">
                                <div className="p-6 bg-slate-50/50 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                                    <h4 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                                        Chi tiết đăng ký
                                        <span className="px-2 py-0.5 bg-indigo-600 text-white text-[9px] rounded-full">
                                            {targetedRegistrations.length} NV
                                        </span>
                                    </h4>
                                    <div className="flex items-center gap-2 bg-white px-3 py-2 rounded-xl border border-slate-200 shadow-sm w-full sm:w-auto">
                                        <CalendarIcon className="w-4 h-4 text-slate-400" />
                                        <input type="date" value={statsViewDate} onChange={(e) => setStatsViewDate(e.target.value)} className="bg-transparent text-xs font-bold outline-none text-slate-900 w-full"/>
                                    </div>
                                </div>
                                <div className="p-5 space-y-3 max-h-[500px] overflow-y-auto no-scrollbar">
                                    {targetedRegistrations.length === 0 ? (
                                        <div className="py-20 text-center flex flex-col items-center gap-3 opacity-40">
                                            <Info className="w-8 h-8 text-slate-400"/>
                                            <p className="font-bold uppercase text-[10px] tracking-widest text-slate-400">Không tìm thấy dữ liệu</p>
                                        </div>
                                    ) : (
                                        targetedRegistrations.map((req, idx) => (
                                            <div key={idx} className="p-4 rounded-2xl bg-white border border-slate-100 hover:border-indigo-100 transition-all flex items-center justify-between gap-4 group hover:shadow-sm">
                                                <div className="flex items-center gap-4">
                                                    <div className="relative shrink-0">
                                                        <div className={`w-12 h-12 text-white rounded-xl flex items-center justify-center font-extrabold text-lg shadow-md ${isTet ? 'bg-red-600' : 'bg-indigo-600'}`}>{req.users?.name?.charAt(0)}</div>
                                                        <div className="absolute -top-1.5 -left-1.5 w-5 h-5 bg-slate-900 text-white text-[8px] font-bold rounded-md flex items-center justify-center border border-white z-10">{idx + 1}</div>
                                                    </div>
                                                    <div className="min-w-0">
                                                        <h5 className="font-extrabold text-slate-900 text-sm tracking-tight uppercase leading-none truncate">{req.users?.name}</h5>
                                                        <div className="flex items-center gap-2 mt-2">
                                                          <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">{req.users?.employee_id}</span>
                                                          <span className="text-[9px] font-bold text-indigo-600 uppercase px-2 py-0.5 bg-indigo-50 rounded-md">{req.start_time}-{req.end_time}</span>
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="text-right shrink-0">
                                                    <div className="flex items-baseline gap-1">
                                                      <span className="text-xl font-extrabold text-slate-900 tabular-nums">{req.total_hours.toFixed(1)}</span>
                                                      <span className="text-[9px] font-bold text-slate-400 uppercase">H</span>
                                                    </div>
                                                </div>
                                            </div>
                                        ))
                                    )}
                                </div>
                            </div>
                        </div>

                        <div className="xl:col-span-4 space-y-6">
                            <Card className="rounded-[2rem] p-0 overflow-hidden shadow-sm border border-slate-200 bg-white">
                                <div className={`p-6 ${isTet ? 'bg-red-600' : 'bg-indigo-600'} text-white relative overflow-hidden`}>
                                    <h4 className="text-base font-extrabold uppercase relative z-10 italic tracking-tight">Xếp hạng</h4>
                                    <p className="text-[9px] font-bold opacity-70 uppercase tracking-widest mt-1 relative z-10">Tháng {currentDate.getMonth()+1}</p>
                                </div>
                                <div className="p-5 space-y-3">
                                    {topRankings.map((emp, idx) => (
                                        <div key={idx} className={`p-3.5 rounded-xl border flex items-center gap-4 transition-all ${idx === 0 ? 'bg-amber-50 border-amber-200' : 'bg-white border-slate-100'}`}>
                                            <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-black text-xs shrink-0 ${idx === 0 ? 'bg-amber-400 text-white' : 'bg-slate-100 text-slate-500'}`}>{idx + 1}</div>
                                            <div className="flex-1 min-w-0">
                                                <h5 className="font-bold text-slate-900 text-xs truncate uppercase tracking-tight">{emp.name}</h5>
                                                <p className="text-[9px] font-bold text-slate-400 uppercase mt-1">{emp.count} buổi</p>
                                            </div>
                                            <div className="text-right">
                                                <span className={`text-base font-extrabold ${idx === 0 ? 'text-amber-600' : 'text-slate-900'} tabular-nums`}>{emp.hours.toFixed(1)}</span>
                                                <span className="text-[9px] font-bold text-slate-400 ml-0.5">h</span>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </Card>

                            {isAdmin && (
                                <div className="bg-slate-900 rounded-[2rem] p-6 shadow-lg space-y-6 text-white border border-slate-800">
                                    <div className="flex items-center gap-4">
                                        <div className="p-3 bg-white/10 rounded-xl"><FileSpreadsheet className="w-6 h-6 text-emerald-400"/></div>
                                        <div>
                                            <h4 className="font-extrabold uppercase text-sm leading-none">Báo cáo Excel</h4>
                                            <p className="text-[9px] font-bold text-white/40 uppercase tracking-widest mt-1.5">Xuất dữ liệu chuẩn</p>
                                        </div>
                                    </div>
                                    <div className="space-y-3">
                                        <button onClick={() => handleExportExcelPro('today')} className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-[10px] uppercase tracking-widest transition-all">XUẤT HÔM NAY</button>
                                        <div className="grid grid-cols-2 gap-3">
                                            <div className="space-y-1.5">
                                              <p className="text-[9px] font-bold text-white/50 uppercase ml-1">Từ ngày</p>
                                              <input type="date" value={exportStartDate} onChange={e => setExportStartDate(e.target.value)} className="w-full bg-white/10 border-none rounded-lg p-2.5 text-[10px] font-bold text-white outline-none"/>
                                            </div>
                                            <div className="space-y-1.5">
                                              <p className="text-[9px] font-bold text-white/50 uppercase ml-1">Đến ngày</p>
                                              <input type="date" value={exportEndDate} onChange={e => setExportEndDate(e.target.value)} className="w-full bg-white/10 border-none rounded-lg p-2.5 text-[10px] font-bold text-white outline-none"/>
                                            </div>
                                        </div>
                                        <button onClick={() => handleExportExcelPro('range')} className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl text-[10px] uppercase tracking-widest transition-all">XUẤT DẢI NGÀY</button>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>

        {/* MODAL ĐĂNG KÝ TĂNG CA & NGHỈ / VỀ SỚM */}
        {isModalOpen && createPortal(
            <div className="fixed inset-0 bg-slate-900/60 z-[115] flex items-end md:items-center justify-center backdrop-blur-md animate-fade-in px-0 md:px-6 pt-12">
                <div className="bg-white rounded-t-[2rem] md:rounded-[2rem] shadow-2xl w-full max-w-xl animate-zoom-in overflow-hidden max-h-[calc(100vh-3.75rem)] flex flex-col border border-slate-200/80">
                    <div className={`${
                        modalMode === 'leave'
                            ? 'bg-gradient-to-r from-[#881337] via-[#9f1239] to-[#be123c]'
                            : isNoel
                            ? 'bg-gradient-to-r from-[#0b2942] via-[#0f4c3a] to-[#991b1b]'
                            : isTet
                            ? 'bg-gradient-to-r from-red-600 to-red-800'
                            : 'bg-gradient-to-r from-indigo-600 to-purple-800'
                    } p-5 flex justify-between items-center text-white shrink-0 shadow-md`}>
                        <div>
                            <h3 className="text-base md:text-lg font-extrabold tracking-tight">
                                {modalMode === 'leave'
                                    ? `Đăng ký Nghỉ / Về sớm${isMultiSelectMode && selectedDates.length > 1 ? ' nhiều ngày' : ''}`
                                    : `Ghi nhận tăng ca${isMultiSelectMode && selectedDates.length > 1 ? ' nhiều ngày' : ''}`}
                            </h3>
                            <p className="text-[11px] font-semibold opacity-85 mt-0.5 tabular-nums">
                                {isMultiSelectMode && selectedDates.length > 1 
                                    ? `${selectedDates.length} ngày đã chọn (${[...selectedDates].sort()[0].split('-').reverse().join('/')} – ${[...selectedDates].sort()[selectedDates.length - 1].split('-').reverse().join('/')})`
                                    : `Ngày ${selectedDateStr.split('-').reverse().join('/')}`}
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => { setIsModalOpen(false); setIsEmployeeDropdownOpen(false); }}
                            className="p-2 hover:bg-white/20 rounded-xl transition-all active:scale-90"
                        >
                            <X className="w-5 h-5"/>
                        </button>
                    </div>

                    {/* 2-MODE SEGMENTED SWITCHER: TĂNG CA vs NGHỈ / VỀ SỚM */}
                    <div className="px-4 md:px-6 py-3 bg-white border-b border-slate-100 shrink-0">
                        <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
                            <button
                                type="button"
                                onClick={() => setModalMode('ot')}
                                className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                                    modalMode === 'ot'
                                        ? 'bg-white text-slate-900 shadow-sm'
                                        : 'text-slate-500 hover:text-slate-800'
                                }`}
                            >
                                <Clock className={`w-3.5 h-3.5 ${modalMode === 'ot' ? 'text-indigo-600' : ''}`} />
                                Đăng ký Tăng ca (OT)
                            </button>
                            <button
                                type="button"
                                onClick={() => setModalMode('leave')}
                                className={`py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                                    modalMode === 'leave'
                                        ? 'bg-white text-rose-700 shadow-sm'
                                        : 'text-slate-500 hover:text-slate-800'
                                }`}
                            >
                                <CalendarOff className={`w-3.5 h-3.5 ${modalMode === 'leave' ? 'text-rose-600' : ''}`} />
                                Đăng ký Nghỉ / Về sớm
                            </button>
                        </div>
                    </div>
                    
                    <div className="p-4 md:p-6 space-y-5 overflow-y-auto no-scrollbar pb-10 bg-slate-50 flex-1 relative">
                        {message && (
                          <div className="absolute inset-0 z-50 flex items-center justify-center bg-white/92 backdrop-blur-sm animate-fade-in">
                            <div className="text-center space-y-3 p-8">
                              <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto shadow-md">
                                <Check className="w-8 h-8 stroke-[3px]" />
                              </div>
                              <h3 className="text-lg font-extrabold text-slate-900 tracking-tight">{message}</h3>
                              <p className="text-xs font-semibold text-slate-500">Đang cập nhật dữ liệu...</p>
                            </div>
                          </div>
                        )}

                        {/* Summary of multi-select dates */}
                        {isMultiSelectMode && selectedDates.length > 1 && (
                            <div className={`p-3.5 rounded-2xl border space-y-2 ${modalMode === 'leave' ? 'bg-rose-50/70 border-rose-100' : 'bg-indigo-50/60 border-indigo-100'}`}>
                                <h4 className={`text-[11px] font-bold ${modalMode === 'leave' ? 'text-rose-700' : 'text-indigo-700'}`}>
                                    Các ngày đã chọn ({selectedDates.length} ngày)
                                </h4>
                                <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto no-scrollbar">
                                    {[...selectedDates].sort().map(d => (
                                        <span key={d} className={`px-2 py-1 bg-white text-[11px] font-bold rounded-lg border tabular-nums leading-none ${modalMode === 'leave' ? 'text-rose-700 border-rose-200' : 'text-indigo-700 border-indigo-200'}`}>
                                            {d.split('-').reverse().join('/')}
                                        </span>
                                    ))}
                                </div>
                            </div>
                        )}

                        {modalMode === 'ot' ? (
                            <>
                                {!isMultiSelectMode && (
                                    <div className="space-y-2.5">
                                        <div className="flex items-center justify-between">
                                            <h4 className="text-xs font-bold text-slate-600">Danh sách OT trong ngày</h4>
                                            {isAdmin && (
                                                <button 
                                                  type="button"
                                                  onClick={() => {
                                                    setTargetUserId(user.id);
                                                    setEditingRequestId(null);
                                                  }}
                                                  className="text-[11px] font-bold text-indigo-600 px-2.5 py-1 bg-indigo-50 rounded-lg hover:bg-indigo-100 transition-colors flex items-center gap-1"
                                                >
                                                  + Thêm mới
                                                </button>
                                            )}
                                        </div>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-32 overflow-y-auto no-scrollbar p-0.5">
                                            {dayRequestsInModal.length === 0 ? (
                                                <div className="col-span-full py-5 text-center bg-white/70 rounded-xl border border-dashed border-slate-200 text-xs font-medium text-slate-400">Chưa có ai đăng ký OT ngày này</div>
                                            ) : (
                                                dayRequestsInModal.map((r) => (
                                                    <div 
                                                        key={r.id} 
                                                        onClick={() => isAdmin && setTargetUserId(r.user_id)}
                                                        className={`flex items-center justify-between p-2.5 bg-white rounded-xl border transition-all group 
                                                            ${isAdmin ? 'cursor-pointer hover:border-indigo-400 active:scale-[0.98]' : ''}
                                                            ${r.user_id === targetUserId ? 'ring-2 ring-indigo-500 border-indigo-200 bg-indigo-50/10' : 'border-slate-200/80'}`}
                                                    >
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <div className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs text-white shrink-0 ${isTet ? 'bg-red-600' : isNoel ? 'bg-[#0f4c3a]' : 'bg-indigo-600'}`}>{r.users?.name?.charAt(0)}</div>
                                                            <div className="min-w-0">
                                                                <p className={`text-xs font-bold truncate leading-tight ${r.user_id === targetUserId ? 'text-indigo-700' : 'text-slate-900'}`}>{r.users?.name}</p>
                                                                {isAdmin && r.user_id === targetUserId && <span className="text-[10px] font-semibold text-indigo-500 flex items-center gap-0.5"><Edit className="w-2.5 h-2.5" /> Đang sửa</span>}
                                                            </div>
                                                        </div>
                                                        <div className={`text-[11px] font-bold font-mono tabular-nums px-2 py-0.5 rounded-md shrink-0 ${r.user_id === targetUserId ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}`}>{r.total_hours}h</div>
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                    </div>
                                )}

                                {isAdmin && !isMultiSelectMode && (
                                    <div className="bg-white p-3.5 rounded-2xl border border-slate-200/80 space-y-3">
                                        <div className="flex items-center gap-2">
                                            <Settings className="w-3.5 h-3.5 text-slate-400" />
                                            <h4 className="text-xs font-bold text-slate-800">Thiết lập ngày công (Admin)</h4>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2.5 relative">
                                            <button 
                                                type="button"
                                                onClick={() => updateDayWorkingStatus(false)} 
                                                className={`py-2.5 rounded-xl border transition-all font-bold text-xs ${ (isSelectedDayWorking === false) ? 'bg-rose-600 text-white border-rose-600' : 'bg-white text-slate-500 border-slate-200 hover:border-rose-300' }`}
                                            >
                                                Ngày nghỉ
                                            </button>
                                            <button 
                                                type="button"
                                                onClick={() => updateDayWorkingStatus(true)} 
                                                className={`py-2.5 rounded-xl border transition-all font-bold text-xs ${ (isSelectedDayWorking === true) ? (isTet ? 'bg-red-600 border-red-600 text-white' : isNoel ? 'bg-[#0f4c3a] border-[#0f4c3a] text-white' : 'bg-indigo-600 border-indigo-600 text-white') : 'bg-white text-slate-500 border-slate-200 hover:border-indigo-300' }`}
                                            >
                                                Ngày đi làm
                                            </button>
                                            {isConfigUpdating && (
                                                <div className="absolute inset-0 bg-white/60 backdrop-blur-[1px] flex items-center justify-center rounded-xl">
                                                    <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {!isMultiSelectMode && (
                                    <div className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between gap-3 ${isSelectedDayWorking ? 'bg-indigo-50/40 border-indigo-100 text-indigo-800' : 'bg-rose-50/40 border-rose-100 text-rose-800'}`}>
                                        <div className="flex items-center gap-2.5 min-w-0">
                                            <Info className="w-4 h-4 shrink-0" />
                                            <p className="text-[11px] font-medium leading-snug">
                                                {isSelectedDayWorking 
                                                    ? "Ngày đi làm: OT sau 17:30 (T2-T6) hoặc 14:30 (T7). >5h trừ 0.5h, >8h trừ 1h."
                                                    : "Ngày nghỉ/Lễ: Tính toàn thời gian. >4h trừ 0.5h, >8h trừ 1h."}
                                            </p>
                                        </div>
                                        <span className={`px-2 py-1 rounded-md text-[10px] font-bold border bg-white whitespace-nowrap shrink-0 ${isSelectedDayWorking ? 'border-indigo-200' : 'border-rose-200'}`}>
                                            {isSelectedDayWorking ? 'OT sau ca' : 'OT cả ngày'}
                                        </span>
                                    </div>
                                )}

                                <form onSubmit={handleSubmit} className="space-y-4">
                                    <div className="bg-white p-4 md:p-5 rounded-2xl border border-slate-200/80 space-y-4">
                                        {isAdmin && (
                                            <div className="space-y-1.5 relative">
                                                <label className="text-xs font-bold text-slate-600">Nhân sự thực hiện</label>
                                                <div className="flex flex-col gap-2 relative">
                                                    <div className="relative">
                                                        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                                                        <input 
                                                            type="text" 
                                                            placeholder="Tìm tên hoặc mã nhân viên..."
                                                            value={empSearchTerm}
                                                            onChange={(e) => {
                                                                setEmpSearchTerm(e.target.value);
                                                                setIsEmployeeDropdownOpen(true);
                                                            }}
                                                            onFocus={() => setIsEmployeeDropdownOpen(true)}
                                                            className="w-full pl-9 pr-14 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:bg-white focus:border-indigo-500 transition-all text-slate-900"
                                                        />
                                                        {empSearchTerm && (
                                                            <button 
                                                                type="button"
                                                                onClick={() => {
                                                                    setEmpSearchTerm('');
                                                                    setIsEmployeeDropdownOpen(true);
                                                                }}
                                                                className="absolute right-9 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-full"
                                                            >
                                                                <X className="w-3 h-3" />
                                                            </button>
                                                        )}
                                                        <button 
                                                            type="button"
                                                            onClick={() => setIsEmployeeDropdownOpen(!isEmployeeDropdownOpen)}
                                                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 hover:bg-slate-100 rounded-lg text-slate-400"
                                                        >
                                                            <ChevronDown className={`w-4 h-4 transition-transform ${isEmployeeDropdownOpen ? 'rotate-180' : ''}`} />
                                                        </button>
                                                    </div>
                                                    
                                                    {isEmployeeDropdownOpen && (
                                                        <div className="absolute top-[100%] left-0 w-full bg-white border border-slate-200 rounded-xl shadow-xl mt-1 z-[150] max-h-52 overflow-y-auto no-scrollbar py-1.5">
                                                            {allEmployees.filter(emp => 
                                                                emp.name.toLowerCase().includes(empSearchTerm.toLowerCase()) || 
                                                                emp.employee_id.toLowerCase().includes(empSearchTerm.toLowerCase())
                                                            ).length === 0 ? (
                                                                <div className="px-4 py-5 text-center text-slate-400 text-xs">Không tìm thấy thành viên</div>
                                                            ) : (
                                                                allEmployees
                                                                    .filter(emp => 
                                                                        emp.name.toLowerCase().includes(empSearchTerm.toLowerCase()) || 
                                                                        emp.employee_id.toLowerCase().includes(empSearchTerm.toLowerCase())
                                                                    )
                                                                    .map(emp => (
                                                                        <button
                                                                            key={emp.id}
                                                                            type="button"
                                                                            onClick={() => {
                                                                                setTargetUserId(emp.id);
                                                                                setEmpSearchTerm(`${emp.name} • ${emp.employee_id}`);
                                                                                setIsEmployeeDropdownOpen(false);
                                                                            }}
                                                                            className={`w-full px-3.5 py-2.5 text-left hover:bg-slate-50 transition-colors flex items-center justify-between border-b border-slate-50 last:border-none
                                                                                ${emp.id === targetUserId ? 'bg-indigo-50/50 text-indigo-700 font-bold' : 'text-slate-700 font-medium'}`}
                                                                        >
                                                                            <div className="flex items-center gap-2.5">
                                                                                <div className="w-6 h-6 rounded bg-slate-100 text-slate-700 flex items-center justify-center text-[11px] font-bold">{emp.name.charAt(0)}</div>
                                                                                <div className="flex flex-col">
                                                                                    <span className="text-xs leading-tight">{emp.name}</span>
                                                                                    <span className="text-[10px] text-slate-400 font-mono">{emp.employee_id}</span>
                                                                                </div>
                                                                            </div>
                                                                            {emp.id === targetUserId && <Check className="w-4 h-4 text-indigo-600" />}
                                                                        </button>
                                                                    ))
                                                            )}
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        )}

                                        <div className="grid grid-cols-2 gap-3">
                                            <div className="space-y-1">
                                                <label className="block text-xs font-bold text-slate-600">Giờ bắt đầu</label>
                                                <input type="time" required value={startTime} onChange={(e) => setStartTime(e.target.value)} className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 outline-none focus:bg-white focus:border-indigo-500 tabular-nums"/>
                                            </div>
                                            <div className="space-y-1">
                                                <label className="block text-xs font-bold text-slate-600">Giờ kết thúc</label>
                                                <input type="time" required value={endTime} onChange={(e) => setEndTime(e.target.value)} className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 outline-none focus:bg-white focus:border-indigo-500 tabular-nums"/>
                                            </div>
                                        </div>

                                        <div className="space-y-2">
                                            <div className="flex justify-between items-center">
                                                <label className="text-xs font-bold text-slate-600">Nội dung công việc (tùy chọn)</label>
                                                <div className={`text-xs font-bold px-2.5 py-1 rounded-lg border flex items-center gap-1.5 tabular-nums ${isTet ? 'bg-red-50 text-red-700 border-red-100' : 'bg-indigo-50 text-indigo-700 border-indigo-100'}`}>
                                                    <Timer className="w-3.5 h-3.5" />
                                                    {isMultiSelectMode && selectedDates.length > 1 ? 'Tính theo ngày thực tế' : `${calculatedHours.toFixed(1)}h thực lĩnh`}
                                                </div>
                                            </div>
                                            <textarea value={reason} onChange={(e) => setReason(e.target.value)} className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs h-20 resize-none outline-none font-medium text-slate-900 focus:bg-white focus:border-indigo-500" placeholder="Mô tả công việc thực hiện..."/>
                                        </div>

                                        <div className="flex gap-2.5 pt-1">
                                            {editingRequestId && !isMultiSelectMode && (isAdmin || targetUserId === user.id) && (
                                                <button type="button" onClick={() => setIsConfirmCancelOpen(true)} className="px-4 py-3 bg-rose-50 text-rose-600 rounded-xl hover:bg-rose-600 hover:text-white transition-all border border-rose-200"><Trash2 className="w-4 h-4"/></button>
                                            )}
                                            <button type="submit" disabled={isSubmitting || (calculatedHours <= 0 && !isMultiSelectMode)} className={`flex-1 py-3 text-white font-bold rounded-xl shadow-sm text-xs active:scale-[0.99] disabled:opacity-50 transition-all ${isNoel ? 'bg-[#0f4c3a] hover:bg-[#0b3b2d]' : isTet ? 'bg-red-600 hover:bg-red-700' : 'bg-indigo-600 hover:bg-indigo-700'}`}>
                                                {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin mx-auto"/> : (editingRequestId && !isMultiSelectMode ? 'Lưu thay đổi tăng ca' : 'Xác nhận đăng ký tăng ca')}
                                            </button>
                                        </div>
                                        {calculatedHours <= 0 && startTime && endTime && startTime >= endTime && !isMultiSelectMode && (
                                            <p className="text-[11px] font-semibold text-rose-600 text-center">Giờ kết thúc phải lớn hơn giờ bắt đầu</p>
                                        )}
                                        {calculatedHours <= 0 && startTime && endTime && startTime < endTime && !isMultiSelectMode && (
                                            <p className="text-[11px] font-semibold text-rose-600 text-center">Sau khi trừ giờ nghỉ, tổng giờ làm phải &gt; 0</p>
                                        )}
                                    </div>
                                </form>
                            </>
                        ) : (
                            /* CHẾ ĐỘ ĐĂNG KÝ NGHỈ / VỀ SỚM / ĐI MUỘN TRÊN LỊCH */
                            <div className="space-y-4">
                                {!isMultiSelectMode && dayAttendanceInModal.length > 0 && (
                                    <div className="space-y-2">
                                        <h4 className="text-xs font-bold text-slate-600">Đã đăng ký nghỉ / về sớm trong ngày ({dayAttendanceInModal.length})</h4>
                                        <div className="space-y-1.5 max-h-44 overflow-y-auto no-scrollbar">
                                            {dayAttendanceInModal.map((rec) => (
                                                <div key={rec.id} className="flex items-center justify-between gap-2 p-2.5 bg-white rounded-xl border border-slate-200/80 text-xs">
                                                    <div className="min-w-0">
                                                        <div className="flex items-center gap-1.5 flex-wrap">
                                                            <span className="font-bold text-slate-900 truncate">{rec.user_name}</span>
                                                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                                                rec.record_type === 'leave'
                                                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                                    : rec.record_type === 'early'
                                                                    ? 'bg-orange-50 text-orange-700 border-orange-200'
                                                                    : 'bg-amber-50 text-amber-700 border-amber-200'
                                                            }`}>
                                                                {getAttendanceRecordLabel(rec)}
                                                            </span>
                                                            <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                                                                rec.status === 'pending'
                                                                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                                                                    : rec.status === 'rejected'
                                                                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                                    : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                            }`}>
                                                                {ATTENDANCE_STATUS_LABELS[rec.status]}
                                                            </span>
                                                        </div>
                                                        <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                                            {rec.record_type === 'leave' ? `${SESSION_TYPE_LABELS[rec.session_type]} · ` : ''}
                                                            {rec.start_time} – {rec.end_time} ({formatDurationVietnamese(rec.duration_hours)} / {formatSessionsVietnamese(rec.duration_sessions)})
                                                            {rec.reason ? ` · ${rec.reason}` : ''}
                                                        </p>
                                                    </div>
                                                    <div className="flex items-center gap-1 shrink-0">
                                                        {isAdmin && rec.status === 'pending' && (
                                                            <>
                                                                <button
                                                                    type="button"
                                                                    disabled={processingAttId === rec.id}
                                                                    onClick={() => handleApproveAttendanceRecord(rec, 'approved')}
                                                                    className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold"
                                                                >
                                                                    Duyệt
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    disabled={processingAttId === rec.id}
                                                                    onClick={() => handleApproveAttendanceRecord(rec, 'rejected')}
                                                                    className="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 text-[10px] font-bold transition-colors"
                                                                >
                                                                    Từ chối
                                                                </button>
                                                            </>
                                                        )}
                                                        {(isAdmin || (rec.user_id === user.id && rec.status === 'pending')) && (
                                                            <button
                                                                type="button"
                                                                disabled={deletingAttId === rec.id}
                                                                onClick={() => handleDeleteAttendanceRecord(rec.id)}
                                                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                                                                title="Hủy đăng ký"
                                                            >
                                                                {deletingAttId === rec.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                <form onSubmit={handleLeaveSubmit} className="bg-white p-4 md:p-5 rounded-2xl border border-slate-200/80 space-y-4">
                                    {isAdmin && (
                                        <div className="space-y-1.5 relative">
                                            <label className="text-xs font-bold text-slate-600">Nhân sự ghi nhận</label>
                                            <div className="relative">
                                                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                                                <input 
                                                    type="text" 
                                                    placeholder="Tìm tên hoặc mã nhân viên..."
                                                    value={empSearchTerm}
                                                    onChange={(e) => {
                                                        setEmpSearchTerm(e.target.value);
                                                        setIsEmployeeDropdownOpen(true);
                                                    }}
                                                    onFocus={() => setIsEmployeeDropdownOpen(true)}
                                                    className="w-full pl-9 pr-14 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:bg-white focus:border-rose-400 text-slate-900"
                                                />
                                                {empSearchTerm && (
                                                    <button 
                                                        type="button"
                                                        onClick={() => {
                                                            setEmpSearchTerm('');
                                                            setIsEmployeeDropdownOpen(true);
                                                        }}
                                                        className="absolute right-9 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600 rounded-full"
                                                    >
                                                        <X className="w-3 h-3" />
                                                    </button>
                                                )}
                                                <button 
                                                    type="button"
                                                    onClick={() => setIsEmployeeDropdownOpen(!isEmployeeDropdownOpen)}
                                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 hover:bg-slate-100 rounded-lg text-slate-400"
                                                >
                                                    <ChevronDown className={`w-4 h-4 transition-transform ${isEmployeeDropdownOpen ? 'rotate-180' : ''}`} />
                                                </button>
                                                {isEmployeeDropdownOpen && (
                                                    <div className="absolute top-[100%] left-0 w-full bg-white border border-slate-200 rounded-xl shadow-xl mt-1 z-[150] max-h-52 overflow-y-auto no-scrollbar py-1.5">
                                                        {allEmployees
                                                            .filter(emp => 
                                                                emp.name.toLowerCase().includes(empSearchTerm.toLowerCase()) || 
                                                                emp.employee_id.toLowerCase().includes(empSearchTerm.toLowerCase())
                                                            )
                                                            .map(emp => (
                                                                <button
                                                                    key={emp.id}
                                                                    type="button"
                                                                    onClick={() => {
                                                                        setTargetUserId(emp.id);
                                                                        setEmpSearchTerm(`${emp.name} • ${emp.employee_id}`);
                                                                        setIsEmployeeDropdownOpen(false);
                                                                    }}
                                                                    className={`w-full px-3.5 py-2.5 text-left hover:bg-slate-50 transition-colors flex items-center justify-between border-b border-slate-50 last:border-none
                                                                        ${emp.id === targetUserId ? 'bg-rose-50/60 text-rose-700 font-bold' : 'text-slate-700 font-medium'}`}
                                                                >
                                                                    <div className="flex items-center gap-2.5">
                                                                        <div className="w-6 h-6 rounded bg-slate-100 text-slate-700 flex items-center justify-center text-[11px] font-bold">{emp.name.charAt(0)}</div>
                                                                        <div className="flex flex-col">
                                                                            <span className="text-xs leading-tight">{emp.name}</span>
                                                                            <span className="text-[10px] text-slate-400 font-mono">{emp.employee_id}</span>
                                                                        </div>
                                                                    </div>
                                                                    {emp.id === targetUserId && <Check className="w-4 h-4 text-rose-600" />}
                                                                </button>
                                                            ))}
                                                    </div>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* 3-WAY TYPE SELECTOR */}
                                    <div className="space-y-1.5">
                                        <label className="text-xs font-bold text-slate-600">Hình thức ghi nhận</label>
                                        <div className="grid grid-cols-3 gap-2">
                                            {([
                                                { id: 'leave', label: 'Đăng ký nghỉ', icon: CalendarOff, activeClass: 'bg-rose-600 text-white border-rose-600' },
                                                { id: 'early', label: 'Về sớm', icon: LogOut, activeClass: 'bg-orange-600 text-white border-orange-600' },
                                                { id: 'late', label: 'Đi muộn', icon: LogIn, activeClass: 'bg-amber-600 text-white border-amber-600' },
                                            ] as const).map((item) => {
                                                const Icon = item.icon;
                                                const active = leaveRecordType === item.id;
                                                return (
                                                    <button
                                                        key={item.id}
                                                        type="button"
                                                        onClick={() => handleLeaveTypeSwitch(item.id)}
                                                        className={`py-2.5 px-2 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                                                            active ? item.activeClass : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                                        }`}
                                                    >
                                                        <Icon className="w-3.5 h-3.5" />
                                                        {item.label}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {leaveRecordType === 'leave' ? (
                                        <div className="space-y-3">
                                            <div className="space-y-2">
                                                <label className="text-xs font-bold text-slate-600">Phân loại nghỉ</label>
                                                <div className="grid grid-cols-2 gap-2">
                                                    {([
                                                        { id: 'annual', label: 'Nghỉ phép', sub: 'Phép năm / việc riêng' },
                                                        { id: 'sick', label: 'Nghỉ ốm', sub: 'Chế độ ốm đau' },
                                                        { id: 'child_sick', label: 'Nghỉ chế độ con ốm', sub: 'Chăm sóc con ốm' },
                                                        { id: 'maternity', label: 'Nghỉ thai sản', sub: 'Thai sản / khám thai' },
                                                    ] as const).map((cat) => (
                                                        <button
                                                            key={cat.id}
                                                            type="button"
                                                            onClick={() => {
                                                                setLeaveCategory(cat.id);
                                                                if (cat.id !== 'annual') setLeaveIsUnexcused(false);
                                                            }}
                                                            className={`p-2.5 rounded-xl border text-left transition-all ${
                                                                leaveCategory === cat.id
                                                                    ? 'bg-rose-50 border-rose-400 text-rose-900 ring-1 ring-rose-300'
                                                                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                                                            }`}
                                                        >
                                                            <div className="text-xs font-bold">{cat.label}</div>
                                                            <div className="text-[11px] text-slate-500 mt-0.5">{cat.sub}</div>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>

                                            <div className="space-y-2">
                                                <label className="text-xs font-bold text-slate-600">Thời lượng nghỉ</label>
                                                <div className="grid grid-cols-2 gap-2">
                                                    {([
                                                        { id: 'full_day', label: 'Cả ngày', sub: '1 buổi · 8.5h', start: '08:00', end: '17:30' },
                                                        { id: 'morning', label: 'Buổi sáng', sub: '0.5 buổi · 4h', start: '08:00', end: '12:00' },
                                                        { id: 'afternoon', label: 'Buổi chiều', sub: '0.5 buổi · 4.5h', start: '13:00', end: '17:30' },
                                                        { id: 'hours', label: 'Nghỉ theo giờ', sub: 'Tự chọn khung giờ', start: '14:00', end: '16:00' },
                                                    ] as const).map((opt) => (
                                                        <button
                                                            key={opt.id}
                                                            type="button"
                                                            onClick={() => {
                                                                setLeaveSessionType(opt.id);
                                                                setLeaveStartTime(opt.start);
                                                                setLeaveEndTime(opt.end);
                                                            }}
                                                            className={`p-2.5 rounded-xl border text-left transition-all ${
                                                                leaveSessionType === opt.id
                                                                    ? 'bg-rose-50 border-rose-400 text-rose-900 ring-1 ring-rose-300'
                                                                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                                                            }`}
                                                        >
                                                            <div className="text-xs font-bold">{opt.label}</div>
                                                            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">{opt.sub}</div>
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-2">
                                            <label className="text-xs font-bold text-slate-600">Chọn nhanh thời lượng</label>
                                            <div className="grid grid-cols-4 gap-2">
                                                {([
                                                    { label: '15 phút', start: leaveRecordType === 'late' ? '08:00' : '17:15', end: leaveRecordType === 'late' ? '08:15' : '17:30' },
                                                    { label: '30 phút', start: leaveRecordType === 'late' ? '08:00' : '17:00', end: leaveRecordType === 'late' ? '08:30' : '17:30' },
                                                    { label: '1 tiếng', start: leaveRecordType === 'late' ? '08:00' : '16:30', end: leaveRecordType === 'late' ? '09:00' : '17:30' },
                                                    { label: '2 tiếng', start: leaveRecordType === 'late' ? '08:00' : '15:30', end: leaveRecordType === 'late' ? '10:00' : '17:30' },
                                                ]).map((preset) => (
                                                    <button
                                                        key={preset.label}
                                                        type="button"
                                                        onClick={() => {
                                                            setLeaveStartTime(preset.start);
                                                            setLeaveEndTime(preset.end);
                                                        }}
                                                        className={`py-2 rounded-xl border text-xs font-bold transition-all tabular-nums ${
                                                            leaveStartTime === preset.start && leaveEndTime === preset.end
                                                                ? 'bg-slate-900 text-white border-slate-900'
                                                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-white'
                                                        }`}
                                                    >
                                                        {preset.label}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {(leaveRecordType !== 'leave' || leaveSessionType === 'hours') && (
                                        <div className="grid grid-cols-2 gap-3">
                                            <div className="space-y-1">
                                                <label className="block text-xs font-bold text-slate-600">
                                                    {leaveRecordType === 'late' ? 'Giờ vào quy định' : 'Từ giờ'}
                                                </label>
                                                <input
                                                    type="time"
                                                    required
                                                    value={leaveStartTime}
                                                    onChange={(e) => setLeaveStartTime(e.target.value)}
                                                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 outline-none focus:bg-white focus:border-rose-400 tabular-nums"
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <label className="block text-xs font-bold text-slate-600">
                                                    {leaveRecordType === 'late' ? 'Giờ thực tế đến' : 'Đến giờ'}
                                                </label>
                                                <input
                                                    type="time"
                                                    required
                                                    value={leaveEndTime}
                                                    onChange={(e) => setLeaveEndTime(e.target.value)}
                                                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-900 outline-none focus:bg-white focus:border-rose-400 tabular-nums"
                                                />
                                            </div>
                                        </div>
                                    )}

                                    {/* CALCULATED SUMMARY */}
                                    <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs">
                                        <span className="text-slate-600 font-semibold">Quy đổi tự động</span>
                                        <span className="font-extrabold text-slate-900 font-mono tabular-nums">
                                            {formatDurationVietnamese(calculatedLeaveDuration.hours)} · {formatSessionsVietnamese(calculatedLeaveDuration.sessions)}
                                        </span>
                                    </div>

                                    {isAdmin && leaveRecordType === 'leave' && leaveCategory === 'annual' && (
                                        <label
                                            className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors ${
                                                leaveIsUnexcused
                                                    ? 'bg-red-50 border-red-300 text-red-900'
                                                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100/70'
                                            }`}
                                        >
                                            <input
                                                type="checkbox"
                                                checked={leaveIsUnexcused}
                                                onChange={(e) => setLeaveIsUnexcused(e.target.checked)}
                                                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-red-600 focus:ring-red-500"
                                            />
                                            <div className="text-xs leading-snug">
                                                <div className="font-bold">Nghỉ không phép (-1 điểm)</div>
                                                <div className="text-[11px] text-slate-500 mt-0.5">
                                                    Áp dụng trừ 1 điểm trực tiếp vào bảng xếp loại A/B/C (thang 12).
                                                </div>
                                            </div>
                                        </label>
                                    )}

                                    <div className="space-y-1.5">
                                        <label className="text-xs font-bold text-slate-600">Lý do (việc gia đình, khám bệnh, kẹt xe...)</label>
                                        <textarea
                                            value={leaveReason}
                                            onChange={(e) => setLeaveReason(e.target.value)}
                                            className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs h-20 resize-none outline-none font-medium text-slate-900 focus:bg-white focus:border-rose-400"
                                            placeholder="Nhập ngắn gọn lý do xin nghỉ / về sớm / đi muộn..."
                                        />
                                    </div>

                                    {isAdmin ? (
                                        <div className="space-y-1.5">
                                            <label className="text-xs font-bold text-slate-600">Trạng thái phê duyệt</label>
                                            <div className="grid grid-cols-2 gap-2">
                                                <button
                                                    type="button"
                                                    onClick={() => setLeaveSubmitStatus('approved')}
                                                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                                                        leaveSubmitStatus === 'approved'
                                                            ? 'bg-emerald-50 border-emerald-400 text-emerald-800 ring-1 ring-emerald-300'
                                                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-white'
                                                    }`}
                                                >
                                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                                    Phê duyệt luôn
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => setLeaveSubmitStatus('pending')}
                                                    className={`py-2.5 px-3 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                                                        leaveSubmitStatus === 'pending'
                                                            ? 'bg-amber-50 border-amber-400 text-amber-800 ring-1 ring-amber-300'
                                                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-white'
                                                    }`}
                                                >
                                                    <Clock className="w-3.5 h-3.5" />
                                                    Chờ phê duyệt
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200/80 text-[11px] font-medium text-amber-800 flex items-center gap-2">
                                            <Clock className="w-3.5 h-3.5 shrink-0" />
                                            Yêu cầu sẽ được gửi tới Admin để phê duyệt trước khi tính vào bảng công tháng.
                                        </div>
                                    )}

                                    <button
                                        type="submit"
                                        disabled={isSubmitting || calculatedLeaveDuration.hours <= 0}
                                        className={`w-full py-3 text-white font-bold rounded-xl shadow-sm text-xs transition-all active:scale-[0.99] disabled:opacity-50 ${
                                            isAdmin && leaveSubmitStatus === 'approved'
                                                ? 'bg-emerald-600 hover:bg-emerald-700'
                                                : 'bg-rose-600 hover:bg-rose-700'
                                        }`}
                                    >
                                        {isSubmitting ? (
                                            <Loader2 className="w-4 h-4 animate-spin mx-auto" />
                                        ) : (
                                            `${
                                                isAdmin
                                                    ? leaveSubmitStatus === 'approved'
                                                        ? 'Phê duyệt luôn'
                                                        : 'Lưu chờ duyệt'
                                                    : 'Gửi duyệt'
                                            } ${
                                                leaveRecordType === 'leave'
                                                    ? LEAVE_CATEGORY_LABELS[leaveCategory]
                                                    : RECORD_TYPE_LABELS[leaveRecordType]
                                            }${isMultiSelectMode && selectedDates.length > 1 ? ` (${selectedDates.length} ngày)` : ''}`
                                        )}
                                    </button>
                                </form>
                            </div>
                        )}
                    </div>
                </div>
            </div>,
            document.body
        )}

        {/* CONFIRMATION DELETE */}
        {isConfirmCancelOpen && createPortal(
            <div className="fixed inset-0 bg-slate-900/80 z-[125] flex items-center justify-center p-6 pt-12 backdrop-blur-md animate-fade-in">
                <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-sm overflow-hidden animate-zoom-in p-8 text-center border border-slate-200">
                    <div className="w-16 h-16 bg-rose-50 text-rose-600 mx-auto mb-5 rounded-2xl flex items-center justify-center"><Trash2 className="w-7 h-7" /></div>
                    <h3 className="text-lg font-extrabold text-slate-900 mb-2">Xóa đăng ký tăng ca?</h3>
                    <p className="text-xs text-slate-500 font-medium mb-7 px-2 leading-relaxed">Dữ liệu tăng ca của ngày này sẽ bị xóa vĩnh viễn khỏi hệ thống.</p>
                    <div className="flex flex-col gap-2.5">
                        <button type="button" onClick={handleCancelRequest} disabled={isDeleting} className="w-full py-3.5 bg-rose-600 hover:bg-rose-700 text-white font-bold rounded-xl text-xs shadow-sm active:scale-95 transition-all">
                            {isDeleting ? 'Đang xóa...' : 'Xác nhận xóa'}
                        </button>
                        <button type="button" onClick={() => setIsConfirmCancelOpen(false)} className="w-full py-3.5 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold rounded-xl text-xs active:scale-95 transition-all">Quay lại</button>
                    </div>
                </div>
            </div>,
            document.body
        )}

        <DutyManager
            isOpen={isDutyManagerOpen}
            onClose={() => setIsDutyManagerOpen(false)}
            allEmployees={allEmployees}
            dayConfigs={dayConfigs}
            onScheduleUpdated={fetchDutyData}
        />

        <div className="flex justify-center gap-16 py-12 opacity-10 select-none pointer-events-none">
           {isTet ? Array.from({length: 4}).map((_, i) => <Gift key={i} className="w-12 h-12 text-yellow-600" />) : Array.from({length: 4}).map((_, i) => <Snowflake key={i} className="w-12 h-12 text-blue-600" />)}
        </div>
    </div>
  );
};
