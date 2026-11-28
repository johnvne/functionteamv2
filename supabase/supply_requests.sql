-- ============================================================================
-- Bảng lưu trữ đăng ký Đổi đồng phục & Đề nghị mua Thiết bị / Văn phòng phẩm
-- Chạy script này trong Supabase Dashboard -> SQL Editor -> New Query
-- ============================================================================

create table if not exists public.supply_requests (
  id text primary key default gen_random_uuid()::text,
  category text not null check (category in ('uniform', 'stationery', 'equipment')),
  item_name text not null,
  size text,
  quantity integer not null default 1 check (quantity >= 1),
  unit text not null default 'Cái',
  reason text,
  target_month text not null, -- Định dạng YYYY-MM (ví dụ: 2026-11)
  user_id text not null,
  user_name text not null,
  employee_id text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'completed')),
  created_at timestamptz not null default now(),
  approved_by text,
  approved_at timestamptz,
  rejected_by text,
  rejected_at timestamptz,
  completed_at timestamptz,
  is_self_approved boolean not null default false
);

-- Index tối ưu truy vấn lọc theo danh mục, kỳ đăng ký, nhân viên và dọn dữ liệu cũ
create index if not exists idx_supply_requests_user_id
  on public.supply_requests (user_id);

create index if not exists idx_supply_requests_category_month
  on public.supply_requests (category, target_month);

create index if not exists idx_supply_requests_status_created_at
  on public.supply_requests (status, created_at desc);

-- Bật Row Level Security và cấp quyền đọc/ghi cho ứng dụng (đồng bộ với các bảng hiện tại)
alter table public.supply_requests enable row level security;

drop policy if exists "Allow anon full access on supply_requests" on public.supply_requests;
create policy "Allow anon full access on supply_requests"
  on public.supply_requests
  for all
  using (true)
  with check (true);
