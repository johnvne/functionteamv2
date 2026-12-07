-- ============================================================================
-- Bảng theo dõi Đi muộn, Về sớm và Đăng ký nghỉ phép (Manager Tool - Team V1)
-- Chạy script này trong Supabase Dashboard -> SQL Editor -> New Query
-- Quy chuẩn ngày công: 08:00 - 17:30 (8.5 tiếng = 1 buổi/ngày công)
-- ============================================================================

create table if not exists public.attendance_records (
  id text primary key default gen_random_uuid()::text,
  user_id text not null,
  user_name text not null,
  employee_id text not null default '',
  date date not null,
  record_type text not null check (record_type in ('leave', 'late', 'early')),
  session_type text not null default 'hours' check (session_type in ('full_day', 'morning', 'afternoon', 'hours')),
  start_time text,
  end_time text,
  duration_hours numeric(5, 2) not null default 0,
  duration_sessions numeric(5, 2) not null default 0,
  reason text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  approved_by text
);

-- Index tối ưu truy vấn theo ngày, nhân viên, phân loại và trạng thái phê duyệt
create index if not exists idx_attendance_records_date
  on public.attendance_records (date desc);

create index if not exists idx_attendance_records_user
  on public.attendance_records (user_id, date desc);

create index if not exists idx_attendance_records_type
  on public.attendance_records (record_type, date desc);

create index if not exists idx_attendance_records_status
  on public.attendance_records (status, date desc);

-- Bật Row Level Security và cấp quyền đọc/ghi cho ứng dụng
alter table public.attendance_records enable row level security;

drop policy if exists "Allow all access attendance_records" on public.attendance_records;
create policy "Allow all access attendance_records"
  on public.attendance_records
  for all
  using (true)
  with check (true);

grant all on table public.attendance_records to anon, authenticated;

-- Làm mới schema cache để Supabase API nhận bảng mới ngay lập tức
notify pgrst, 'reload schema';
