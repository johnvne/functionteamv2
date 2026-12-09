import { supabase } from '../lib/supabase';
import {
  AttendanceGrade,
  AttendanceLeaveCategory,
  AttendanceRecord,
  AttendanceRecordType,
  AttendanceSessionType,
  AttendanceStatus,
  Employee,
} from '../../types';

export const ATTENDANCE_ROW_PREFIX = '__att_rec__';
const UNEXCUSED_REASON_TAG = '[KXP]';
const LEAVE_CATEGORY_TAGS: Record<Exclude<AttendanceLeaveCategory, 'annual'>, string> = {
  sick: '[OM]',
  child_sick: '[CON_OM]',
  maternity: '[THAI_SAN]',
};
const ATTENDANCE_TABLE = 'attendance_records';
const LEGACY_TABLE = 'duty_groups';
const LOCAL_CACHE_KEY = 'v1_attendance_records_cache';

export const STANDARD_WORK_START = '08:00';
export const STANDARD_WORK_END = '17:30';
export const HOURS_PER_DAY = 8.5;

export const MAX_ATTENDANCE_SCORE = 12;
export const LEAVE_PENALTY_THRESHOLD_SESSIONS = 2; // Đạt từ 2 buổi/tháng bắt đầu trừ
export const PENALTY_LEAVE_STEP = 0.5; // Đạt 2 buổi -0.5đ, sau đó mỗi lần -0.5đ
export const LATE_EARLY_PENALTY_THRESHOLD = 3; // Đạt từ 3 lần/tháng bắt đầu trừ
export const PENALTY_LATE_EARLY_STEP = 1; // Đạt 3 lần -1đ, sau đó mỗi lần -1đ
export const PENALTY_UNEXCUSED_LEAVE = 1; // Nghỉ không phép mỗi lần -1đ

export const RECORD_TYPE_LABELS: Record<AttendanceRecordType, string> = {
  leave: 'Nghỉ phép / Chế độ',
  early: 'Về sớm',
  late: 'Đi muộn',
};

export const LEAVE_CATEGORY_LABELS: Record<AttendanceLeaveCategory, string> = {
  annual: 'Nghỉ phép',
  sick: 'Nghỉ ốm',
  child_sick: 'Nghỉ chế độ con ốm',
  maternity: 'Nghỉ thai sản',
};

export const getAttendanceRecordLabel = (
  record: Pick<AttendanceRecord, 'record_type' | 'leave_category' | 'is_unexcused'>
): string => {
  if (record.record_type === 'leave') {
    if (record.is_unexcused) return 'Nghỉ không phép';
    return LEAVE_CATEGORY_LABELS[record.leave_category || 'annual'];
  }
  return RECORD_TYPE_LABELS[record.record_type];
};

export const SESSION_TYPE_LABELS: Record<AttendanceSessionType, string> = {
  full_day: 'Cả ngày',
  morning: 'Buổi sáng',
  afternoon: 'Buổi chiều',
  hours: 'Theo giờ',
};

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  pending: 'Chờ duyệt',
  approved: 'Đã duyệt',
  rejected: 'Từ chối',
};

export const timeStrToMinutes = (timeStr?: string): number => {
  if (!timeStr || !timeStr.includes(':')) return 0;
  const [h, m] = timeStr.split(':').map(Number);
  if (isNaN(h) || isNaN(m)) return 0;
  return h * 60 + m;
};

export const calculateAttendanceDuration = (
  recordType: AttendanceRecordType,
  sessionType: AttendanceSessionType,
  startTime?: string,
  endTime?: string
): { hours: number; sessions: number; start_time: string; end_time: string } => {
  if (recordType === 'leave') {
    if (sessionType === 'full_day') {
      return { hours: 8.5, sessions: 1, start_time: '08:00', end_time: '17:30' };
    }
    if (sessionType === 'morning') {
      return { hours: 4, sessions: 0.5, start_time: '08:00', end_time: '12:00' };
    }
    if (sessionType === 'afternoon') {
      return { hours: 4.5, sessions: 0.5, start_time: '13:00', end_time: '17:30' };
    }
    const s = timeStrToMinutes(startTime || '08:00');
    const e = timeStrToMinutes(endTime || '10:00');
    let diffMins = Math.max(0, e - s);
    // Trừ 1 tiếng nghỉ trưa (12:00 - 13:00) nếu khoảng nghỉ vắt qua giờ trưa
    const lunchStart = 12 * 60;
    const lunchEnd = 13 * 60;
    if (s < lunchEnd && e > lunchStart) {
      const overlap = Math.min(e, lunchEnd) - Math.max(s, lunchStart);
      diffMins = Math.max(0, diffMins - overlap);
    }
    const hours = Number((diffMins / 60).toFixed(2));
    const sessions = Number((hours / HOURS_PER_DAY).toFixed(2));
    return {
      hours,
      sessions,
      start_time: startTime || '08:00',
      end_time: endTime || '10:00',
    };
  }

  if (recordType === 'late') {
    const start = startTime || STANDARD_WORK_START;
    const end = endTime || '08:30';
    const diffMins = Math.max(0, timeStrToMinutes(end) - timeStrToMinutes(start));
    const hours = Number((diffMins / 60).toFixed(2));
    const sessions = Number((hours / HOURS_PER_DAY).toFixed(2));
    return { hours, sessions, start_time: start, end_time: end };
  }

  // early leave
  const start = startTime || '16:30';
  const end = endTime || STANDARD_WORK_END;
  const diffMins = Math.max(0, timeStrToMinutes(end) - timeStrToMinutes(start));
  const hours = Number((diffMins / 60).toFixed(2));
  const sessions = Number((hours / HOURS_PER_DAY).toFixed(2));
  return { hours, sessions, start_time: start, end_time: end };
};

export const formatDurationVietnamese = (hours: number): string => {
  const safe = Number(hours) || 0;
  if (safe === 0) return '0 giờ';
  if (safe < 1) {
    return `${Math.round(safe * 60)} phút`;
  }
  const rounded = Number(safe.toFixed(2));
  return `${rounded} giờ`;
};

export const formatSessionsVietnamese = (sessions: number): string => {
  const rounded = Number((Number(sessions) || 0).toFixed(2));
  return `${rounded} buổi`;
};

const generateRecordId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `att_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
};

const isMissingTableError = (error: any): boolean => {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
};

const getLocalCache = (): AttendanceRecord[] => {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveLocalCache = (items: AttendanceRecord[]) => {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
};

const parseReasonMeta = (
  raw: string,
  explicitCategory?: unknown,
  explicitUnexcused?: unknown
): {
  cleanReason: string;
  leaveCategory: AttendanceLeaveCategory;
  isUnexcused: boolean;
} => {
  let rest = raw.trim();
  let isUnexcused = Boolean(explicitUnexcused);
  let leaveCategory: AttendanceLeaveCategory =
    explicitCategory === 'sick' ||
    explicitCategory === 'child_sick' ||
    explicitCategory === 'maternity' ||
    explicitCategory === 'annual'
      ? explicitCategory
      : 'annual';

  // Peel any combination of leading metadata tags safely
  let matched = true;
  while (matched) {
    matched = false;
    if (rest.startsWith(UNEXCUSED_REASON_TAG)) {
      isUnexcused = true;
      rest = rest.slice(UNEXCUSED_REASON_TAG.length).trim();
      matched = true;
    } else if (rest.startsWith(LEAVE_CATEGORY_TAGS.child_sick)) {
      leaveCategory = 'child_sick';
      rest = rest.slice(LEAVE_CATEGORY_TAGS.child_sick.length).trim();
      matched = true;
    } else if (rest.startsWith(LEAVE_CATEGORY_TAGS.maternity)) {
      leaveCategory = 'maternity';
      rest = rest.slice(LEAVE_CATEGORY_TAGS.maternity.length).trim();
      matched = true;
    } else if (rest.startsWith(LEAVE_CATEGORY_TAGS.sick)) {
      leaveCategory = 'sick';
      rest = rest.slice(LEAVE_CATEGORY_TAGS.sick.length).trim();
      matched = true;
    }
  }

  return { cleanReason: rest, leaveCategory, isUnexcused };
};

const normalizeRow = (row: any): AttendanceRecord => {
  const rawReason = String(row.reason || '');
  const recordType = (row.record_type || 'leave') as AttendanceRecordType;
  const { cleanReason, leaveCategory, isUnexcused } = parseReasonMeta(
    rawReason,
    row.leave_category,
    row.is_unexcused
  );

  return {
    id: String(row.id),
    user_id: String(row.user_id || ''),
    user_name: String(row.user_name || ''),
    employee_id: String(row.employee_id || ''),
    date: String(row.date || '').split('T')[0],
    record_type: recordType,
    leave_category: recordType === 'leave' ? leaveCategory : undefined,
    session_type: (row.session_type || 'hours') as AttendanceSessionType,
    start_time: row.start_time || undefined,
    end_time: row.end_time || undefined,
    duration_hours: Number(row.duration_hours) || 0,
    duration_sessions: Number(row.duration_sessions) || 0,
    reason: cleanReason,
    is_unexcused: isUnexcused,
    status: (row.status || 'approved') as AttendanceStatus,
    created_at: String(row.created_at || new Date().toISOString()),
    approved_by: row.approved_by || undefined,
  };
};

const toDbPayload = (item: AttendanceRecord) => {
  const cleanReason = (item.reason || '')
    .replace(/^(?:\[(?:KXP|OM|CON_OM|THAI_SAN)\]\s*)+/i, '')
    .trim();

  const tags: string[] = [];
  if (item.record_type === 'leave') {
    if (item.is_unexcused) {
      tags.push(UNEXCUSED_REASON_TAG);
    }
    const cat = item.leave_category || 'annual';
    if (cat !== 'annual') {
      tags.push(LEAVE_CATEGORY_TAGS[cat]);
    }
  }

  const encodedReason =
    tags.length > 0
      ? `${tags.join(' ')}${cleanReason ? ` ${cleanReason}` : ''}`
      : cleanReason || null;

  return {
    id: item.id,
    user_id: item.user_id,
    user_name: item.user_name,
    employee_id: item.employee_id,
    date: item.date,
    record_type: item.record_type,
    session_type: item.session_type,
    start_time: item.start_time || null,
    end_time: item.end_time || null,
    duration_hours: Number(item.duration_hours) || 0,
    duration_sessions: Number(item.duration_sessions) || 0,
    reason: encodedReason,
    status: item.status,
    created_at: item.created_at,
    approved_by: item.approved_by || null,
  };
};

const parseLegacyRow = (row: any): AttendanceRecord | null => {
  try {
    let rawJson = '';
    if (Array.isArray(row.member_ids) && row.member_ids.length > 0) {
      rawJson = row.member_ids[0];
    } else if (typeof row.member_ids === 'string') {
      const arr = JSON.parse(row.member_ids);
      if (Array.isArray(arr) && arr.length > 0) rawJson = arr[0];
    }
    if (!rawJson) return null;
    const obj = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    if (!obj || !obj.id) return null;
    return normalizeRow(obj);
  } catch (e) {
    console.error('[attendanceService] Error parsing legacy row:', e);
    return null;
  }
};

const fetchLegacyRecords = async (): Promise<AttendanceRecord[]> => {
  const { data, error } = await supabase
    .from(LEGACY_TABLE)
    .select('*')
    .like('id', `${ATTENDANCE_ROW_PREFIX}%`);

  if (error) throw error;

  const parsed: AttendanceRecord[] = [];
  if (data && data.length > 0) {
    for (const row of data) {
      const item = parseLegacyRow(row);
      if (item) parsed.push(item);
    }
  }
  return parsed;
};

let legacyMigrationDone = false;

const migrateLegacyIfAny = async (existingInNewTable: AttendanceRecord[]): Promise<AttendanceRecord[]> => {
  if (legacyMigrationDone) return existingInNewTable;
  legacyMigrationDone = true;

  try {
    const { data: legacyData, error: legacyErr } = await supabase
      .from(LEGACY_TABLE)
      .select('*')
      .like('id', `${ATTENDANCE_ROW_PREFIX}%`);

    if (legacyErr || !legacyData || legacyData.length === 0) return existingInNewTable;

    const legacyRecords: AttendanceRecord[] = [];
    const legacyIds: string[] = [];
    for (const row of legacyData) {
      legacyIds.push(row.id);
      const parsed = parseLegacyRow(row);
      if (parsed) legacyRecords.push(parsed);
    }

    if (legacyRecords.length === 0) return existingInNewTable;

    const existingIds = new Set(existingInNewTable.map((r) => r.id));
    const missing = legacyRecords.filter((r) => !existingIds.has(r.id));

    if (missing.length > 0) {
      const { error: upsertErr } = await supabase
        .from(ATTENDANCE_TABLE)
        .upsert(missing.map(toDbPayload));
      if (upsertErr) return existingInNewTable;
    }

    await supabase.from(LEGACY_TABLE).delete().in('id', legacyIds);
    return [...missing, ...existingInNewTable];
  } catch {
    return existingInNewTable;
  }
};

export interface EmployeeAttendanceSummary {
  user_id: string;
  user_name: string;
  employee_id: string;
  leaveCount: number;
  leaveSessions: number;
  leaveHours: number;
  earlyCount: number;
  earlyHours: number;
  lateCount: number;
  lateHours: number;
  totalEvents: number;
  totalHours: number;
  totalSessions: number;
  pendingCount: number;
  alertLevel: 'high' | 'medium' | 'normal';
  alertReasons: string[];
  records: AttendanceRecord[];
}

export const buildEmployeeAttendanceSummary = (
  records: AttendanceRecord[],
  employees: Employee[] = [],
  includeZeroEmployees = false
): EmployeeAttendanceSummary[] => {
  const map = new Map<string, EmployeeAttendanceSummary>();

  if (includeZeroEmployees) {
    employees.forEach((emp) => {
      map.set(emp.id, {
        user_id: emp.id,
        user_name: emp.name,
        employee_id: emp.employee_id,
        leaveCount: 0,
        leaveSessions: 0,
        leaveHours: 0,
        earlyCount: 0,
        earlyHours: 0,
        lateCount: 0,
        lateHours: 0,
        totalEvents: 0,
        totalHours: 0,
        totalSessions: 0,
        pendingCount: 0,
        alertLevel: 'normal',
        alertReasons: [],
        records: [],
      });
    });
  }

  records.forEach((rec) => {
    if (rec.status === 'rejected') return;

    let entry = map.get(rec.user_id);
    if (!entry) {
      const matchedEmp = employees.find((e) => e.id === rec.user_id);
      entry = {
        user_id: rec.user_id,
        user_name: rec.user_name || matchedEmp?.name || 'Nhân viên',
        employee_id: rec.employee_id || matchedEmp?.employee_id || '',
        leaveCount: 0,
        leaveSessions: 0,
        leaveHours: 0,
        earlyCount: 0,
        earlyHours: 0,
        lateCount: 0,
        lateHours: 0,
        totalEvents: 0,
        totalHours: 0,
        totalSessions: 0,
        pendingCount: 0,
        alertLevel: 'normal',
        alertReasons: [],
        records: [],
      };
      map.set(rec.user_id, entry);
    }

    entry.records.push(rec);
    if (rec.status === 'pending') {
      entry.pendingCount += 1;
      return;
    }

    entry.totalEvents += 1;
    entry.totalHours = Number((entry.totalHours + Number(rec.duration_hours || 0)).toFixed(2));
    entry.totalSessions = Number((entry.totalSessions + Number(rec.duration_sessions || 0)).toFixed(2));

    if (rec.record_type === 'leave') {
      entry.leaveCount += 1;
      entry.leaveSessions = Number((entry.leaveSessions + Number(rec.duration_sessions || 0)).toFixed(2));
      entry.leaveHours = Number((entry.leaveHours + Number(rec.duration_hours || 0)).toFixed(2));
    } else if (rec.record_type === 'early') {
      entry.earlyCount += 1;
      entry.earlyHours = Number((entry.earlyHours + Number(rec.duration_hours || 0)).toFixed(2));
    } else if (rec.record_type === 'late') {
      entry.lateCount += 1;
      entry.lateHours = Number((entry.lateHours + Number(rec.duration_hours || 0)).toFixed(2));
    }
  });

  const list = Array.from(map.values()).map((entry) => {
    const reasons: string[] = [];
    if (entry.earlyCount >= 3) reasons.push(`Về sớm ${entry.earlyCount} lần`);
    else if (entry.earlyCount >= 2) reasons.push(`Về sớm ${entry.earlyCount} lần`);

    if (entry.leaveSessions >= 2.5) reasons.push(`Nghỉ ${entry.leaveSessions} buổi`);
    else if (entry.leaveSessions >= 1.5) reasons.push(`Nghỉ ${entry.leaveSessions} buổi`);

    if (entry.lateCount >= 3) reasons.push(`Đi muộn ${entry.lateCount} lần`);

    let alertLevel: 'high' | 'medium' | 'normal' = 'normal';
    if (
      entry.earlyCount >= 3 ||
      entry.leaveSessions >= 2.5 ||
      entry.lateCount >= 4 ||
      entry.totalHours >= 17
    ) {
      alertLevel = 'high';
    } else if (
      entry.earlyCount >= 2 ||
      entry.leaveSessions >= 1.5 ||
      entry.lateCount >= 2 ||
      entry.totalHours >= 8.5
    ) {
      alertLevel = 'medium';
    }

    return {
      ...entry,
      alertLevel,
      alertReasons: reasons,
      records: entry.records.sort((a, b) => b.date.localeCompare(a.date)),
    };
  });

  const levelRank = { high: 0, medium: 1, normal: 2 };
  return list.sort((a, b) => {
    if (levelRank[a.alertLevel] !== levelRank[b.alertLevel]) {
      return levelRank[a.alertLevel] - levelRank[b.alertLevel];
    }
    if (b.totalHours !== a.totalHours) return b.totalHours - a.totalHours;
    if (b.earlyCount !== a.earlyCount) return b.earlyCount - a.earlyCount;
    return b.totalEvents - a.totalEvents;
  });
};

export interface EmployeeScoreRow {
  user_id: string;
  user_name: string;
  employee_id: string;
  leaveSessions: number;
  leaveHours: number;
  lateEarlyCount: number;
  lateCount: number;
  earlyCount: number;
  unexcusedCount: number;
  totalHours: number;
  leavePenalty: number;
  lateEarlyPenalty: number;
  unexcusedPenalty: number;
  totalPenalty: number;
  score: number;
  grade: AttendanceGrade;
  penalizedMonths: number;
  deductionDetails: string[];
}

export const getAttendanceGrade = (score: number): AttendanceGrade => {
  if (score > 9.5) return 'A';
  if (score >= 6) return 'B';
  return 'C';
};

export const ATTENDANCE_GRADE_LABELS: Record<AttendanceGrade, string> = {
  A: 'Loại A · > 9.5đ (Có thể xét 8%)',
  B: 'Loại B · 6–9đ (Mức 4%)',
  C: 'Loại C · < 6đ (Không tăng)',
};

/**
 * Tính điểm chuyên cần thang 12 cho 1 tháng (periodMode = 'month', periodValue = 'YYYY-MM')
 * hoặc cả năm (periodMode = 'year', periodValue = 'YYYY'):
 * - Nghỉ từ 2 buổi/tháng: -0.5 điểm, sau đó mỗi lần nghỉ thêm -0.5 điểm
 * - Đi muộn / về sớm từ 3 lần/tháng: -1 điểm, sau đó mỗi lần thêm -1 điểm
 * - Nghỉ không phép: -1 điểm/lần
 * Xếp loại: A (> 9.5đ), B (6–9đ), C (< 6đ).
 */
export const EXCLUDED_RANKING_EMPLOYEE_IDS = new Set(['VT001']);

const isExcludedTestAccount = (employeeId?: string): boolean =>
  EXCLUDED_RANKING_EMPLOYEE_IDS.has((employeeId || '').trim().toUpperCase());

export const buildAttendanceScoreboard = (
  records: AttendanceRecord[],
  employees: Employee[],
  periodMode: 'month' | 'year',
  periodValue: string
): EmployeeScoreRow[] => {
  const excludedUserIds = new Set(
    employees
      .filter((emp) => isExcludedTestAccount(emp.employee_id))
      .map((emp) => emp.id)
  );

  const prefix = periodMode === 'month' ? periodValue : `${periodValue}-`;
  const approvedInPeriod = records.filter(
    (r) =>
      r.status === 'approved' &&
      r.date.startsWith(prefix) &&
      !isExcludedTestAccount(r.employee_id) &&
      !excludedUserIds.has(r.user_id)
  );

  // Seed all employees (excluding test accounts like VT001) so everyone with 0 violations gets max score (Grade A)
  const userMap = new Map<
    string,
    { user_id: string; user_name: string; employee_id: string; records: AttendanceRecord[] }
  >();

  employees.forEach((emp) => {
    if (isExcludedTestAccount(emp.employee_id)) return;
    userMap.set(emp.id, {
      user_id: emp.id,
      user_name: emp.name,
      employee_id: emp.employee_id,
      records: [],
    });
  });

  approvedInPeriod.forEach((rec) => {
    let bucket = userMap.get(rec.user_id);
    if (!bucket) {
      bucket = {
        user_id: rec.user_id,
        user_name: rec.user_name || 'Nhân viên',
        employee_id: rec.employee_id || '',
        records: [],
      };
      userMap.set(rec.user_id, bucket);
    }
    bucket.records.push(rec);
  });

  const rows: EmployeeScoreRow[] = [];

  userMap.forEach((entry) => {
    let leaveSessions = 0;
    let leaveHours = 0;
    let lateCount = 0;
    let earlyCount = 0;
    let unexcusedCount = 0;
    let totalHours = 0;

    // Group by YYYY-MM so yearly scoring evaluates monthly thresholds accurately per month
    const byMonth = new Map<
      string,
      { leaveRecordSessions: number[]; lateEarlyCount: number; unexcusedCount: number }
    >();

    const sortedRecords = [...entry.records].sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.created_at.localeCompare(b.created_at);
    });

    sortedRecords.forEach((rec) => {
      const monthKey = rec.date.slice(0, 7);
      const m = byMonth.get(monthKey) || {
        leaveRecordSessions: [],
        lateEarlyCount: 0,
        unexcusedCount: 0,
      };

      const hrs = Number(rec.duration_hours || 0);
      const ses = Number(rec.duration_sessions || 0);
      totalHours += hrs;

      if (rec.record_type === 'leave') {
        leaveSessions += ses;
        leaveHours += hrs;
        if (rec.is_unexcused) {
          unexcusedCount += 1;
          m.unexcusedCount += 1;
        } else {
          m.leaveRecordSessions.push(ses);
        }
      } else if (rec.record_type === 'late') {
        lateCount += 1;
        m.lateEarlyCount += 1;
      } else if (rec.record_type === 'early') {
        earlyCount += 1;
        m.lateEarlyCount += 1;
      }

      byMonth.set(monthKey, m);
    });

    let leavePenalty = 0;
    let lateEarlyPenalty = 0;
    let unexcusedPenalty = 0;
    let penalizedMonths = 0;

    byMonth.forEach((m) => {
      let monthPen = 0;

      // Nghỉ 2 buổi/tháng -0.5đ, sau đó mỗi lần -0.5đ
      let cumSessions = 0;
      let crossedLeaveThreshold = false;
      let monthLeavePen = 0;
      for (const s of m.leaveRecordSessions) {
        cumSessions = Number((cumSessions + s).toFixed(2));
        if (!crossedLeaveThreshold) {
          if (cumSessions >= LEAVE_PENALTY_THRESHOLD_SESSIONS) {
            crossedLeaveThreshold = true;
            monthLeavePen += PENALTY_LEAVE_STEP;
          }
        } else {
          monthLeavePen += PENALTY_LEAVE_STEP;
        }
      }
      if (monthLeavePen > 0) {
        leavePenalty += monthLeavePen;
        monthPen += monthLeavePen;
      }

      // Đi muộn / về sớm 3 lần/tháng -1đ, sau đó mỗi lần -1đ
      if (m.lateEarlyCount >= LATE_EARLY_PENALTY_THRESHOLD) {
        const lePen = (m.lateEarlyCount - LATE_EARLY_PENALTY_THRESHOLD + 1) * PENALTY_LATE_EARLY_STEP;
        lateEarlyPenalty += lePen;
        monthPen += lePen;
      }

      // Nghỉ không phép mỗi lần -1đ
      if (m.unexcusedCount > 0) {
        const uPen = m.unexcusedCount * PENALTY_UNEXCUSED_LEAVE;
        unexcusedPenalty += uPen;
        monthPen += uPen;
      }

      if (monthPen > 0) penalizedMonths += 1;
    });

    leavePenalty = Number(leavePenalty.toFixed(1));
    lateEarlyPenalty = Number(lateEarlyPenalty.toFixed(1));
    unexcusedPenalty = Number(unexcusedPenalty.toFixed(1));
    const totalPenalty = Number((leavePenalty + lateEarlyPenalty + unexcusedPenalty).toFixed(1));
    const score = Math.max(0, Number((MAX_ATTENDANCE_SCORE - totalPenalty).toFixed(1)));
    const grade = getAttendanceGrade(score);

    const deductionDetails: string[] = [];
    if (leavePenalty > 0) deductionDetails.push(`Nghỉ ≥2b: -${leavePenalty}đ`);
    if (lateEarlyPenalty > 0) deductionDetails.push(`Muộn/Sớm ≥3l: -${lateEarlyPenalty}đ`);
    if (unexcusedPenalty > 0) deductionDetails.push(`Không phép (${unexcusedCount}l): -${unexcusedPenalty}đ`);

    rows.push({
      user_id: entry.user_id,
      user_name: entry.user_name,
      employee_id: entry.employee_id,
      leaveSessions: Number(leaveSessions.toFixed(2)),
      leaveHours: Number(leaveHours.toFixed(2)),
      lateEarlyCount: lateCount + earlyCount,
      lateCount,
      earlyCount,
      unexcusedCount,
      totalHours: Number(totalHours.toFixed(2)),
      leavePenalty,
      lateEarlyPenalty,
      unexcusedPenalty,
      totalPenalty,
      score,
      grade,
      penalizedMonths,
      deductionDetails,
    });
  });

  // Highest score first (12 -> 0); tie-break: fewest total absent hours, then name
  return rows.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.totalHours !== b.totalHours) return a.totalHours - b.totalHours;
    if (a.lateEarlyCount !== b.lateEarlyCount) return a.lateEarlyCount - b.lateEarlyCount;
    return a.user_name.localeCompare(b.user_name, 'vi');
  });
};

export const attendanceService = {
  getRecords: async (): Promise<AttendanceRecord[]> => {
    try {
      const { data, error } = await supabase
        .from(ATTENDANCE_TABLE)
        .select('*')
        .order('date', { ascending: false });

      let list: AttendanceRecord[] = [];
      if (error) {
        if (isMissingTableError(error)) {
          list = await fetchLegacyRecords();
        } else {
          console.error('[attendanceService] Fetch error, falling back to cache:', error.message);
          return getLocalCache();
        }
      } else {
        list = (data || []).map(normalizeRow);
        list = await migrateLegacyIfAny(list);
      }

      list.sort((a, b) => {
        if (b.date !== a.date) return b.date.localeCompare(a.date);
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
      saveLocalCache(list);
      return list;
    } catch (err) {
      console.error('[attendanceService] Unexpected error:', err);
      return getLocalCache();
    }
  },

  createRecords: async (
    items: Omit<AttendanceRecord, 'id' | 'created_at'>[]
  ): Promise<AttendanceRecord[]> => {
    const now = Date.now();
    const created: AttendanceRecord[] = items.map((item, idx) => ({
      ...item,
      id: generateRecordId(),
      created_at: new Date(now + idx).toISOString(),
    }));

    const { error } = await supabase
      .from(ATTENDANCE_TABLE)
      .insert(created.map(toDbPayload));

    if (error) {
      if (isMissingTableError(error)) {
        const legacyItems: AttendanceRecord[] = created.map((record) => ({
          ...record,
          id: record.id.startsWith(ATTENDANCE_ROW_PREFIX)
            ? record.id
            : `${ATTENDANCE_ROW_PREFIX}${record.id}`,
        }));
        const legacyPayload = legacyItems.map((record) => ({
          id: record.id,
          name: `${record.record_type}:${record.user_name}:${record.date}`.slice(0, 120),
          member_ids: [JSON.stringify(record)],
        }));
        const { error: legacyErr } = await supabase.from(LEGACY_TABLE).upsert(legacyPayload);
        if (legacyErr) throw new Error(legacyErr.message || 'Không thể lưu dữ liệu chấm công.');
        const existing = getLocalCache();
        saveLocalCache([...legacyItems, ...existing]);
        return legacyItems;
      }
      throw new Error(error.message || 'Không thể lưu dữ liệu chấm công.');
    }

    const existing = getLocalCache();
    saveLocalCache([...created, ...existing]);
    return created;
  },

  updateRecord: async (record: AttendanceRecord): Promise<AttendanceRecord> => {
    const { error } = await supabase
      .from(ATTENDANCE_TABLE)
      .upsert(toDbPayload(record));

    if (error) {
      if (isMissingTableError(error)) {
        const { error: legacyErr } = await supabase.from(LEGACY_TABLE).upsert({
          id: record.id,
          name: `${record.record_type}:${record.user_name}:${record.date}`.slice(0, 120),
          member_ids: [JSON.stringify(record)],
        });
        if (legacyErr) throw new Error(legacyErr.message || 'Không thể cập nhật bản ghi.');
      } else {
        throw new Error(error.message || 'Không thể cập nhật bản ghi.');
      }
    }

    const existing = getLocalCache();
    saveLocalCache(existing.map((r) => (r.id === record.id ? record : r)));
    return record;
  },

  deleteRecord: async (id: string): Promise<void> => {
    const { error } = await supabase.from(ATTENDANCE_TABLE).delete().eq('id', id);
    if (error) {
      if (isMissingTableError(error)) {
        const { error: legacyErr } = await supabase.from(LEGACY_TABLE).delete().eq('id', id);
        if (legacyErr) throw new Error(legacyErr.message || 'Không thể xóa bản ghi.');
      } else {
        throw new Error(error.message || 'Không thể xóa bản ghi.');
      }
    }
    const existing = getLocalCache();
    saveLocalCache(existing.filter((r) => r.id !== id));
  },

  deleteRecordsByIds: async (ids: string[]): Promise<number> => {
    if (!ids || ids.length === 0) return 0;
    const chunkSize = 100;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      const { error } = await supabase.from(ATTENDANCE_TABLE).delete().in('id', chunk);
      if (error) {
        if (isMissingTableError(error)) {
          const { error: legacyErr } = await supabase.from(LEGACY_TABLE).delete().in('id', chunk);
          if (legacyErr) throw new Error(legacyErr.message || 'Không thể xóa dữ liệu cũ.');
        } else {
          throw new Error(error.message || 'Không thể xóa dữ liệu cũ.');
        }
      }
    }
    const idSet = new Set(ids);
    const existing = getLocalCache();
    saveLocalCache(existing.filter((r) => !idSet.has(r.id)));
    return ids.length;
  },

  getPendingCount: async (userId?: string, role?: string): Promise<number> => {
    try {
      const list = await attendanceService.getRecords();
      const isAdmin = role === 'admin';
      return list.filter((r) => r.status === 'pending' && (isAdmin || r.user_id === userId)).length;
    } catch {
      return 0;
    }
  },
};
