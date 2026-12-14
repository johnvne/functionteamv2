
import React, { useEffect, useState, useMemo } from 'react';
import { supabase } from '../../lib/supabase';
import { BorrowRequest, User } from '../../../types';
import { Card } from '../ui/Card';
import * as XLSX from 'xlsx';
import { 
  History, Search, Calendar, Filter, X, 
  User as UserIcon, ShieldCheck, ChevronDown, 
  SlidersHorizontal, ChevronLeft, ChevronRight, 
  Loader2, RefreshCw, AlertCircle, ChevronsLeft, ChevronsRight,
  Undo2, CheckCircle2, AlertTriangle, FileSpreadsheet,
  Download, ListFilter, CalendarDays, Activity, 
  ArrowUpRight, Clock, Box, LayoutPanelLeft, Timer, PackageCheck, XCircle, RotateCcw, TrendingUp, Trash2
} from 'lucide-react';

import { useHistoryQuery } from '../../hooks/useSupabaseQueries';
import { queryClient, QUERY_KEYS, invalidateQueries } from '../../lib/queryClient';

interface HistoryLogProps {
  user: User;
}

interface ExtendedBorrowRequest extends BorrowRequest {
  approved_by?: string;
  rejected_by?: string;
  approved_at?: string;
  rejected_at?: string;
}

type QuickDateOption = 'custom' | 'today' | 'yesterday' | 'thisWeek' | '7days' | '30days' | '90days' | 'thisMonth';

const ITEMS_PER_PAGE = 10;

const Toast = ({ message, type, onClose }: { message: string, type: 'success' | 'error', onClose: () => void }) => {
  useEffect(() => {
    const timer = setTimeout(onClose, 4000);
    return () => clearTimeout(timer);
  }, [onClose]);

  return (
    <div 
      role="status"
      aria-live="polite"
      className={`fixed bottom-10 right-10 z-[100] ${type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'} text-white px-6 py-4 rounded-2xl shadow-2xl flex items-center gap-3 animate-fade-in-up border border-white/20 backdrop-blur-md`}
    >
      {type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
      <p className="text-xs font-black uppercase tracking-tight">{message}</p>
      <button onClick={onClose} className="ml-2 hover:bg-white/20 p-1 rounded-full active:scale-90" aria-label="Close notification"><X className="w-4 h-4"/></button>
    </div>
  );
};

export const HistoryLog: React.FC<HistoryLogProps> = ({ user }) => {
  const { data: historyData, isLoading: historyLoading, isFetching: isRefreshing, error: queryError, refetch: refetchHistory } = useHistoryQuery(user?.id, user?.role);
  const logs = (historyData || []) as ExtendedBorrowRequest[];
  const loading = historyLoading && logs.length === 0;
  const error = queryError ? "Không thể tải dữ liệu lịch sử." : null;
  const [reBorrowingId, setReBorrowingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string, type: 'success' | 'error' } | null>(null);
  
  const [searchText, setSearchText] = useState('');
  const [handlerFilter, setHandlerFilter] = useState(''); 
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [quickDate, setQuickDate] = useState<QuickDateOption>('custom');
  const [currentPage, setCurrentPage] = useState(1);

  const fetchHistory = async (_silent = false) => {
    await refetchHistory();
  };

  useEffect(() => { setCurrentPage(1); }, [searchText, handlerFilter, statusFilter, startDate, endDate]);

  const getHandlerName = (req: ExtendedBorrowRequest) => {
    if (req.status === 'approved' || req.status === 'returned') return req.approved_by || 'Quản lý';
    if (req.status === 'rejected') return req.rejected_by || 'Quản lý';
    return '-';
  };

  // Define getStatusBadge to resolve Error in file src/components/history/HistoryLog.tsx on line 359
  const getStatusBadge = (status: string) => {
    const configs: any = {
      pending: { color: 'bg-amber-50 text-amber-700 border-amber-100', icon: <Timer className="w-3 h-3" />, label: 'CHỜ DUYỆT' },
      approved: { color: 'bg-indigo-50 text-indigo-700 border-indigo-100', icon: <PackageCheck className="w-3 h-3" />, label: 'ĐANG MƯỢN' },
      returned: { color: 'bg-emerald-50 text-emerald-700 border-emerald-100', icon: <RotateCcw className="w-3 h-3" />, label: 'ĐÃ TRẢ' },
      rejected: { color: 'bg-rose-50 text-rose-700 border-rose-100', icon: <XCircle className="w-3 h-3" />, label: 'TỪ CHỐI' }
    };
    const c = configs[status] || configs.pending;
    return (
      <div className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-[9px] font-black border shadow-sm ${c.color}`}>
        {c.icon} {c.label}
      </div>
    );
  };

  const handleReBorrow = async (log: ExtendedBorrowRequest) => {
    setReBorrowingId(log.id);
    try {
      const { data: created, error } = await supabase
        .from('requests')
        .insert([{
          user_id: user.id, user_name: user.name, employee_id: user.employeeCode,
          tool_id: log.tool_id, tool_name: log.tool_name, borrow_date: new Date().toISOString(), status: 'pending'
        }])
        .select()
        .single();
      if (error) throw error;
      if (created) {
        queryClient.setQueriesData({ queryKey: QUERY_KEYS.historyAll }, (old: any) =>
          Array.isArray(old) ? [created, ...old] : old
        );
        queryClient.setQueriesData({ queryKey: QUERY_KEYS.requestsAll }, (old: any) =>
          Array.isArray(old) ? [created, ...old] : old
        );
      }
      setToast({ message: "Đã gửi yêu cầu mượn lại thành công!", type: 'success' });
      invalidateQueries.requests();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
    } catch (err: any) {
      setToast({ message: "Lỗi: " + err.message, type: 'error' });
    } finally {
      setReBorrowingId(null);
    }
  };

  // 3-month cutoff calculation
  const cutoffDate = useMemo(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - 3);
    return d;
  }, []);

  const formattedCutoffDate = useMemo(() => {
    return cutoffDate.toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  }, [cutoffDate]);

  // Cleanup modal states
  const [isCleanupModalOpen, setIsCleanupModalOpen] = useState(false);
  const [cleanupScope, setCleanupScope] = useState<'completed_only' | 'all'>('completed_only');
  const [includeOvertime, setIncludeOvertime] = useState(false);
  const [isDeletingOld, setIsDeletingOld] = useState(false);

  // Statistics for records older than 3 months
  const olderThan3MonthsLogs = useMemo(() => {
    const cutoffTime = cutoffDate.getTime();
    return logs.filter(log => {
      if (!log.borrow_date) return false;
      const t = new Date(log.borrow_date).getTime();
      return !isNaN(t) && t < cutoffTime;
    });
  }, [logs, cutoffDate]);

  const completedOlderLogs = useMemo(() => {
    return olderThan3MonthsLogs.filter(log => log.status === 'returned' || log.status === 'rejected');
  }, [olderThan3MonthsLogs]);

  const activeOlderLogs = useMemo(() => {
    return olderThan3MonthsLogs.filter(log => log.status === 'approved' || log.status === 'pending');
  }, [olderThan3MonthsLogs]);

  const countToDelete = cleanupScope === 'completed_only' ? completedOlderLogs.length : olderThan3MonthsLogs.length;

  const handleCleanOldHistory = async () => {
    if (user.role !== 'admin') {
      setToast({ message: "Chỉ tài khoản Quản trị viên mới có quyền dọn dẹp lịch sử!", type: 'error' });
      return;
    }
    setIsDeletingOld(true);
    try {
      const cutoffISO = cutoffDate.toISOString();
      const cutoffDateOnly = cutoffISO.split('T')[0];

      // Delete from requests
      let query = supabase.from('requests').delete().lt('borrow_date', cutoffISO);
      if (cleanupScope === 'completed_only') {
        query = query.in('status', ['returned', 'rejected']);
      }
      const { error: reqError } = await query;
      if (reqError) throw reqError;

      // Delete from ot_requests if option is toggled
      if (includeOvertime) {
        const { error: otError } = await supabase.from('ot_requests').delete().lt('date', cutoffDateOnly);
        if (otError) console.warn("Lỗi khi xóa OT cũ:", otError);
        invalidateQueries.overtime();
      }

      invalidateQueries.requests();
      window.dispatchEvent(new CustomEvent('refresh-counts'));

      setToast({
        message: `Đã dọn dẹp thành công các bản ghi lịch sử cũ hơn 3 tháng!`,
        type: 'success'
      });
      setIsCleanupModalOpen(false);
    } catch (err: any) {
      console.error("Clean old history error:", err);
      setToast({
        message: "Lỗi khi xóa lịch sử: " + (err.message || "Không rõ nguyên nhân"),
        type: 'error'
      });
    } finally {
      setIsDeletingOld(false);
    }
  };

  const filteredLogs = useMemo(() => {
    return logs.filter(log => {
      const searchLower = searchText.trim().toLowerCase();
      const handlerLower = handlerFilter.trim().toLowerCase();
      const matchesText = !searchLower || (log.user_name?.toLowerCase().includes(searchLower) || log.employee_id?.toLowerCase().includes(searchLower) || log.tool_name?.toLowerCase().includes(searchLower));
      const currentHandler = (getHandlerName(log) || '').toLowerCase();
      const matchesHandler = !handlerFilter || currentHandler.includes(handlerLower);
      const matchesStatus = statusFilter === 'all' || log.status === statusFilter;
      const logBorrowDate = new Date(log.borrow_date.split('T')[0]);
      const filterStartDate = startDate ? new Date(startDate) : null;
      const filterEndDate = endDate ? new Date(endDate) : null;
      const matchesDateRange = (!filterStartDate || logBorrowDate >= filterStartDate) && (!filterEndDate || logBorrowDate <= filterEndDate);
      return matchesText && matchesHandler && matchesStatus && matchesDateRange;
    });
  }, [logs, searchText, handlerFilter, statusFilter, startDate, endDate]);

  const summaryStats = useMemo(() => ({
    total: filteredLogs.length,
    pending: filteredLogs.filter(l => l.status === 'pending').length,
    borrowing: filteredLogs.filter(l => l.status === 'approved').length,
    completed: filteredLogs.filter(l => l.status === 'returned' || l.status === 'rejected').length
  }), [filteredLogs]);

  const handleExportExcel = () => {
    if (filteredLogs.length === 0) return alert("Không có dữ liệu để xuất.");
    const exportData = filteredLogs.map(log => ({
      'Người mượn': log.user_name, 'Mã nhân viên': log.employee_id, 'Thiết bị': log.tool_name,
      'Ngày mượn': new Date(log.borrow_date).toLocaleString('vi-VN'),
      'Ngày trả': log.returned_at ? new Date(log.returned_at).toLocaleString('vi-VN') : 'Chưa trả',
      'Người xử lý': getHandlerName(log),
      'Trạng thái': log.status === 'approved' ? 'Đang mượn' : log.status === 'returned' ? 'Đã trả' : log.status === 'rejected' ? 'Từ chối' : 'Chờ duyệt'
    }));
    const worksheet = XLSX.utils.json_to_sheet(exportData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, "LichSuMuonTra");
    XLSX.writeFile(workbook, `Lich_su_muon_tra_${new Date().getTime()}.xlsx`);
  };

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / ITEMS_PER_PAGE));
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const currentLogs = filteredLogs.slice(startIndex, startIndex + ITEMS_PER_PAGE);

  const handlePageChange = (newPage: number) => {
    if (newPage >= 1 && newPage <= totalPages) {
      setCurrentPage(newPage);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleQuickDate = (option: QuickDateOption) => {
    setQuickDate(option);
    const today = new Date();
    const formatDate = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    let start = new Date(); let end = new Date();
    switch (option) {
        case 'yesterday': start.setDate(today.getDate() - 1); end.setDate(today.getDate() - 1); break;
        case 'thisWeek': const day = today.getDay(); const diff = today.getDate() - day + (day === 0 ? -6 : 1); start = new Date(today.setDate(diff)); end = new Date(); break;
        case '7days': start.setDate(today.getDate() - 7); break;
        case '30days': start.setDate(today.getDate() - 30); break;
        case '90days': start.setDate(today.getDate() - 90); break;
        case 'thisMonth': start = new Date(today.getFullYear(), today.getMonth(), 1); end = new Date(today.getFullYear(), today.getMonth() + 1, 0); break;
        case 'today': default: break; 
    }
    setStartDate(formatDate(start)); setEndDate(formatDate(end));
  };

  // Define handleManualDateChange to resolve Error in file src/components/history/HistoryLog.tsx on line 273 and 275
  const handleManualDateChange = (type: 'start' | 'end', value: string) => {
    setQuickDate('custom');
    if (type === 'start') setStartDate(value);
    else setEndDate(value);
  };

  const clearFilters = () => {
    setSearchText(''); setHandlerFilter(''); setStartDate(''); setEndDate(''); setStatusFilter('all'); setQuickDate('custom'); setCurrentPage(1);
  };

  const activeFiltersCount = [searchText.trim(), handlerFilter.trim(), startDate, endDate, statusFilter !== 'all'].filter(Boolean).length;

  return (
    <div className="space-y-4 md:space-y-6 animate-fade-in pb-10 max-w-7xl mx-auto">
       {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

       {/* Header Panel */}
       <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 md:p-8 rounded-[2.5rem] shadow-xl border border-gray-100">
            <div className="flex items-center gap-4">
                <div className="p-4 bg-indigo-600 rounded-[1.8rem] shadow-xl shadow-indigo-100 text-white">
                    <History className="w-8 h-8" />
                </div>
                <div>
                    <h2 className="text-xl md:text-2xl font-black text-gray-900 tracking-tight leading-none italic uppercase">Lịch sử hoạt động</h2>
                    <p className="text-[10px] text-gray-400 font-black uppercase tracking-[0.2em] mt-1 opacity-70">Hồ sơ tra cứu mượn trả thiết bị</p>
                </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
                {user.role === 'admin' && (
                  <button 
                    onClick={() => setIsCleanupModalOpen(true)} 
                    className="flex items-center justify-center gap-2 px-5 py-4 bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white rounded-2xl text-[9px] font-black uppercase tracking-widest transition-all border border-rose-100 shadow-sm active:scale-95 group"
                    title="Dọn dẹp các bản ghi mượn trả cũ hơn 3 tháng"
                  >
                    <Trash2 className="w-4 h-4 text-rose-500 group-hover:text-white transition-colors" />
                    <span>Dọn dẹp &gt; 3 tháng</span>
                    {completedOlderLogs.length > 0 && (
                      <span className="ml-1 px-1.5 py-0.5 bg-rose-200 group-hover:bg-rose-700 text-rose-800 group-hover:text-white rounded-full text-[8px] font-bold">
                        {completedOlderLogs.length}
                      </span>
                    )}
                  </button>
                )}
                <button onClick={handleExportExcel} className="flex-1 md:flex-none flex items-center justify-center gap-2 px-6 py-4 bg-emerald-50 text-emerald-600 rounded-2xl text-[9px] font-black uppercase tracking-widest transition-all border border-emerald-100 hover:bg-emerald-600 hover:text-white shadow-sm active:scale-95"><FileSpreadsheet className="w-4 h-4"/> Xuất Excel</button>
                <button onClick={() => fetchHistory(true)} className="p-4 bg-gray-50 hover:bg-gray-100 text-gray-400 rounded-2xl transition-all border border-gray-100 shadow-sm active:scale-95" title="Làm mới">
                  {isRefreshing ? <Loader2 className="w-5 h-5 animate-spin"/> : <RefreshCw className="w-5 h-5"/>}
                </button>
            </div>
       </div>

       {/* Summary Stats Cards */}
       <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 md:gap-6">
          <Card className="p-5 md:p-6 border-none bg-white shadow-sm rounded-[1.5rem] md:rounded-[2rem] flex flex-col justify-between">
            <div className="flex justify-between items-start mb-2">
              <div className="p-2.5 bg-purple-100 text-purple-600 rounded-lg"><LayoutPanelLeft className="w-5 h-5"/></div>
              <span className="text-[8px] md:text-[10px] font-black text-purple-400 uppercase tracking-widest">Tổng lượt</span>
            </div>
            <p className="text-xl md:text-3xl font-black text-gray-900 tabular-nums">{summaryStats.total}</p>
          </Card>
          <Card className="p-5 md:p-6 border-none bg-white shadow-sm rounded-[1.5rem] md:rounded-[2rem] flex flex-col justify-between">
            <div className="flex justify-between items-start mb-2">
              <div className="p-2.5 bg-amber-100 text-amber-600 rounded-lg"><Clock className="w-5 h-5"/></div>
              <span className="text-[8px] md:text-[10px] font-black text-amber-400 uppercase tracking-widest">Chờ duyệt</span>
            </div>
            <p className="text-xl md:text-3xl font-black text-gray-900 tabular-nums">{summaryStats.pending}</p>
          </Card>
          <Card className="p-5 md:p-6 border-none bg-white shadow-sm rounded-[1.5rem] md:rounded-[2rem] flex flex-col justify-between">
            <div className="flex justify-between items-start mb-2">
              <div className="p-2.5 bg-indigo-100 text-indigo-600 rounded-lg"><Box className="w-5 h-5"/></div>
              <span className="text-[8px] md:text-[10px] font-black text-indigo-400 uppercase tracking-widest">Đang mượn</span>
            </div>
            <p className="text-xl md:text-3xl font-black text-gray-900 tabular-nums">{summaryStats.borrowing}</p>
          </Card>
          <Card className="p-5 md:p-6 border-none bg-white shadow-sm rounded-[1.5rem] md:rounded-[2rem] flex flex-col justify-between">
            <div className="flex justify-between items-start mb-2">
              <div className="p-2.5 bg-emerald-100 text-emerald-600 rounded-lg"><CheckCircle2 className="w-5 h-5"/></div>
              <span className="text-[8px] md:text-[10px] font-black text-emerald-400 uppercase tracking-widest">Hoàn thành</span>
            </div>
            <p className="text-xl md:text-3xl font-black text-gray-900 tabular-nums">{summaryStats.completed}</p>
          </Card>
       </div>

       {/* Filter Card */}
       <Card className="p-6 md:p-8 overflow-visible border-none shadow-xl rounded-[2.5rem] md:rounded-[3rem] bg-white">
            <div className="space-y-6">
                <div className="flex items-center justify-between">
                    <h3 className="text-[9px] md:text-[11px] font-black text-gray-600 flex items-center gap-2 uppercase tracking-[0.15em]">
                        <SlidersHorizontal className="w-3.5 h-3.5 text-indigo-600" /> Bộ lọc lịch sử
                    </h3>
                    {activeFiltersCount > 0 && (
                        <button onClick={clearFilters} className="text-[9px] text-rose-600 font-black uppercase tracking-widest flex items-center gap-1 hover:underline"><X className="w-3 h-3" /> Xóa lọc</button>
                    )}
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                    <div className="xl:col-span-4 space-y-4">
                        <label className="block text-[9px] font-black text-gray-600 uppercase tracking-widest ml-1">Chọn nhanh khoảng thời gian</label>
                        <div className="grid grid-cols-3 md:grid-cols-4 gap-2">
                             {[
                               {id: 'today', l: 'H.Nay'}, {id: 'yesterday', l: 'H.Qua'}, {id: 'thisWeek', l: 'Tuần này'}, 
                               {id: '7days', l: '7 ngày'}, {id: '30days', l: '30 ngày'}, {id: '90days', l: '90 ngày'}, {id: 'thisMonth', l: 'Tháng này'}
                             ].map((btn) => (
                                <button key={btn.id} onClick={() => handleQuickDate(btn.id as QuickDateOption)} className={`px-2 py-2.5 text-[8px] font-black uppercase tracking-widest rounded-lg border-2 transition-all shadow-sm active:scale-95 ${quickDate === btn.id ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-500 border-gray-100 hover:border-indigo-200'}`}>
                                    {btn.l}
                                </button>
                             ))}
                        </div>
                    </div>

                    <div className="xl:col-span-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                        <div className="space-y-2">
                            <label htmlFor="startDate" className="block text-[9px] font-black text-gray-800 uppercase tracking-widest ml-1">Tùy chỉnh ngày mượn</label>
                            <div className="flex items-center gap-2">
                                <input id="startDate" type="date" value={startDate} onChange={e => handleManualDateChange('start', e.target.value)} className="w-full px-3 py-3 bg-gray-50 border border-gray-100 rounded-xl text-xs font-black text-gray-900 focus:ring-2 focus:ring-indigo-600/10 outline-none shadow-inner"/>
                                <span className="text-indigo-600 font-black text-[10px] uppercase">đến</span>
                                <input id="endDate" type="date" value={endDate} onChange={e => handleManualDateChange('end', e.target.value)} className="w-full px-3 py-3 bg-gray-50 border border-gray-100 rounded-xl text-xs font-black text-gray-900 focus:ring-2 focus:ring-indigo-600/10 outline-none shadow-inner"/>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <label htmlFor="statusFilter" className="block text-[9px] font-black text-gray-800 uppercase tracking-widest ml-1">Trạng thái xử lý</label>
                            <div className="flex flex-col gap-2">
                                <div className="relative">
                                    <select id="statusFilter" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="w-full px-4 py-3 bg-gray-50 border border-gray-100 rounded-xl text-[10px] font-black uppercase text-gray-900 outline-none cursor-pointer appearance-none shadow-inner">
                                        <option value="all">TẤT CẢ TRẠNG THÁI</option>
                                        <option value="pending">CHỜ DUYỆT</option>
                                        <option value="approved">ĐANG MƯỢN</option>
                                        <option value="returned">ĐÃ TRẢ</option>
                                        <option value="rejected">TỪ CHỐI</option>
                                    </select>
                                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                                </div>
                                <div className="relative group">
                                    <ShieldCheck className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-3.5 h-3.5" />
                                    <input type="text" value={handlerFilter} onChange={e => setHandlerFilter(e.target.value)} placeholder="Người xử lý..." className="w-full pl-9 pr-4 py-3 bg-gray-50 border border-gray-100 rounded-xl text-[10px] font-black text-gray-900 outline-none shadow-inner uppercase placeholder:text-gray-400"/>
                                </div>
                            </div>
                        </div>

                        <div className="space-y-2">
                            <label htmlFor="searchText" className="block text-[9px] font-black text-gray-800 uppercase tracking-widest ml-1">Tìm nội dung nhanh</label>
                            <div className="relative group h-[calc(100%-24px)]">
                                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                                <input id="searchText" type="text" value={searchText} onChange={e => setSearchText(e.target.value)} placeholder="Tên, mã NV, thiết bị..." className="w-full h-full pl-12 pr-4 py-4 bg-gray-50 border border-gray-100 rounded-2xl text-[11px] font-black text-gray-900 outline-none focus:ring-4 focus:ring-indigo-500/10 transition-all shadow-inner uppercase placeholder:text-gray-400" />
                            </div>
                        </div>
                    </div>
                </div>
            </div>
       </Card>

       {/* History Table */}
       <Card className="p-0 overflow-hidden border-none shadow-xl rounded-[2.5rem] md:rounded-[3rem] bg-white">
            <div className="overflow-x-auto w-full no-scrollbar">
                <table className="w-full text-left border-collapse">
                    <thead>
                        <tr className="bg-gray-50/80 border-b border-gray-100">
                            <th className="px-6 md:px-10 py-4 md:py-6 text-[8px] md:text-[10px] font-black uppercase tracking-widest text-gray-500">Thành viên</th>
                            <th className="px-6 md:px-10 py-4 md:py-6 text-[8px] md:text-[10px] font-black uppercase tracking-widest text-gray-500">Thiết bị</th>
                            <th className="px-6 md:px-10 py-4 md:py-6 text-[8px] md:text-[10px] font-black uppercase tracking-widest text-gray-500">Thời gian</th>
                            <th className="px-6 md:px-10 py-4 md:py-6 text-[8px] md:text-[10px] font-black uppercase tracking-widest text-gray-500">Phê duyệt bởi</th>
                            <th className="px-6 md:px-10 py-4 md:py-6 text-center text-[8px] md:text-[10px] font-black uppercase tracking-widest text-gray-500">Trạng thái</th>
                            <th className="px-6 md:px-10 py-4 md:py-6 text-right text-[8px] md:text-[10px] font-black uppercase tracking-widest text-gray-500">Hành động</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-50">
                        {loading ? (
                            <tr><td colSpan={6} className="px-10 py-32 text-center animate-fade-in"><Loader2 className="w-10 h-10 animate-spin text-indigo-600 mx-auto opacity-20" /></td></tr>
                        ) : currentLogs.length === 0 ? (
                            <tr><td colSpan={6} className="px-10 py-32 text-center text-gray-300 font-black italic uppercase tracking-widest opacity-50 animate-fade-in">Không có kết quả phù hợp</td></tr>
                        ) : (
                            currentLogs.map((item) => (
                                <tr key={item.id} className="hover:bg-indigo-50/20 transition-all duration-300 group">
                                    <td className="px-6 md:px-10 py-4 md:py-6">
                                        <div className="flex items-center gap-3">
                                            <div className="w-8 h-8 md:w-10 md:h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-black text-xs md:text-sm border-2 border-indigo-400">
                                                {item.user_name?.charAt(0)}
                                            </div>
                                            <div>
                                                <div className="font-black text-gray-900 text-[11px] md:text-[13px] uppercase tracking-tighter">{item.user_name}</div>
                                                <div className="text-[7px] md:text-[9px] text-gray-500 font-black uppercase tracking-widest mt-0.5">{item.employee_id}</div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 md:px-10 py-4 md:py-6">
                                        <span className="font-black text-gray-900 text-[11px] md:text-[13px] uppercase tracking-tight">{item.tool_name}</span>
                                    </td>
                                    <td className="px-6 md:px-10 py-4 md:py-6">
                                        <div className="text-gray-900 font-black text-[10px] md:text-xs">M: {new Date(item.borrow_date).toLocaleDateString('vi-VN')}</div>
                                        {item.returned_at && (
                                            <div className="text-indigo-600 font-black text-[10px] md:text-xs mt-1">T: {new Date(item.returned_at).toLocaleDateString('vi-VN')}</div>
                                        )}
                                    </td>
                                    <td className="px-6 md:px-10 py-4 md:py-6">
                                        <div className="flex items-center gap-1.5 text-[8px] md:text-[10px] font-black text-gray-800 uppercase">
                                            <ShieldCheck className="w-3 h-3 text-indigo-600" /> {getHandlerName(item)}
                                        </div>
                                    </td>
                                    <td className="px-6 md:px-10 py-4 md:py-6 text-center">
                                        {getStatusBadge(item.status)}
                                    </td>
                                    <td className="px-6 md:px-10 py-4 md:py-6 text-right">
                                        {(item.status === 'returned' || item.status === 'rejected') ? (
                                            <button onClick={() => handleReBorrow(item)} disabled={reBorrowingId === item.id} className="inline-flex items-center gap-1.5 px-3 py-2 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-lg text-[9px] font-black uppercase hover:bg-indigo-600 hover:text-white transition-all disabled:opacity-50 active:scale-95">
                                                {reBorrowingId === item.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Undo2 className="w-3.5 h-3.5" />}
                                                Mượn lại
                                            </button>
                                        ) : (
                                            <span className="text-gray-200 font-black text-[9px]">N/A</span>
                                        )}
                                    </td>
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>
            
            {/* Pagination Footer */}
            {filteredLogs.length > 0 && (
                <div className="bg-gray-50 border-t border-gray-100 p-6 md:p-10 flex flex-col sm:flex-row items-center justify-between gap-6 rounded-b-[2.5rem] md:rounded-b-[3rem]">
                    <div className="text-[9px] md:text-[11px] text-gray-500 font-black uppercase tracking-widest">
                      Hiển thị <span className="text-gray-900 font-black">{startIndex + 1}-{Math.min(filteredLogs.length, startIndex + ITEMS_PER_PAGE)}</span> trên {filteredLogs.length}
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={() => handlePageChange(currentPage - 1)} disabled={currentPage === 1} className="p-2.5 rounded-xl border border-gray-200 bg-white text-gray-800 disabled:opacity-30 hover:bg-indigo-50 transition-all active:scale-95"><ChevronLeft className="w-5 h-5" /></button>
                      <div className="flex items-center gap-1">
                        {Array.from({ length: totalPages }, (_, i) => i + 1).filter(p => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1).map((p, idx, arr) => (
                             <React.Fragment key={p}>
                                {idx > 0 && arr[idx-1] !== p - 1 && <span className="text-gray-300 px-1 font-bold">...</span>}
                                <button onClick={() => handlePageChange(p)} className={`w-9 h-9 md:w-11 md:h-11 rounded-xl text-[10px] font-black transition-all border-2 ${currentPage === p ? 'bg-indigo-600 text-white border-indigo-600 shadow-lg' : 'bg-white text-gray-500 border-gray-100 hover:bg-gray-50'}`}>{p}</button>
                             </React.Fragment>
                        ))}
                      </div>
                      <button onClick={() => handlePageChange(currentPage + 1)} disabled={currentPage === totalPages} className="p-2.5 rounded-xl border border-gray-100 bg-white text-gray-800 disabled:opacity-30 hover:bg-indigo-50 transition-all active:scale-95"><ChevronRight className="w-5 h-5" /></button>
                    </div>
                </div>
            )}
        </Card>

        {/* Modal xác nhận dọn dẹp lịch sử cũ hơn 3 tháng */}
        {isCleanupModalOpen && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4 animate-fade-in">
            <div className="bg-white rounded-[2.5rem] shadow-2xl max-w-lg w-full p-6 md:p-8 border border-slate-100 animate-zoom-in relative">
              <div className="flex items-center justify-between pb-4 border-b border-gray-100">
                <div className="flex items-center gap-3">
                  <div className="p-3 bg-rose-100 text-rose-600 rounded-2xl">
                    <Trash2 className="w-6 h-6" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-gray-900 tracking-tight uppercase">Dọn dẹp lịch sử cũ</h3>
                    <p className="text-[10px] text-gray-400 font-bold uppercase tracking-wider">Xóa dữ liệu cũ quá 3 tháng</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsCleanupModalOpen(false)}
                  disabled={isDeletingOld}
                  className="p-2 hover:bg-gray-100 rounded-xl text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="py-5 space-y-4">
                {/* Thời gian mốc 3 tháng */}
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-between">
                  <div>
                    <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 block">Mốc thời gian (3 tháng trước)</span>
                    <span className="text-xs font-black text-slate-800">Trước ngày: {formattedCutoffDate}</span>
                  </div>
                  <span className="px-3 py-1 bg-amber-100 text-amber-700 rounded-full text-[10px] font-black uppercase">
                    &gt; 90 ngày
                  </span>
                </div>

                {/* Thống kê bản ghi */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-4 bg-emerald-50/60 rounded-2xl border border-emerald-100">
                    <span className="text-[9px] font-black uppercase text-emerald-600 block">Đã hoàn tất</span>
                    <span className="text-xl font-black text-emerald-700">{completedOlderLogs.length}</span>
                    <span className="text-[9px] text-emerald-500 block">đã trả / từ chối</span>
                  </div>
                  <div className="p-4 bg-amber-50/60 rounded-2xl border border-amber-100">
                    <span className="text-[9px] font-black uppercase text-amber-600 block">Chưa hoàn tất</span>
                    <span className="text-xl font-black text-amber-700">{activeOlderLogs.length}</span>
                    <span className="text-[9px] text-amber-500 block">đang mượn / chờ duyệt</span>
                  </div>
                </div>

                {/* Tùy chọn phạm vi xóa */}
                <div className="space-y-2.5 pt-2">
                  <label className="text-[10px] font-black uppercase tracking-wider text-slate-600 block">
                    Phạm vi xóa:
                  </label>
                  
                  <label className="flex items-start gap-3 p-3.5 bg-gray-50 hover:bg-indigo-50/40 rounded-2xl border border-gray-100 cursor-pointer transition-colors">
                    <input
                      type="radio"
                      name="cleanupScope"
                      checked={cleanupScope === 'completed_only'}
                      onChange={() => setCleanupScope('completed_only')}
                      className="mt-0.5 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="text-xs">
                      <span className="font-black text-gray-900 block">Chỉ xóa đơn đã hoàn tất ({completedOlderLogs.length} đơn)</span>
                      <span className="text-[10px] text-gray-500">Khuyên dùng: Chỉ xóa các đơn đã hoàn trả hoặc bị từ chối, giữ nguyên các đơn đang mượn.</span>
                    </div>
                  </label>

                  <label className="flex items-start gap-3 p-3.5 bg-gray-50 hover:bg-rose-50/40 rounded-2xl border border-gray-100 cursor-pointer transition-colors">
                    <input
                      type="radio"
                      name="cleanupScope"
                      checked={cleanupScope === 'all'}
                      onChange={() => setCleanupScope('all')}
                      className="mt-0.5 text-rose-600 focus:ring-rose-500"
                    />
                    <div className="text-xs">
                      <span className="font-black text-rose-900 block">Xóa tất cả bản ghi cũ quá 3 tháng ({olderThan3MonthsLogs.length} đơn)</span>
                      <span className="text-[10px] text-gray-500">Bao gồm cả các đơn mượn cũ chưa hoàn trả.</span>
                    </div>
                  </label>

                  {/* Tùy chọn xóa cả Overtime */}
                  <label className="flex items-center gap-3 p-3.5 bg-indigo-50/30 rounded-2xl border border-indigo-100/60 cursor-pointer transition-colors">
                    <input
                      type="checkbox"
                      checked={includeOvertime}
                      onChange={(e) => setIncludeOvertime(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500"
                    />
                    <span className="text-xs font-black text-indigo-900">
                      Xóa cả các ca đăng ký tăng ca (OT) cũ hơn 3 tháng
                    </span>
                  </label>
                </div>

                {/* Cảnh báo */}
                <div className="flex items-center gap-2 p-3 bg-rose-50 text-rose-700 rounded-xl border border-rose-100 text-[10px] font-bold">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>Hành động này sẽ xóa vĩnh viễn dữ liệu khỏi hệ thống và không thể khôi phục.</span>
                </div>
              </div>

              {/* Action buttons */}
              <div className="flex items-center justify-end gap-3 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsCleanupModalOpen(false)}
                  disabled={isDeletingOld}
                  className="px-5 py-3 rounded-xl border border-gray-200 text-xs font-black text-gray-600 hover:bg-gray-50 transition-colors uppercase tracking-wider"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={handleCleanOldHistory}
                  disabled={isDeletingOld || countToDelete === 0}
                  className="flex items-center gap-2 px-6 py-3 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-black uppercase tracking-wider shadow-lg shadow-rose-200 transition-all disabled:opacity-50 active:scale-95"
                >
                  {isDeletingOld ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                  {isDeletingOld ? "Đang dọn dẹp..." : `Xóa ${countToDelete} bản ghi`}
                </button>
              </div>
            </div>
          </div>
        )}
    </div>
  );
};
