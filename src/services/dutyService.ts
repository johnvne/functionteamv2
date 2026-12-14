import { supabase } from '../lib/supabase';
import { DutyGroup, DutySchedule } from '../../types';

const STORAGE_KEYS = {
  GROUPS: 'v1_duty_groups',
  SCHEDULE: 'v1_duty_schedule'
};

const DEFAULT_GROUPS: DutyGroup[] = [
  { id: 'group-1', name: 'Nhóm 1', member_ids: [] },
  { id: 'group-2', name: 'Nhóm 2', member_ids: [] },
  { id: 'group-3', name: 'Nhóm 3', member_ids: [] },
  { id: 'group-4', name: 'Nhóm 4', member_ids: [] }
];

// Pure local YYYY-MM-DD date helpers (never mix UTC toISOString with local getDay)
export const formatLocalDate = (d: Date): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

export const parseLocalDate = (dateStr: string): Date => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
};

// Natural numerical sort for group names ("Nhóm 1", "Nhóm 2", ..., "Nhóm 13")
export const sortDutyGroups = (groups: DutyGroup[]): DutyGroup[] => {
  return [...groups].sort((a, b) => {
    const na = parseInt((a.name.match(/\d+/) || ['9999'])[0], 10);
    const nb = parseInt((b.name.match(/\d+/) || ['9999'])[0], 10);
    if (na !== nb) return na - nb;
    return a.name.localeCompare(b.name, 'vi');
  });
};

// Helper to load fallback from localstorage for instant startup / offline display
const getLocalGroups = (): DutyGroup[] => {
  const stored = localStorage.getItem(STORAGE_KEYS.GROUPS);
  if (stored) {
    try {
      const decoded = JSON.parse(stored) as DutyGroup[];
      const uniqueGroups: DutyGroup[] = [];
      const seenNames = new Set<string>();
      const seenIds = new Set<string>();
      for (const g of decoded) {
        if (!g || !g.id || !g.name) continue;
        const cleanName = g.name.replace(/\s+/g, ' ').trim();
        const normName = cleanName.toLowerCase();
        if (!seenNames.has(normName) && !seenIds.has(g.id)) {
          uniqueGroups.push({ ...g, name: cleanName });
          seenNames.add(normName);
          seenIds.add(g.id);
        }
      }
      return uniqueGroups.length > 0 ? sortDutyGroups(uniqueGroups) : DEFAULT_GROUPS;
    } catch (e) {
      console.error('Error parsing groups from localstorage', e);
    }
  }
  return DEFAULT_GROUPS;
};

const saveLocalGroups = (groups: DutyGroup[]) => {
  try {
    localStorage.setItem(STORAGE_KEYS.GROUPS, JSON.stringify(groups));
  } catch {
    // ignore quota errors
  }
};

const getLocalSchedule = (): DutySchedule[] => {
  const stored = localStorage.getItem(STORAGE_KEYS.SCHEDULE);
  if (stored) {
    try {
      return JSON.parse(stored);
    } catch (e) {
      console.error('Error parsing schedule from localstorage', e);
    }
  }
  return [];
};

const saveLocalSchedule = (schedule: DutySchedule[]) => {
  try {
    localStorage.setItem(STORAGE_KEYS.SCHEDULE, JSON.stringify(schedule));
  } catch {
    // ignore quota errors
  }
};

// In-memory cache variables to optimize database requests
let cachedGroups: DutyGroup[] | null = null;
let lastGroupsFetch = 0;

let cachedSchedule: DutySchedule[] | null = null;
let lastScheduleFetch = 0;

const CACHE_TTL_MS = 30000;

export const dutyService = {
  // Fetch duty groups (Primarily from Supabase Cloud DB with memory cache optimization)
  getGroups: async (forceRefresh = false): Promise<DutyGroup[]> => {
    const now = Date.now();
    if (!forceRefresh && cachedGroups && (now - lastGroupsFetch < CACHE_TTL_MS)) {
      return cachedGroups;
    }

    try {
      const { data, error } = await supabase
        .from('duty_groups')
        .select('*')
        .not('id', 'like', '__supply_req__%')
        .not('id', 'like', '__att_rec__%')
        .order('id');

      if (error) {
        console.error('Supabase getGroups failed, using local cache:', error.message);
        return getLocalGroups();
      }

      if (data && data.length > 0) {
        const decoded = data
          .filter((d: any) => d && d.id && !String(d.id).startsWith('__'))
          .map((d: any) => {
            let memberIds: string[] = [];
            if (Array.isArray(d.member_ids)) {
              memberIds = d.member_ids;
            } else if (typeof d.member_ids === 'string') {
              try {
                memberIds = JSON.parse(d.member_ids || '[]');
              } catch {
                memberIds = [];
              }
            }
            return {
              id: d.id,
              name: String(d.name || '').replace(/\s+/g, ' ').trim(),
              member_ids: Array.isArray(memberIds) ? memberIds : []
            };
          });

        const uniqueGroups: DutyGroup[] = [];
        const seenNames = new Set<string>();
        const seenIds = new Set<string>();

        for (const g of decoded) {
          if (!g || !g.id || !g.name) continue;
          const normName = g.name.toLowerCase();
          if (!seenNames.has(normName) && !seenIds.has(g.id)) {
            uniqueGroups.push(g);
            seenNames.add(normName);
            seenIds.add(g.id);
          }
        }

        const sorted = sortDutyGroups(uniqueGroups);
        saveLocalGroups(sorted);
        cachedGroups = sorted;
        lastGroupsFetch = now;
        return sorted;
      }

      const localData = getLocalGroups();
      if (localData && localData.length > 0 && JSON.stringify(localData) !== JSON.stringify(DEFAULT_GROUPS)) {
        const success = await dutyService.saveGroups(localData);
        if (success) return localData;
      }

      await dutyService.saveGroups(DEFAULT_GROUPS);
      return DEFAULT_GROUPS;
    } catch (e) {
      console.error('Error in getGroups service:', e);
      return getLocalGroups();
    }
  },

  // Save all duty groups (Directly to Supabase Cloud DB and update cache immediately)
  saveGroups: async (groups: DutyGroup[]): Promise<boolean> => {
    const cleaned = sortDutyGroups(
      groups.map(g => ({
        id: g.id,
        name: g.name.replace(/\s+/g, ' ').trim(),
        member_ids: g.member_ids || []
      }))
    );

    try {
      const { error } = await supabase.from('duty_groups').upsert(cleaned);
      if (error) {
        console.error('Supabase duty_groups upsert failed:', error.message);
        return false;
      }
      saveLocalGroups(cleaned);
      cachedGroups = cleaned;
      lastGroupsFetch = Date.now();
      return true;
    } catch (e) {
      console.error('Error saving groups to database:', e);
      return false;
    }
  },

  // Delete a duty group (Directly from Supabase Cloud DB and update cache immediately)
  deleteGroup: async (groupId: string, remainingGroups: DutyGroup[]): Promise<boolean> => {
    try {
      const { error } = await supabase.from('duty_groups').delete().eq('id', groupId);
      if (error) {
        console.error('Supabase duty_groups delete failed:', error.message);
        return false;
      }
      const sorted = sortDutyGroups(remainingGroups);
      saveLocalGroups(sorted);
      cachedGroups = sorted;
      lastGroupsFetch = Date.now();
      return true;
    } catch (e) {
      console.error('Error deleting group from database:', e);
      return false;
    }
  },

  // Fetch duty schedule (Supports multi-year schedules with explicit high row limit)
  getSchedule: async (forceRefresh = false): Promise<DutySchedule[]> => {
    const now = Date.now();
    if (!forceRefresh && cachedSchedule && (now - lastScheduleFetch < CACHE_TTL_MS)) {
      return cachedSchedule;
    }

    try {
      const PAGE_SIZE = 1000;
      const allRows: DutySchedule[] = [];
      let from = 0;

      while (true) {
        const { data, error } = await supabase
          .from('duty_schedule')
          .select('*')
          .order('date', { ascending: true })
          .range(from, from + PAGE_SIZE - 1);

        if (error) {
          console.error('Supabase duty_schedule failed, using local cache:', error.message);
          return allRows.length > 0 ? allRows : getLocalSchedule();
        }

        if (!data || data.length === 0) break;
        allRows.push(...(data as DutySchedule[]));
        if (data.length < PAGE_SIZE) break;
        from += PAGE_SIZE;
      }

      if (allRows.length > 0) {
        saveLocalSchedule(allRows);
        cachedSchedule = allRows;
        lastScheduleFetch = now;
        return allRows;
      }

      const localSched = getLocalSchedule();
      if (localSched && localSched.length > 0) {
        const success = await dutyService.saveScheduleBatch(localSched);
        if (success) return localSched;
      }

      return [];
    } catch (e) {
      console.error('Error in getSchedule service:', e);
      return getLocalSchedule();
    }
  },

  // Save single schedule item (Directly to Supabase Cloud DB and update cache immediately)
  saveScheduleItem: async (item: DutySchedule): Promise<boolean> => {
    try {
      if (item.group_id) {
        const { error } = await supabase.from('duty_schedule').upsert({
          date: item.date,
          group_id: item.group_id,
          notes: item.notes || ''
        });
        if (error) {
          console.error('Supabase duty_schedule upsert failed:', error.message);
          return false;
        }
      } else {
        const { error } = await supabase.from('duty_schedule').delete().eq('date', item.date);
        if (error) {
          console.error('Supabase duty_schedule delete failed:', error.message);
          return false;
        }
      }

      const current = cachedSchedule || getLocalSchedule();
      const updated = current.filter(s => s.date !== item.date);
      if (item.group_id) {
        updated.push(item);
      }
      updated.sort((a, b) => a.date.localeCompare(b.date));
      saveLocalSchedule(updated);
      cachedSchedule = updated;
      lastScheduleFetch = Date.now();
      return true;
    } catch (e) {
      console.error('Error saving schedule item to database:', e);
      return false;
    }
  },

  // Auto assign duty rotation across ANY multi-month / multi-year range (e.g. full year 2027)
  // Fetches all day_configs for [startDate, endDate] directly from Supabase and uses pure local dates
  autoGenerateSchedule: async (
    startDate: string,
    endDate: string,
    newGroupIds: string[],
    workingDaysOnly: boolean,
    dayConfigs: Record<string, boolean>,
    startGroupIndex = 0
  ): Promise<DutySchedule[]> => {
    if (newGroupIds.length === 0) return cachedSchedule || getLocalSchedule();

    // Fetch existing schedule and full-range day_configs in parallel
    const [currentSchedule, rangeConfigsRes] = await Promise.all([
      dutyService.getSchedule(true),
      supabase
        .from('day_configs')
        .select('date, is_working_day')
        .gte('date', startDate)
        .lte('date', endDate)
    ]);

    const mergedDayConfigs: Record<string, boolean> = { ...dayConfigs };
    if (!rangeConfigsRes.error && rangeConfigsRes.data) {
      for (const cfg of rangeConfigsRes.data) {
        mergedDayConfigs[cfg.date] = cfg.is_working_day;
      }
    }

    const scheds: DutySchedule[] = [];
    const datesToDelete: string[] = [];
    const startObj = parseLocalDate(startDate);
    const endObj = parseLocalDate(endDate);

    let currentGroupIndex = ((startGroupIndex % newGroupIds.length) + newGroupIds.length) % newGroupIds.length;

    for (let d = new Date(startObj.getTime()); d <= endObj; d.setDate(d.getDate() + 1)) {
      const dateStr = formatLocalDate(d);
      const dayOfWeek = d.getDay();
      const isWorkingDay = mergedDayConfigs[dateStr] ?? (dayOfWeek !== 0 && dayOfWeek !== 6);

      if (!workingDaysOnly || isWorkingDay) {
        scheds.push({
          date: dateStr,
          group_id: newGroupIds[currentGroupIndex],
          notes: ''
        });
        currentGroupIndex = (currentGroupIndex + 1) % newGroupIds.length;
      } else {
        // Clear any stale assignments on non-working days inside the selected range
        datesToDelete.push(dateStr);
      }
    }

    const datesToDeleteSet = new Set(datesToDelete);
    const datesToOverwrite = new Set(scheds.map(s => s.date));

    // Perform batch deletes & chunked upserts in parallel chunks (no N+1 sequential calls)
    const dbOps: Promise<any>[] = [];

    if (datesToDelete.length > 0) {
      const chunkSize = 150;
      for (let i = 0; i < datesToDelete.length; i += chunkSize) {
        const chunk = datesToDelete.slice(i, i + chunkSize);
        dbOps.push(
          Promise.resolve(supabase.from('duty_schedule').delete().in('date', chunk)).then(({ error }) => {
            if (error) console.warn('Supabase batch delete warning:', error.message);
          })
        );
      }
    }

    if (scheds.length > 0) {
      const chunkSize = 200;
      for (let i = 0; i < scheds.length; i += chunkSize) {
        const chunk = scheds.slice(i, i + chunkSize);
        dbOps.push(
          Promise.resolve(supabase.from('duty_schedule').upsert(chunk)).then(({ error }) => {
            if (error) throw new Error(error.message);
          })
        );
      }
    }

    await Promise.all(dbOps);

    const merged = [
      ...currentSchedule.filter(s => !datesToOverwrite.has(s.date) && !datesToDeleteSet.has(s.date)),
      ...scheds
    ].sort((a, b) => a.date.localeCompare(b.date));

    saveLocalSchedule(merged);
    cachedSchedule = merged;
    lastScheduleFetch = Date.now();

    return merged;
  },

  // Save multiple schedule items in one batch (Directly to Supabase Cloud DB and update cache)
  saveScheduleBatch: async (items: DutySchedule[]): Promise<boolean> => {
    try {
      const chunkSize = 200;
      for (let i = 0; i < items.length; i += chunkSize) {
        const chunk = items.slice(i, i + chunkSize);
        const { error } = await supabase.from('duty_schedule').upsert(chunk);
        if (error) {
          console.error('Supabase batch upsert failed:', error.message);
          return false;
        }
      }

      const current = cachedSchedule || getLocalSchedule();
      const datesToOverwrite = new Set(items.map(s => s.date));
      const merged = [
        ...current.filter(s => !datesToOverwrite.has(s.date)),
        ...items
      ].sort((a, b) => a.date.localeCompare(b.date));
      saveLocalSchedule(merged);
      cachedSchedule = merged;
      lastScheduleFetch = Date.now();
      return true;
    } catch (e) {
      console.error('Error saving batch schedule to database:', e);
      return false;
    }
  }
};
