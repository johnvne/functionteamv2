import React, { useMemo, useState, useContext } from 'react';
import { Megaphone, CalendarClock, Shirt, PenLine, Pause, Play, Sparkles, Snowflake } from 'lucide-react';
import { User } from '../../../types';
import { ThemeContext } from '../../../App';
import {
  useDutyGroupsQuery,
  useDutyScheduleQuery,
  useEmployeesQuery,
} from '../../hooks/useSupabaseQueries';
import { getScheduleWindowInfo } from '../../services/supplyService';

interface TopAnnouncementBarProps {
  user: User;
  onNavigate: (path: string) => void;
}

const getLocalDateStr = (d: Date = new Date()): string => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatShortDate = (dateStr: string): string => {
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}`;
};

export const TopAnnouncementBar: React.FC<TopAnnouncementBarProps> = ({ user, onNavigate }) => {
  const { theme } = useContext(ThemeContext);
  const isTet = theme === 'tet';
  const isNoel = theme === 'noel';
  const [isPaused, setIsPaused] = useState(false);

  const { data: groupsData } = useDutyGroupsQuery();
  const { data: schedData } = useDutyScheduleQuery();
  const { data: employeesData } = useEmployeesQuery();

  const dutyGroups = groupsData || [];
  const dutySchedule = schedData || [];
  const employees = employeesData || [];

  const now = new Date();
  const todayStr = getLocalDateStr(now);

  const { dutyNotice, isTodayMyDuty } = useMemo(() => {
    const todayItem = dutySchedule.find((s) => s.date === todayStr);
    const todayGroup = todayItem ? dutyGroups.find((g) => g.id === todayItem.group_id) : null;

    if (todayGroup) {
      const members = employees
        .filter((emp) => todayGroup.member_ids?.includes(emp.id))
        .map((e) => e.name)
        .join(', ');
      const mine = Boolean(todayGroup.member_ids?.includes(user.id));

      return {
        isTodayMyDuty: mine,
        dutyNotice: mine
          ? `HÔM NAY ĐẾN LƯỢT BẠN TRỰC NHẬT (${formatShortDate(todayStr)}): ${todayGroup.name}${
              members ? ` — ${members}` : ''
            }`
          : `TRỰC NHẬT HÔM NAY (${formatShortDate(todayStr)}): ${todayGroup.name}${
              members ? ` — ${members}` : ''
            }`,
      };
    }

    // Fallback: tìm ca trực nhật sắp tới gần nhất nếu hôm nay nghỉ/chưa phân công
    const upcoming = dutySchedule
      .filter((s) => s.date > todayStr && s.group_id)
      .sort((a, b) => a.date.localeCompare(b.date))[0];
    const upcomingGroup = upcoming ? dutyGroups.find((g) => g.id === upcoming.group_id) : null;

    if (upcoming && upcomingGroup) {
      const members = employees
        .filter((emp) => upcomingGroup.member_ids?.includes(emp.id))
        .map((e) => e.name)
        .join(', ');
      const mineUpcoming = Boolean(upcomingGroup.member_ids?.includes(user.id));

      return {
        isTodayMyDuty: false,
        dutyNotice: `TRỰC NHẬT KẾ TIẾP (${formatShortDate(upcoming.date)}): ${upcomingGroup.name}${
          mineUpcoming ? ' (Nhóm của bạn)' : ''
        }${members ? ` — ${members}` : ''}`,
      };
    }

    return {
      isTodayMyDuty: false,
      dutyNotice: `TRỰC NHẬT HÔM NAY (${formatShortDate(todayStr)}): Chưa có lịch phân công`,
    };
  }, [dutySchedule, dutyGroups, employees, todayStr, user.id]);

  const uniformSchedule = useMemo(() => getScheduleWindowInfo('uniform', now), [todayStr]);
  const stationerySchedule = useMemo(() => getScheduleWindowInfo('stationery', now), [todayStr]);

  const uniformNotice = uniformSchedule.isCurrentMonthOpen
    ? `ĐỔI ĐỒNG PHỤC (Dép, Áo phòng sạch, Áo gile xanh): ĐANG MỞ đăng ký ${uniformSchedule.currentMonthLabel} — Hạn trước ngày 13 (còn ${uniformSchedule.daysRemaining} ngày)`
    : `ĐỔI ĐỒNG PHỤC: Đã chốt ${uniformSchedule.currentMonthLabel} (trước ngày 13) — Đang nhận đăng ký kỳ ${uniformSchedule.nextMonthLabel}`;

  const stationeryNotice = stationerySchedule.isCurrentMonthOpen
    ? `ĐĂNG KÝ VPP & THIẾT BỊ: ĐANG MỞ đề nghị ${stationerySchedule.currentMonthLabel} — Hạn trước ngày 20 (còn ${stationerySchedule.daysRemaining} ngày)`
    : `ĐĂNG KÝ VPP & THIẾT BỊ: Đã chốt ${stationerySchedule.currentMonthLabel} (trước ngày 20) — Đang nhận đề nghị kỳ ${stationerySchedule.nextMonthLabel}`;

  const items = [
    {
      id: 'duty',
      path: '/overtime',
      icon: isTodayMyDuty ? Sparkles : CalendarClock,
      highlight: isTodayMyDuty ? 'text-rose-300 font-extrabold' : 'text-amber-300 font-bold',
      text: dutyNotice,
    },
    {
      id: 'uniform',
      path: '/supplies',
      icon: Shirt,
      highlight: uniformSchedule.isCurrentMonthOpen ? 'text-emerald-300 font-bold' : 'text-sky-200 font-semibold',
      text: uniformNotice,
    },
    {
      id: 'vpp',
      path: '/supplies',
      icon: PenLine,
      highlight: stationerySchedule.isCurrentMonthOpen ? 'text-emerald-300 font-bold' : 'text-sky-200 font-semibold',
      text: stationeryNotice,
    },
  ];

  const barThemeClass = isTodayMyDuty
    ? 'bg-gradient-to-r from-rose-950 via-slate-900 to-rose-950 border-b border-rose-500/40'
    : isNoel
    ? 'bg-gradient-to-r from-[#091e32] via-[#0e3a2f] to-[#091e32] border-b border-sky-300/25'
    : isTet
    ? 'bg-gradient-to-r from-red-950 via-red-900 to-red-950 border-b border-amber-400/30'
    : 'bg-slate-900 border-b border-indigo-500/30';

  const badgeClass = isTodayMyDuty
    ? 'bg-rose-600 text-white'
    : isNoel
    ? 'bg-red-600 text-white'
    : isTet
    ? 'bg-amber-400 text-red-950'
    : 'bg-amber-400 text-slate-950';

  const renderTrack = (copyIndex: number) => (
    <div key={copyIndex} className="flex items-center shrink-0">
      {items.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={`${copyIndex}-${item.id}`}
            type="button"
            onClick={() => onNavigate(item.path)}
            className="inline-flex items-center gap-2 px-5 py-1 text-xs text-white/95 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer group"
          >
            <Icon className={`w-3.5 h-3.5 shrink-0 ${item.highlight}`} />
            <span className={`${item.highlight} group-hover:underline underline-offset-2`}>
              {item.text}
            </span>
            <span className="text-sky-200/35 pl-4 select-none" aria-hidden="true">
              {isNoel ? '❄' : '•'}
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div
      role="region"
      aria-label="Thông báo lịch trực nhật và đăng ký đồng phục, văn phòng phẩm"
      className={`fixed top-0 inset-x-0 z-[60] w-full h-9 flex items-center justify-between overflow-hidden select-none shadow-md ${barThemeClass}`}
    >
      {/* Left Fixed Attention Anchor */}
      <div
        className={`h-full px-3 md:px-4 flex items-center gap-1.5 text-[11px] font-extrabold tracking-wide uppercase shrink-0 z-10 shadow-md ${badgeClass}`}
      >
        {isNoel ? <Snowflake className="w-3.5 h-3.5 shrink-0" /> : <Megaphone className="w-3.5 h-3.5 shrink-0" />}
        <span>Chú ý</span>
      </div>

      {/* Continuous Marquee Track */}
      <div className="flex-1 overflow-hidden relative h-full flex items-center">
        <div className={`animate-marquee ${isPaused ? 'animate-marquee-paused' : ''}`}>
          {renderTrack(0)}
          {renderTrack(1)}
        </div>
      </div>

      {/* Right Pause/Play Control */}
      <button
        type="button"
        onClick={() => setIsPaused((p) => !p)}
        className="h-full px-3 flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition-colors shrink-0 border-l border-white/10"
        title={isPaused ? 'Tiếp tục chạy chữ' : 'Tạm dừng chạy chữ'}
        aria-label={isPaused ? 'Tiếp tục chạy thông báo' : 'Tạm dừng chạy thông báo'}
      >
        {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
      </button>
    </div>
  );
};
