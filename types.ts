export interface User {
  id: string;
  employeeCode: string; // Map từ users.employee_id
  role: string; // 'admin' | 'user'
  name: string; // Map từ users.name
  email?: string;
  // Avatar removed if not in old schema
}

// Map bảng 'users' cũ
export interface Employee {
  id: string;
  employee_id: string;
  name: string;
  role: string;
  password?: string;
  created_at?: string;
}

export interface Tool {
  id: string;
  name: string;
  category: string;
  quantity: number;
  available: number;
  description?: string;
  location?: string;
  image?: string;
  status: 'active' | 'inactive';
}

export interface BorrowRequest {
  id: string;
  employee_id: string;
  user_id: string;
  user_name: string;
  tool_id: string;
  tool_name: string;
  borrow_date: string;
  status: 'pending' | 'approved' | 'rejected' | 'returned';
  returned_at?: string;
}

// Map bảng 'ot_requests', join với 'users'
export interface OvertimeRequest {
  id: string;
  user_id: string;
  date: string;
  start_time: string;
  end_time: string;
  total_hours: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at?: string;
  // Join fields from users
  users?: {
    employee_id: string;
    name: string;
  };
}

// Map bảng 'day_configs'
export interface DayConfig {
  date: string; // YYYY-MM-DD
  is_working_day: boolean; // true = Đi làm, false = Nghỉ
}

export interface DutyGroup {
  id: string;
  name: string;
  member_ids: string[];
}

export interface DutySchedule {
  date: string;
  group_id: string;
  notes?: string;
}

export type SupplyRequestCategory = 'uniform' | 'stationery' | 'equipment';
export type SupplyRequestStatus = 'pending' | 'approved' | 'rejected' | 'completed';

export interface SupplyRequest {
  id: string;
  category: SupplyRequestCategory;
  item_name: string;
  size?: string;
  quantity: number;
  unit: string;
  reason?: string;
  target_month: string; // YYYY-MM
  user_id: string;
  user_name: string;
  employee_id: string;
  status: SupplyRequestStatus;
  created_at: string;
  approved_by?: string;
  approved_at?: string;
  rejected_by?: string;
  rejected_at?: string;
  completed_at?: string;
  is_self_approved?: boolean;
}

export type AttendanceRecordType = 'leave' | 'late' | 'early';
export type AttendanceLeaveCategory = 'annual' | 'sick' | 'child_sick' | 'maternity';
export type AttendanceSessionType = 'full_day' | 'morning' | 'afternoon' | 'hours';
export type AttendanceStatus = 'pending' | 'approved' | 'rejected';
export type AttendanceGrade = 'A' | 'B' | 'C';

export interface AttendanceRecord {
  id: string;
  user_id: string;
  user_name: string;
  employee_id: string;
  date: string; // YYYY-MM-DD
  record_type: AttendanceRecordType;
  leave_category?: AttendanceLeaveCategory; // Nghỉ phép | Nghỉ ốm | Nghỉ chế độ con ốm | Nghỉ thai sản
  session_type: AttendanceSessionType;
  start_time?: string; // HH:mm
  end_time?: string; // HH:mm
  duration_hours: number;
  duration_sessions: number; // 1 = cả ngày (8.5h), 0.5 = nửa ngày
  reason?: string;
  is_unexcused?: boolean; // Nghỉ không phép (-1 điểm)
  status: AttendanceStatus;
  created_at: string;
  approved_by?: string;
}