import { supabase } from '../lib/supabase';
import { SupplyRequest, SupplyRequestCategory, SupplyRequestStatus } from '../../types';

export const SUPPLY_ROW_PREFIX = '__supply_req__';
const SUPPLY_TABLE = 'supply_requests';
const LEGACY_TABLE = 'duty_groups';
const LOCAL_CACHE_KEY = 'v1_supply_requests_cache';

export const UNIFORM_DEADLINE_DAY = 13; // Trước ngày 13 hàng tháng (ngày 1 - 12)
export const STATIONERY_DEADLINE_DAY = 20; // Trước ngày 20 hàng tháng (ngày 1 - 19)

export const REGULATION_DOC_IMAGE = '/assets/aistudio/image_9a628ef4.png';

export const UNIFORM_ITEMS = [
  {
    id: 'slippers',
    name: 'Dép',
    officialName: 'Dép chống tĩnh điện',
    subtitle: 'CNV các công đoạn sử dụng',
    unit: 'Đôi',
    sizes: ['35', '36', '37', '38', '39', '40', '41', '42', '43', '44', '45'],
    defaultSize: '39',
    depreciation: '1 năm',
    price: 32000,
    quota: '1 đôi/người',
    imageUrl: '/assets/aistudio/image_57a80eb6.png',
  },
  {
    id: 'cleanroom_shirt',
    name: 'Áo phòng sạch',
    officialName: 'Bộ quần áo rời (Phòng sạch)',
    subtitle: 'Sản xuất, Kỹ thuật, QA, Kho SMT',
    unit: 'Áo',
    sizes: ['S', 'M', 'L', 'XL', '2XL', '3XL'],
    defaultSize: 'L',
    depreciation: '2 năm',
    price: 125000,
    quota: '2 bộ/người',
    imageUrl: '/assets/aistudio/image_669b6674.png',
  },
  {
    id: 'green_gile',
    name: 'Áo gile xanh',
    officialName: 'Áo gile văn phòng',
    subtitle: 'CNV khu vực văn phòng',
    unit: 'Áo',
    sizes: ['S', 'M', 'L', 'XL', '2XL', '3XL'],
    defaultSize: 'L',
    depreciation: '6 tháng',
    price: 180000,
    quota: '2 cái/người',
    imageUrl: '/assets/aistudio/image_b7609792.png',
  },
] as const;

export const STATIONERY_SUGGESTIONS = [
  { name: 'Giấy in A4 Double A', unit: 'Ram' },
  { name: 'Bút bi xanh Thiên Long', unit: 'Hộp' },
  { name: 'Bút dạ bảng trắng', unit: 'Hộp' },
  { name: 'Băng keo trong', unit: 'Cuộn' },
  { name: 'Sổ tay ghi chép A5', unit: 'Quyển' },
  { name: 'Pin AA / AAA', unit: 'Vỉ' },
  { name: 'Kẹp giấy / Ghim bấm', unit: 'Hộp' },
  { name: 'Dao rọc giấy', unit: 'Cái' },
  { name: 'Bìa lá / Kẹp file tài liệu', unit: 'Tập' },
];

export interface ScheduleWindowInfo {
  category: SupplyRequestCategory;
  deadlineDay: number; // 13 or 20
  lastOpenDay: number; // 12 or 19
  currentDay: number;
  isCurrentMonthOpen: boolean;
  daysRemaining: number;
  currentMonthKey: string; // YYYY-MM
  nextMonthKey: string; // YYYY-MM
  currentMonthLabel: string; // MM/YYYY
  nextMonthLabel: string; // MM/YYYY
  recommendedMonthKey: string;
  recommendedMonthLabel: string;
}

export const formatMonthKey = (date: Date): string => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
};

export const formatMonthLabel = (monthKey: string): string => {
  const [y, m] = monthKey.split('-');
  if (!y || !m) return monthKey;
  return `Tháng ${Number(m)}/${y}`;
};

export const getScheduleWindowInfo = (
  category: SupplyRequestCategory,
  now: Date = new Date()
): ScheduleWindowInfo => {
  const deadlineDay = category === 'uniform' ? UNIFORM_DEADLINE_DAY : STATIONERY_DEADLINE_DAY;
  const lastOpenDay = deadlineDay - 1;
  const currentDay = now.getDate();
  const isCurrentMonthOpen = currentDay < deadlineDay;
  const daysRemaining = isCurrentMonthOpen ? deadlineDay - currentDay : 0;

  const currentMonthDate = new Date(now.getFullYear(), now.getMonth(), 1);
  const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  const currentMonthKey = formatMonthKey(currentMonthDate);
  const nextMonthKey = formatMonthKey(nextMonthDate);

  const currentMonthLabel = formatMonthLabel(currentMonthKey);
  const nextMonthLabel = formatMonthLabel(nextMonthKey);

  return {
    category,
    deadlineDay,
    lastOpenDay,
    currentDay,
    isCurrentMonthOpen,
    daysRemaining,
    currentMonthKey,
    nextMonthKey,
    currentMonthLabel,
    nextMonthLabel,
    recommendedMonthKey: isCurrentMonthOpen ? currentMonthKey : nextMonthKey,
    recommendedMonthLabel: isCurrentMonthOpen ? currentMonthLabel : nextMonthLabel,
  };
};

const generateRecordId = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `sup_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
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

const getLocalCache = (): SupplyRequest[] => {
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const saveLocalCache = (items: SupplyRequest[]) => {
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
};

const normalizeSupplyRow = (row: any): SupplyRequest => ({
  id: String(row.id),
  category: row.category as SupplyRequestCategory,
  item_name: String(row.item_name || ''),
  size: row.size || undefined,
  quantity: Number(row.quantity) || 1,
  unit: String(row.unit || 'Cái'),
  reason: row.reason || '',
  target_month: String(row.target_month || ''),
  user_id: String(row.user_id || ''),
  user_name: String(row.user_name || ''),
  employee_id: String(row.employee_id || ''),
  status: (row.status || 'pending') as SupplyRequestStatus,
  created_at: String(row.created_at || new Date().toISOString()),
  approved_by: row.approved_by || undefined,
  approved_at: row.approved_at || undefined,
  rejected_by: row.rejected_by || undefined,
  rejected_at: row.rejected_at || undefined,
  completed_at: row.completed_at || undefined,
  is_self_approved: Boolean(row.is_self_approved),
});

const toDbPayload = (item: SupplyRequest) => ({
  id: item.id,
  category: item.category,
  item_name: item.item_name,
  size: item.size || null,
  quantity: Math.max(1, Number(item.quantity) || 1),
  unit: item.unit || 'Cái',
  reason: item.reason || null,
  target_month: item.target_month,
  user_id: item.user_id,
  user_name: item.user_name,
  employee_id: item.employee_id,
  status: item.status,
  created_at: item.created_at,
  approved_by: item.approved_by || null,
  approved_at: item.approved_at || null,
  rejected_by: item.rejected_by || null,
  rejected_at: item.rejected_at || null,
  completed_at: item.completed_at || null,
  is_self_approved: Boolean(item.is_self_approved),
});

const parseLegacyRow = (row: any): SupplyRequest | null => {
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
    return normalizeSupplyRow(obj);
  } catch (e) {
    console.error('[supplyService] Error parsing legacy supply row:', e);
    return null;
  }
};

const filterVisibleRequests = (items: SupplyRequest[], userId?: string, role?: string): SupplyRequest[] => {
  if (role === 'admin' || !userId) return items;
  return items.filter(
    (item) =>
      item.category === 'stationery' ||
      item.category === 'equipment' ||
      (item.category === 'uniform' && item.user_id === userId)
  );
};

let legacyMigrationDone = false;

const migrateLegacyRecordsIfAny = async (existingInNewTable: SupplyRequest[]): Promise<SupplyRequest[]> => {
  if (legacyMigrationDone) return existingInNewTable;
  legacyMigrationDone = true;

  try {
    const { data: legacyData, error: legacyErr } = await supabase
      .from(LEGACY_TABLE)
      .select('*')
      .like('id', `${SUPPLY_ROW_PREFIX}%`);

    if (legacyErr || !legacyData || legacyData.length === 0) {
      return existingInNewTable;
    }

    const legacyRecords: SupplyRequest[] = [];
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
        .from(SUPPLY_TABLE)
        .upsert(missing.map(toDbPayload));
      if (upsertErr) {
        console.warn('[supplyService] Legacy migration upsert skipped:', upsertErr.message);
        return existingInNewTable;
      }
    }

    // Clean migrated rows out of duty_groups
    await supabase.from(LEGACY_TABLE).delete().in('id', legacyIds);

    return [...missing, ...existingInNewTable];
  } catch (err) {
    console.warn('[supplyService] Legacy migration check failed:', err);
    return existingInNewTable;
  }
};

const fetchLegacyRequests = async (): Promise<SupplyRequest[]> => {
  const { data, error } = await supabase
    .from(LEGACY_TABLE)
    .select('*')
    .like('id', `${SUPPLY_ROW_PREFIX}%`);

  if (error) {
    throw error;
  }

  const parsed: SupplyRequest[] = [];
  if (data && data.length > 0) {
    for (const row of data) {
      const item = parseLegacyRow(row);
      if (item) parsed.push(item);
    }
  }
  return parsed;
};

export const supplyService = {
  getRequests: async (userId?: string, role?: string): Promise<SupplyRequest[]> => {
    try {
      const { data, error } = await supabase
        .from(SUPPLY_TABLE)
        .select('*')
        .order('created_at', { ascending: false });

      let list: SupplyRequest[] = [];

      if (error) {
        if (isMissingTableError(error)) {
          // Table not created in Supabase yet -> seamless fallback to legacy storage
          list = await fetchLegacyRequests();
        } else {
          console.error('[supplyService] Fetch error, falling back to cache:', error.message);
          return filterVisibleRequests(getLocalCache(), userId, role);
        }
      } else {
        list = (data || []).map(normalizeSupplyRow);
        list = await migrateLegacyRecordsIfAny(list);
      }

      list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      saveLocalCache(list);
      return filterVisibleRequests(list, userId, role);
    } catch (err) {
      console.error('[supplyService] Unexpected error:', err);
      return filterVisibleRequests(getLocalCache(), userId, role);
    }
  },

  createRequests: async (
    items: Omit<SupplyRequest, 'id' | 'created_at'>[]
  ): Promise<SupplyRequest[]> => {
    const now = Date.now();
    const createdItems: SupplyRequest[] = items.map((item, idx) => ({
      ...item,
      id: generateRecordId(),
      created_at: new Date(now + idx).toISOString(),
    }));

    const { error } = await supabase
      .from(SUPPLY_TABLE)
      .insert(createdItems.map(toDbPayload));

    if (error) {
      if (isMissingTableError(error)) {
        const legacyItems: SupplyRequest[] = createdItems.map((record) => ({
          ...record,
          id: record.id.startsWith(SUPPLY_ROW_PREFIX) ? record.id : `${SUPPLY_ROW_PREFIX}${record.id}`,
        }));
        const legacyPayload = legacyItems.map((record) => ({
          id: record.id,
          name: `${record.category}:${record.item_name}`.slice(0, 120),
          member_ids: [JSON.stringify(record)],
        }));
        const { error: legacyErr } = await supabase.from(LEGACY_TABLE).upsert(legacyPayload);
        if (legacyErr) throw new Error(legacyErr.message || 'Không thể lưu đề nghị vào hệ thống.');
        const existing = getLocalCache();
        saveLocalCache([...legacyItems, ...existing]);
        return legacyItems;
      }
      throw new Error(error.message || 'Không thể lưu đề nghị vào hệ thống.');
    }

    const existing = getLocalCache();
    saveLocalCache([...createdItems, ...existing]);
    return createdItems;
  },

  updateRequest: async (updatedItem: SupplyRequest, actorName?: string): Promise<SupplyRequest> => {
    const nowISO = new Date().toISOString();
    const nextItem: SupplyRequest = { ...updatedItem };

    if (nextItem.status === 'approved' && !nextItem.approved_by && actorName) {
      nextItem.approved_by = actorName;
      nextItem.approved_at = nowISO;
      nextItem.is_self_approved = nextItem.user_name === actorName;
    } else if (nextItem.status === 'rejected' && !nextItem.rejected_by && actorName) {
      nextItem.rejected_by = actorName;
      nextItem.rejected_at = nowISO;
    } else if (nextItem.status === 'completed' && !nextItem.completed_at) {
      nextItem.completed_at = nowISO;
      if (!nextItem.approved_by && actorName) {
        nextItem.approved_by = actorName;
        nextItem.approved_at = nowISO;
      }
    }

    const { error } = await supabase
      .from(SUPPLY_TABLE)
      .upsert(toDbPayload(nextItem));

    if (error) {
      if (isMissingTableError(error)) {
        const { error: legacyErr } = await supabase.from(LEGACY_TABLE).upsert({
          id: nextItem.id,
          name: `${nextItem.category}:${nextItem.item_name}`.slice(0, 120),
          member_ids: [JSON.stringify(nextItem)],
        });
        if (legacyErr) throw new Error(legacyErr.message || 'Không thể cập nhật thông tin đề nghị.');
      } else {
        throw new Error(error.message || 'Không thể cập nhật thông tin đề nghị.');
      }
    }

    const existing = getLocalCache();
    saveLocalCache(existing.map((r) => (r.id === nextItem.id ? nextItem : r)));
    return nextItem;
  },

  updateRequestStatus: async (
    currentItem: SupplyRequest,
    status: SupplyRequestStatus,
    actorName: string
  ): Promise<SupplyRequest> => {
    const nowISO = new Date().toISOString();
    const updated: SupplyRequest = {
      ...currentItem,
      status,
      ...(status === 'approved'
        ? {
            approved_by: actorName,
            approved_at: nowISO,
            is_self_approved: currentItem.user_name === actorName,
          }
        : {}),
      ...(status === 'rejected'
        ? {
            rejected_by: actorName,
            rejected_at: nowISO,
          }
        : {}),
      ...(status === 'completed'
        ? {
            completed_at: nowISO,
            approved_by: currentItem.approved_by || actorName,
            approved_at: currentItem.approved_at || nowISO,
          }
        : {}),
    };

    return supplyService.updateRequest(updated, actorName);
  },

  deleteRequest: async (id: string): Promise<void> => {
    const { error } = await supabase.from(SUPPLY_TABLE).delete().eq('id', id);
    if (error) {
      if (isMissingTableError(error)) {
        const { error: legacyErr } = await supabase.from(LEGACY_TABLE).delete().eq('id', id);
        if (legacyErr) throw new Error(legacyErr.message || 'Không thể xóa đề nghị.');
      } else {
        throw new Error(error.message || 'Không thể xóa đề nghị.');
      }
    }
    const existing = getLocalCache();
    saveLocalCache(existing.filter((r) => r.id !== id));
  },

  deleteRequestsBatch: async (ids: string[]): Promise<void> => {
    if (ids.length === 0) return;
    const chunkSize = 50;
    for (let i = 0; i < ids.length; i += chunkSize) {
      const chunk = ids.slice(i, i + chunkSize);
      const { error } = await supabase.from(SUPPLY_TABLE).delete().in('id', chunk);
      if (error) {
        if (isMissingTableError(error)) {
          const { error: legacyErr } = await supabase.from(LEGACY_TABLE).delete().in('id', chunk);
          if (legacyErr) throw new Error(legacyErr.message || 'Không thể xóa hàng loạt dữ liệu cũ.');
        } else {
          throw new Error(error.message || 'Không thể xóa hàng loạt dữ liệu cũ.');
        }
      }
    }
    const idSet = new Set(ids);
    const existing = getLocalCache();
    saveLocalCache(existing.filter((r) => !idSet.has(r.id)));
  },

  getPendingCount: async (userId?: string, role?: string): Promise<number> => {
    if (!userId) return 0;
    const all = await supplyService.getRequests(userId, role);
    if (role === 'admin') {
      return all.filter((r) => r.status === 'pending').length;
    }
    return all.filter((r) => r.status === 'pending' && r.user_id === userId).length;
  },
};
