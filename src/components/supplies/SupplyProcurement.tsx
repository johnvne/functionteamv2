import React, { useState, useMemo, useContext } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import { User, SupplyRequest, SupplyRequestCategory, SupplyRequestStatus } from '../../../types';
import { Card } from '../ui/Card';
import { ThemeContext } from '../../../App';
import { useSupplyRequestsQuery, useEmployeesQuery } from '../../hooks/useSupabaseQueries';
import { queryClient, QUERY_KEYS, invalidateQueries } from '../../lib/queryClient';
import {
  supplyService,
  UNIFORM_ITEMS,
  STATIONERY_SUGGESTIONS,
  REGULATION_DOC_IMAGE,
  getScheduleWindowInfo,
  formatMonthLabel,
} from '../../services/supplyService';
import {
  FileSpreadsheet,
  Plus,
  Search,
  Check,
  X,
  Trash2,
  Loader2,
  RefreshCw,
  CheckCircle2,
  Clock,
  PackageCheck,
  XCircle,
  AlertTriangle,
  ChevronDown,
  Pencil,
  UserCheck,
  ShoppingBag,
  BookOpen,
  ZoomIn,
  FileText,
  ShieldCheck,
} from 'lucide-react';

interface SupplyProcurementProps {
  user: User;
}

interface DraftLineItem {
  id: string;
  item_name: string;
  quantity: number;
  unit: string;
}

type MainTab = 'vpp' | 'uniform' | 'policy';

const ITEMS_PER_PAGE = 12;

const CATEGORY_LABELS: Record<SupplyRequestCategory, string> = {
  uniform: 'Đồng phục',
  stationery: 'Văn phòng phẩm',
  equipment: 'Thiết bị',
};

const UNIT_OPTIONS = ['Cái', 'Hộp', 'Ram', 'Cuộn', 'Quyển', 'Bộ', 'Chiếc', 'Gói', 'Vỉ', 'Tập', 'Đôi', 'Áo'];

export const SupplyProcurement: React.FC<SupplyProcurementProps> = ({ user }) => {
  const { theme } = useContext(ThemeContext);
  const isTet = theme === 'tet';
  const isNoel = theme === 'noel';
  const isAdmin = user.role === 'admin';

  const {
    data: requestsData,
    isLoading: requestsLoading,
    isFetching: isRefreshing,
    refetch: refetchSupplies,
  } = useSupplyRequestsQuery(user?.id, user?.role);

  const { data: employeesData } = useEmployeesQuery();
  const employees = employeesData || [];

  const allRequests = requestsData || [];
  const loading = requestsLoading && allRequests.length === 0;

  // Schedule windows
  const now = new Date();
  const uniformSchedule = useMemo(() => getScheduleWindowInfo('uniform', now), [now.toDateString()]);
  const stationerySchedule = useMemo(() => getScheduleWindowInfo('stationery', now), [now.toDateString()]);

  // Main workspace tabs: Shared VPP/Equipment vs Uniform History
  const [mainTab, setMainTab] = useState<MainTab>('vpp');
  const [onlyMine, setOnlyMine] = useState<boolean>(false);
  const [vppSubFilter, setVppSubFilter] = useState<'all' | 'stationery' | 'equipment'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterStatus, setFilterStatus] = useState<'all' | SupplyRequestStatus>('all');
  const [filterMonth, setFilterMonth] = useState<string>('all');
  const [currentPage, setCurrentPage] = useState(1);

  // Action feedback
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  // Create Modal state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [modalCategory, setModalCategory] = useState<SupplyRequestCategory>('stationery');
  const [selectedUniformId, setSelectedUniformId] = useState<string>(UNIFORM_ITEMS[0].id);
  const [uniformSize, setUniformSize] = useState<string>(UNIFORM_ITEMS[0].defaultSize);
  const [uniformQty, setUniformQty] = useState<number>(1);
  const [draftItems, setDraftItems] = useState<DraftLineItem[]>([
    { id: 'line-1', item_name: '', quantity: 1, unit: 'Hộp' },
  ]);
  const [targetMonth, setTargetMonth] = useState<string>(stationerySchedule.recommendedMonthKey);
  const [reason, setReason] = useState<string>('');
  const [targetUserId, setTargetUserId] = useState<string>(user.id);
  const [autoApproveByAdmin, setAutoApproveByAdmin] = useState<boolean>(isAdmin);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Admin Edit Modal state
  const [editingReq, setEditingReq] = useState<SupplyRequest | null>(null);
  const [editItemName, setEditItemName] = useState('');
  const [editSize, setEditSize] = useState('');
  const [editQty, setEditQty] = useState(1);
  const [editUnit, setEditUnit] = useState('Cái');
  const [editMonth, setEditMonth] = useState('');
  const [editStatus, setEditStatus] = useState<SupplyRequestStatus>('pending');
  const [editCompletedDate, setEditCompletedDate] = useState('');
  const [editReason, setEditReason] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Admin Old-Data Cleanup Modal state
  const [isCleanupOpen, setIsCleanupOpen] = useState(false);
  const [cleanupMonths, setCleanupMonths] = useState<3 | 6 | 12>(3);
  const [cleanupScope, setCleanupScope] = useState<'finished' | 'all'>('finished');
  const [cleanupCategory, setCleanupCategory] = useState<'all' | 'vpp' | 'uniform'>('all');
  const [isCleaning, setIsCleaning] = useState(false);

  // Image Lightbox state
  const [previewImage, setPreviewImage] = useState<{
    url: string;
    title: string;
    subtitle?: string;
  } | null>(null);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const showToast = (message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Create Modal Handlers
  const openCreateModal = (defaultCat?: SupplyRequestCategory, presetUniformId?: string) => {
    const cat = defaultCat || (mainTab === 'uniform' ? 'uniform' : 'stationery');
    const schedule = cat === 'uniform' ? uniformSchedule : stationerySchedule;
    setModalCategory(cat);
    setTargetMonth(schedule.recommendedMonthKey);
    setTargetUserId(user.id);
    setAutoApproveByAdmin(isAdmin);
    setReason('');

    const presetUniform =
      (presetUniformId ? UNIFORM_ITEMS.find((u) => u.id === presetUniformId) : undefined) ||
      UNIFORM_ITEMS[0];
    setSelectedUniformId(presetUniform.id);
    setUniformSize(presetUniform.defaultSize);
    setUniformQty(1);
    setDraftItems([
      {
        id: `line-${Date.now()}`,
        item_name: '',
        quantity: 1,
        unit: cat === 'equipment' ? 'Cái' : 'Hộp',
      },
    ]);
    setIsCreateOpen(true);
  };

  const handleCategorySwitchInModal = (category: SupplyRequestCategory) => {
    setModalCategory(category);
    const schedule = category === 'uniform' ? uniformSchedule : stationerySchedule;
    if (!isAdmin && !schedule.isCurrentMonthOpen) {
      setTargetMonth(schedule.nextMonthKey);
    } else {
      setTargetMonth(schedule.recommendedMonthKey);
    }
    if (category !== 'uniform' && draftItems.length === 0) {
      setDraftItems([{ id: `line-${Date.now()}`, item_name: '', quantity: 1, unit: 'Cái' }]);
    }
  };

  const handleSelectUniformItem = (itemId: string) => {
    const found = UNIFORM_ITEMS.find((u) => u.id === itemId);
    if (!found) return;
    setSelectedUniformId(found.id);
    setUniformSize(found.defaultSize);
  };

  const handleAddDraftLine = () => {
    setDraftItems((prev) => [
      ...prev,
      {
        id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        item_name: '',
        quantity: 1,
        unit: modalCategory === 'stationery' ? 'Cái' : 'Bộ',
      },
    ]);
  };

  const handleRemoveDraftLine = (lineId: string) => {
    setDraftItems((prev) => (prev.length > 1 ? prev.filter((l) => l.id !== lineId) : prev));
  };

  const handleUpdateDraftLine = (lineId: string, field: keyof DraftLineItem, value: string | number) => {
    setDraftItems((prev) =>
      prev.map((line) => (line.id === lineId ? { ...line, [field]: value } : line))
    );
  };

  const handleApplySuggestion = (suggestion: { name: string; unit: string }) => {
    setDraftItems((prev) => {
      const emptyIdx = prev.findIndex((l) => !l.item_name.trim());
      if (emptyIdx !== -1) {
        return prev.map((l, idx) =>
          idx === emptyIdx ? { ...l, item_name: suggestion.name, unit: suggestion.unit } : l
        );
      }
      return [
        ...prev,
        {
          id: `line-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          item_name: suggestion.name,
          quantity: 1,
          unit: suggestion.unit,
        },
      ];
    });
  };

  const activeModalSchedule = modalCategory === 'uniform' ? uniformSchedule : stationerySchedule;
  const activeUniformItem = UNIFORM_ITEMS.find((u) => u.id === selectedUniformId) || UNIFORM_ITEMS[0];

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!isAdmin && !activeModalSchedule.isCurrentMonthOpen && targetMonth === activeModalSchedule.currentMonthKey) {
      showToast(
        `Đã qua hạn đăng ký ${modalCategory === 'uniform' ? 'đồng phục (trước ngày 13)' : 'VPP (trước ngày 20)'}. Đã chuyển sang ${activeModalSchedule.nextMonthLabel}.`,
        'error'
      );
      setTargetMonth(activeModalSchedule.nextMonthKey);
      return;
    }

    let reqUserId = user.id;
    let reqUserName = user.name;
    let reqEmpCode = user.employeeCode;

    if (isAdmin && targetUserId !== user.id) {
      const emp = employees.find((em) => em.id === targetUserId);
      if (emp) {
        reqUserId = emp.id;
        reqUserName = emp.name;
        reqEmpCode = emp.employee_id;
      }
    }

    const shouldSelfApprove = isAdmin && autoApproveByAdmin;
    const nowISO = new Date().toISOString();
    const payloads: Omit<SupplyRequest, 'id' | 'created_at'>[] = [];

    if (modalCategory === 'uniform') {
      if (uniformQty < 1) {
        showToast('Số lượng phải từ 1 trở lên.', 'error');
        return;
      }
      payloads.push({
        category: 'uniform',
        item_name: activeUniformItem.name,
        size: uniformSize,
        quantity: uniformQty,
        unit: activeUniformItem.unit,
        reason: reason.trim() || 'Đổi đồng phục định kỳ',
        target_month: targetMonth,
        user_id: reqUserId,
        user_name: reqUserName,
        employee_id: reqEmpCode,
        status: shouldSelfApprove ? 'approved' : 'pending',
        ...(shouldSelfApprove
          ? {
              approved_by: user.name,
              approved_at: nowISO,
              is_self_approved: reqUserId === user.id,
            }
          : {}),
      });
    } else {
      const validLines = draftItems.filter((l) => l.item_name.trim().length > 0 && l.quantity > 0);
      if (validLines.length === 0) {
        showToast('Vui lòng nhập ít nhất 1 vật phẩm / thiết bị.', 'error');
        return;
      }

      for (const line of validLines) {
        payloads.push({
          category: modalCategory,
          item_name: line.item_name.trim(),
          quantity: Number(line.quantity) || 1,
          unit: line.unit.trim() || 'Cái',
          reason: reason.trim(),
          target_month: targetMonth,
          user_id: reqUserId,
          user_name: reqUserName,
          employee_id: reqEmpCode,
          status: shouldSelfApprove ? 'approved' : 'pending',
          ...(shouldSelfApprove
            ? {
                approved_by: user.name,
                approved_at: nowISO,
                is_self_approved: reqUserId === user.id,
              }
            : {}),
        });
      }
    }

    setIsSubmitting(true);
    try {
      const created = await supplyService.createRequests(payloads);
      queryClient.setQueriesData<SupplyRequest[]>({ queryKey: QUERY_KEYS.suppliesAll }, (old) => [
        ...created,
        ...(old || []),
      ]);
      invalidateQueries.supplies();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
      setIsCreateOpen(false);
      setMainTab(modalCategory === 'uniform' ? 'uniform' : 'vpp');
      showToast(
        shouldSelfApprove
          ? `Đã tạo và tự phê duyệt ${payloads.length} mục.`
          : `Đã gửi ${payloads.length} đề nghị thành công.`
      );
    } catch (err: any) {
      showToast(err.message || 'Có lỗi xảy ra khi gửi đề nghị.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const toDateInputValue = (iso?: string): string => {
    if (!iso) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  const formatDateVN = (iso?: string): string => {
    if (!iso) return '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      const [y, m, d] = iso.split('-');
      return `${d}/${m}/${y}`;
    }
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('vi-VN');
  };

  // Admin Edit Handlers
  const openEditModal = (req: SupplyRequest) => {
    setEditingReq(req);
    setEditItemName(req.item_name);
    setEditSize(req.size || '');
    setEditQty(req.quantity);
    setEditUnit(req.unit);
    setEditMonth(req.target_month);
    setEditStatus(req.status);
    setEditCompletedDate(toDateInputValue(req.completed_at || (req.status === 'completed' ? req.approved_at : '')));
    setEditReason(req.reason || '');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReq || !isAdmin) return;
    if (!editItemName.trim()) {
      showToast('Tên vật phẩm không được để trống.', 'error');
      return;
    }

    setIsSavingEdit(true);
    try {
      let nextCompletedAt: string | undefined = undefined;
      if (editStatus === 'completed') {
        if (editCompletedDate) {
          nextCompletedAt = new Date(`${editCompletedDate}T12:00:00`).toISOString();
        } else {
          nextCompletedAt = editingReq.completed_at || new Date().toISOString();
        }
      }

      const updated: SupplyRequest = {
        ...editingReq,
        item_name: editItemName.trim(),
        size: editingReq.category === 'uniform' ? editSize.trim() : undefined,
        quantity: Math.max(1, Number(editQty) || 1),
        unit: editUnit.trim() || 'Cái',
        target_month: editMonth.trim() || editingReq.target_month,
        status: editStatus,
        completed_at: nextCompletedAt,
        reason: editReason.trim(),
      };
      const saved = await supplyService.updateRequest(updated, user.name);
      queryClient.setQueriesData<SupplyRequest[]>({ queryKey: QUERY_KEYS.suppliesAll }, (old) =>
        (old || []).map((r) => (r.id === saved.id ? saved : r))
      );
      invalidateQueries.supplies();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
      setEditingReq(null);
      showToast('Đã cập nhật bản ghi thành công.');
    } catch (err: any) {
      showToast(err.message || 'Không thể lưu chỉnh sửa.', 'error');
    } finally {
      setIsSavingEdit(false);
    }
  };

  // Status & Single Delete
  const handleStatusUpdate = async (req: SupplyRequest, nextStatus: SupplyRequestStatus) => {
    setProcessingId(req.id);
    try {
      const saved = await supplyService.updateRequestStatus(req, nextStatus, user.name);
      queryClient.setQueriesData<SupplyRequest[]>({ queryKey: QUERY_KEYS.suppliesAll }, (old) =>
        (old || []).map((r) => (r.id === saved.id ? saved : r))
      );
      invalidateQueries.supplies();
      window.dispatchEvent(new CustomEvent('refresh-counts'));

      const labelMap: Record<SupplyRequestStatus, string> = {
        approved: 'Đã phê duyệt.',
        rejected: 'Đã từ chối.',
        completed: 'Đã xác nhận cấp phát / mua xong.',
        pending: 'Đã chuyển về chờ duyệt.',
      };
      showToast(labelMap[nextStatus]);
    } catch (err: any) {
      showToast(err.message || 'Lỗi cập nhật trạng thái.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const handleDelete = async (req: SupplyRequest) => {
    setProcessingId(req.id);
    try {
      await supplyService.deleteRequest(req.id);
      queryClient.setQueriesData<SupplyRequest[]>({ queryKey: QUERY_KEYS.suppliesAll }, (old) =>
        (old || []).filter((r) => r.id !== req.id)
      );
      invalidateQueries.supplies();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
      showToast('Đã xóa đề nghị.');
    } catch (err: any) {
      showToast(err.message || 'Lỗi khi xóa.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  // Admin Old-Data Cleanup Calculation
  const cleanupCutoffDate = useMemo(() => {
    const d = new Date();
    d.setMonth(d.getMonth() - cleanupMonths);
    return d;
  }, [cleanupMonths]);

  const recordsToCleanup = useMemo(() => {
    const cutoffMs = cleanupCutoffDate.getTime();
    return allRequests.filter((r) => {
      const createdMs = new Date(r.created_at).getTime();
      if (isNaN(createdMs) || createdMs >= cutoffMs) return false;
      if (cleanupScope === 'finished' && r.status !== 'completed' && r.status !== 'rejected') {
        return false;
      }
      if (cleanupCategory === 'uniform' && r.category !== 'uniform') return false;
      if (cleanupCategory === 'vpp' && r.category === 'uniform') return false;
      return true;
    });
  }, [allRequests, cleanupCutoffDate, cleanupScope, cleanupCategory]);

  const handleConfirmCleanup = async () => {
    if (!isAdmin || recordsToCleanup.length === 0) return;
    setIsCleaning(true);
    try {
      const ids = recordsToCleanup.map((r) => r.id);
      await supplyService.deleteRequestsBatch(ids);
      const idSet = new Set(ids);
      queryClient.setQueriesData<SupplyRequest[]>({ queryKey: QUERY_KEYS.suppliesAll }, (old) =>
        (old || []).filter((r) => !idSet.has(r.id))
      );
      invalidateQueries.supplies();
      window.dispatchEvent(new CustomEvent('refresh-counts'));
      setIsCleanupOpen(false);
      showToast(`Đã xóa ${ids.length} bản ghi lịch sử cũ hơn ${cleanupMonths} tháng.`);
    } catch (err: any) {
      showToast(err.message || 'Không thể xóa dữ liệu cũ.', 'error');
    } finally {
      setIsCleaning(false);
    }
  };

  // Available months for filter
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    set.add(uniformSchedule.currentMonthKey);
    set.add(uniformSchedule.nextMonthKey);
    allRequests.forEach((r) => {
      if (r.target_month) set.add(r.target_month);
    });
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [allRequests, uniformSchedule]);

  // Scoped tab counts
  const tabCounts = useMemo(() => {
    const vppItems = allRequests.filter((r) => r.category === 'stationery' || r.category === 'equipment');
    const uniformItems = allRequests.filter(
      (r) => r.category === 'uniform' && (isAdmin || r.user_id === user.id)
    );
    return {
      vpp: vppItems.length,
      vppPending: vppItems.filter((r) => r.status === 'pending').length,
      uniform: uniformItems.length,
      uniformPending: uniformItems.filter((r) => r.status === 'pending').length,
    };
  }, [allRequests, isAdmin, user.id]);

  // Filtered table rows
  const filteredRequests = useMemo(() => {
    const statusPriority: Record<SupplyRequestStatus, number> = {
      pending: 0,
      approved: 1,
      completed: 2,
      rejected: 3,
    };

    return allRequests
      .filter((req) => {
        if (mainTab === 'uniform') {
          if (req.category !== 'uniform') return false;
          if (!isAdmin && req.user_id !== user.id) return false;
        } else {
          if (req.category !== 'stationery' && req.category !== 'equipment') return false;
          if (vppSubFilter !== 'all' && req.category !== vppSubFilter) return false;
        }

        if (onlyMine && req.user_id !== user.id) return false;
        if (filterStatus !== 'all' && req.status !== filterStatus) return false;
        if (filterMonth !== 'all' && req.target_month !== filterMonth) return false;

        if (searchTerm.trim()) {
          const q = searchTerm.trim().toLowerCase();
          const hit =
            req.item_name.toLowerCase().includes(q) ||
            req.user_name.toLowerCase().includes(q) ||
            req.employee_id.toLowerCase().includes(q) ||
            (req.reason || '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const pa = statusPriority[a.status] ?? 9;
        const pb = statusPriority[b.status] ?? 9;
        if (pa !== pb) return pa - pb;
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      });
  }, [allRequests, mainTab, vppSubFilter, onlyMine, isAdmin, user.id, filterStatus, filterMonth, searchTerm]);

  const summaryCounts = useMemo(() => {
    return {
      total: filteredRequests.length,
      pending: filteredRequests.filter((r) => r.status === 'pending').length,
      approved: filteredRequests.filter((r) => r.status === 'approved').length,
    };
  }, [filteredRequests]);

  const totalPages = Math.max(1, Math.ceil(filteredRequests.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRequests = useMemo(() => {
    const start = (safePage - 1) * ITEMS_PER_PAGE;
    return filteredRequests.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredRequests, safePage]);

  const handleExportExcel = () => {
    if (filteredRequests.length === 0) {
      showToast('Không có dữ liệu để xuất Excel.', 'error');
      return;
    }

    const statusVi: Record<SupplyRequestStatus, string> = {
      pending: 'Chờ duyệt',
      approved: 'Đã duyệt',
      completed: 'Đã cấp / Đã mua',
      rejected: 'Từ chối',
    };

    const rows = filteredRequests.map((r, idx) => ({
      STT: idx + 1,
      'Kỳ đăng ký': formatMonthLabel(r.target_month),
      'Mã NV': r.employee_id,
      'Người đề nghị': r.user_name,
      'Phân loại': CATEGORY_LABELS[r.category],
      'Tên vật phẩm / Thiết bị': r.item_name,
      Size: r.size || '-',
      'Số lượng': r.quantity,
      'Đơn vị': r.unit,
      'Ghi chú': r.reason || '',
      'Trạng thái': statusVi[r.status],
      'Người duyệt': r.approved_by || r.rejected_by || '-',
      'Ngày đề nghị': formatDateVN(r.created_at),
      'Ngày đã cấp / mua':
        r.status === 'completed' && (r.completed_at || r.approved_at)
          ? formatDateVN(r.completed_at || r.approved_at)
          : '-',
    }));

    const ws = XLSX.utils.json_to_sheet(rows);
    ws['!cols'] = [
      { wch: 5 },
      { wch: 15 },
      { wch: 12 },
      { wch: 22 },
      { wch: 16 },
      { wch: 28 },
      { wch: 10 },
      { wch: 10 },
      { wch: 10 },
      { wch: 28 },
      { wch: 16 },
      { wch: 18 },
      { wch: 14 },
      { wch: 16 },
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, mainTab === 'uniform' ? 'Dong_phuc' : 'VPP_Thiet_bi');
    XLSX.writeFile(
      wb,
      `${mainTab === 'uniform' ? 'Lich_su_dong_phuc' : 'Danh_sach_VPP'}_${new Date().toISOString().split('T')[0]}.xlsx`
    );
    showToast('Đã xuất file Excel thành công.');
  };

  const renderStatusBadge = (status: SupplyRequestStatus) => {
    const map: Record<SupplyRequestStatus, { cls: string; icon: React.ReactNode; label: string }> = {
      pending: {
        cls: 'bg-amber-50 text-amber-700 border-amber-200',
        icon: <Clock className="w-3.5 h-3.5" />,
        label: 'Chờ duyệt',
      },
      approved: {
        cls: 'bg-indigo-50 text-indigo-700 border-indigo-200',
        icon: <CheckCircle2 className="w-3.5 h-3.5" />,
        label: 'Đã duyệt',
      },
      completed: {
        cls: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        icon: <PackageCheck className="w-3.5 h-3.5" />,
        label: 'Đã cấp / Mua',
      },
      rejected: {
        cls: 'bg-rose-50 text-rose-700 border-rose-200',
        icon: <XCircle className="w-3.5 h-3.5" />,
        label: 'Từ chối',
      },
    };
    const cfg = map[status] || map.pending;
    return (
      <span
        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border whitespace-nowrap ${cfg.cls}`}
      >
        {cfg.icon}
        {cfg.label}
      </span>
    );
  };

  return (
    <div className="space-y-5 animate-fade-in max-w-7xl mx-auto pb-16">
      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-8 right-8 z-[120] ${
            toast.type === 'success' ? 'bg-emerald-600' : 'bg-rose-600'
          } text-white px-5 py-3.5 rounded-2xl shadow-2xl flex items-center gap-3 animate-fade-in-up border border-white/20`}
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

      {/* Clean Header + Quiet Schedule Line */}
      <div
        className={`flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white px-6 py-5 rounded-2xl border ${
          isNoel ? 'border-sky-200/80 shadow-sm' : 'border-slate-200/80'
        }`}
      >
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 tracking-tight">Đồng phục & VPP</h2>
          <p className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              Đồng phục: hạn trước ngày <strong className="text-slate-700">13</strong> (
              {uniformSchedule.isCurrentMonthOpen
                ? `đang mở ${uniformSchedule.currentMonthLabel}`
                : `đã chốt · mở ${uniformSchedule.nextMonthLabel}`}
              )
            </span>
            <span aria-hidden="true">·</span>
            <span>
              VPP & Thiết bị: hạn trước ngày <strong className="text-slate-700">20</strong> (
              {stationerySchedule.isCurrentMonthOpen
                ? `đang mở ${stationerySchedule.currentMonthLabel}`
                : `đã chốt · mở ${stationerySchedule.nextMonthLabel}`}
              )
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            onClick={() => openCreateModal()}
            className={`px-4 py-2.5 rounded-xl text-xs font-bold text-white transition-all active:scale-95 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
              isNoel
                ? 'bg-red-700 hover:bg-red-800'
                : isTet
                ? 'bg-red-700 hover:bg-red-800'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            <Plus className="w-4 h-4" />
            {mainTab === 'uniform' ? 'Đăng ký đồng phục' : 'Tạo đề nghị mới'}
          </button>

          <button
            onClick={handleExportExcel}
            className="px-3.5 py-2.5 rounded-xl text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            Xuất Excel
          </button>

          {isAdmin && (
            <button
              onClick={() => setIsCleanupOpen(true)}
              className="px-3.5 py-2.5 rounded-xl text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              title="Xóa dữ liệu lịch sử quá cũ"
            >
              <Trash2 className="w-4 h-4" />
              Dọn dữ liệu cũ
            </button>
          )}
        </div>
      </div>

      {/* Main Content Card */}
      <Card
        noPadding
        className={`bg-white rounded-2xl border shadow-sm overflow-hidden ${
          isNoel ? 'border-sky-200/80' : 'border-slate-200/80'
        }`}
      >
        {/* Top Workspace Tabs + Summary */}
        <div className="px-5 pt-4 pb-3 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className={`flex items-center p-1 rounded-xl self-start max-w-full overflow-x-auto ${isNoel ? 'bg-sky-50/90' : 'bg-slate-100'}`}>
            <button
              onClick={() => {
                setMainTab('vpp');
                setCurrentPage(1);
              }}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                mainTab === 'vpp'
                  ? isNoel
                    ? 'bg-white text-red-700 shadow-sm'
                    : 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Danh sách VPP & Thiết bị ({tabCounts.vpp})
            </button>
            <button
              onClick={() => {
                setMainTab('uniform');
                setCurrentPage(1);
              }}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 ${
                mainTab === 'uniform'
                  ? isNoel
                    ? 'bg-white text-red-700 shadow-sm'
                    : 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {isAdmin ? `Lịch sử Đồng phục (${tabCounts.uniform})` : `Đồng phục của tôi (${tabCounts.uniform})`}
            </button>
            <button
              onClick={() => {
                setMainTab('policy');
                setCurrentPage(1);
              }}
              className={`px-4 py-2 rounded-lg text-xs font-bold transition-all whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                mainTab === 'policy'
                  ? isNoel
                    ? 'bg-white text-red-700 shadow-sm'
                    : 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Quy định & Bảng giá
            </button>
          </div>

          {mainTab === 'policy' ? (
            <div className="text-xs text-slate-500 flex items-center gap-2 tabular-nums">
              <span>Số 01112024/TB-SNPVN</span>
              <span aria-hidden="true">·</span>
              <span>Áp dụng từ 01/11/2024</span>
            </div>
          ) : (
            <div className="text-xs text-slate-500 flex items-center gap-2 tabular-nums">
              <span>
                Hiển thị <strong className="text-slate-800">{summaryCounts.total}</strong> mục
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Chờ duyệt <strong className="text-amber-700">{summaryCounts.pending}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Đã duyệt <strong className="text-indigo-700">{summaryCounts.approved}</strong>
              </span>
            </div>
          )}
        </div>

        {mainTab === 'policy' ? (
          <div>
            {/* Section 1: Uniform Price, Depreciation & Quota Table */}
            <div className="p-5 sm:p-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    Bảng giá, Thời gian khấu hao & Định mức Đồng phục
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Phụ lục định mức cấp phát · Nhấn vào ảnh minh họa để phóng to
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-500 tabular-nums">Đơn vị tính: VNĐ</span>
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto border border-slate-200/80 rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200/80 text-[11px] font-bold text-slate-500 bg-slate-50/70">
                      <th className="py-3 px-4">Ảnh mẫu</th>
                      <th className="py-3 px-4">Loại đồng phục</th>
                      <th className="py-3 px-4">Đối tượng áp dụng</th>
                      <th className="py-3 px-4">Thời gian khấu hao</th>
                      <th className="py-3 px-4 text-right">Đơn giá</th>
                      <th className="py-3 px-4">Định mức</th>
                      <th className="py-3 px-4 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {UNIFORM_ITEMS.map((item) => {
                      const imgBroken = failedImages[item.imageUrl];
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/60 transition-colors">
                          <td className="py-3 px-4">
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewImage({
                                  url: item.imageUrl,
                                  title: item.officialName,
                                  subtitle: `${item.subtitle} · Khấu hao ${item.depreciation} · ${item.price.toLocaleString('vi-VN')} VNĐ · Định mức ${item.quota}`,
                                })
                              }
                              className="group relative w-20 h-12 rounded-lg border border-slate-200 bg-white overflow-hidden flex items-center justify-center hover:border-indigo-400 transition-colors"
                              title="Nhấn để phóng to ảnh"
                            >
                              {!imgBroken ? (
                                <img
                                  src={item.imageUrl}
                                  alt={item.officialName}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setFailedImages((prev) => ({ ...prev, [item.imageUrl]: true }))
                                  }
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <FileText className="w-4 h-4 text-slate-400" />
                              )}
                              <span className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/20 flex items-center justify-center transition-colors">
                                <ZoomIn className="w-4 h-4 text-white opacity-0 group-hover:opacity-100 transition-opacity drop-shadow" />
                              </span>
                            </button>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">{item.officialName}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                              {item.name} · Size {item.sizes[0]}–{item.sizes[item.sizes.length - 1]}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-slate-700">{item.subtitle}</td>
                          <td className="py-3 px-4 font-semibold text-slate-800 tabular-nums">
                            {item.depreciation}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                            {item.price.toLocaleString('vi-VN')} đ
                          </td>
                          <td className="py-3 px-4 font-medium text-slate-700 tabular-nums whitespace-nowrap">
                            {item.quota}
                          </td>
                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => openCreateModal('uniform', item.id)}
                              className="px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-600 text-indigo-700 hover:text-white border border-indigo-200/80 text-[11px] font-bold transition-colors"
                            >
                              Đăng ký đổi
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Uniform Price Rows */}
              <div className="md:hidden divide-y divide-slate-100 border border-slate-200/80 rounded-xl overflow-hidden">
                {UNIFORM_ITEMS.map((item) => {
                  const imgBroken = failedImages[item.imageUrl];
                  return (
                    <div key={item.id} className="p-4 flex gap-3.5 items-start bg-white">
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewImage({
                            url: item.imageUrl,
                            title: item.officialName,
                            subtitle: `${item.subtitle} · Khấu hao ${item.depreciation} · ${item.price.toLocaleString('vi-VN')} VNĐ · Định mức ${item.quota}`,
                          })
                        }
                        className="w-20 h-16 rounded-lg border border-slate-200 bg-slate-50 overflow-hidden shrink-0 flex items-center justify-center relative"
                      >
                        {!imgBroken ? (
                          <img
                            src={item.imageUrl}
                            alt={item.officialName}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setFailedImages((prev) => ({ ...prev, [item.imageUrl]: true }))
                            }
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <FileText className="w-5 h-5 text-slate-400" />
                        )}
                      </button>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-bold text-xs text-slate-900">{item.officialName}</div>
                          <div className="font-mono tabular-nums text-xs font-extrabold text-indigo-700 shrink-0">
                            {item.price.toLocaleString('vi-VN')} đ
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">{item.subtitle}</p>
                        <div className="text-[11px] text-slate-600 mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                          <span>Khấu hao: {item.depreciation}</span>
                          <span aria-hidden="true">·</span>
                          <span>Định mức: {item.quota}</span>
                        </div>
                        <div className="mt-2.5">
                          <button
                            type="button"
                            onClick={() => openCreateModal('uniform', item.id)}
                            className="px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200/80 text-[11px] font-bold"
                          >
                            Đăng ký đổi
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Section 2: Official Regulation Document & Summary */}
            <div className="border-t border-slate-100 p-5 sm:p-6 bg-slate-50/40">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Document Image Preview */}
                <div className="lg:col-span-5">
                  <div className="border border-slate-200 rounded-xl bg-white overflow-hidden">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewImage({
                          url: REGULATION_DOC_IMAGE,
                          title: 'Quy định cấp phát và bồi thường đồng phục',
                          subtitle: 'Công ty CP Synopex Việt Nam · Số 01112024/TB-SNPVN (01/11/2024)',
                        })
                      }
                      className="group relative block w-full bg-slate-50 text-left"
                    >
                      {!failedImages[REGULATION_DOC_IMAGE] ? (
                        <img
                          src={REGULATION_DOC_IMAGE}
                          alt="Văn bản quy định cấp phát và bồi thường đồng phục 01112024/TB-SNPVN"
                          referrerPolicy="no-referrer"
                          onError={() =>
                            setFailedImages((prev) => ({ ...prev, [REGULATION_DOC_IMAGE]: true }))
                          }
                          className="w-full h-auto max-h-[440px] object-contain mx-auto"
                        />
                      ) : (
                        <div className="py-20 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
                          <FileText className="w-8 h-8" />
                          <span>Không tải được ảnh văn bản</span>
                        </div>
                      )}
                      <div className="px-4 py-2.5 bg-white border-t border-slate-200/80 flex items-center justify-between text-xs font-semibold text-indigo-700 group-hover:bg-indigo-50/50 transition-colors">
                        <span>Văn bản gốc số 01112024/TB-SNPVN</span>
                        <span className="inline-flex items-center gap-1">
                          <ZoomIn className="w-3.5 h-3.5" />
                          Phóng to
                        </span>
                      </div>
                    </button>
                  </div>
                </div>

                {/* Structured Key Points */}
                <div className="lg:col-span-7 space-y-4">
                  <div>
                    <div className="flex items-center gap-2 text-slate-900">
                      <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0" />
                      <h3 className="text-sm font-extrabold">
                        Quy định cấp phát, bồi thường đồng phục & Thời hạn VPP
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Bộ phận Hành chính · Áp dụng cho toàn thể CBCNV Synopex Việt Nam từ 01/11/2024
                    </p>
                  </div>

                  <div className="bg-white border border-slate-200/80 rounded-xl divide-y divide-slate-100 text-xs text-slate-700">
                    <div className="p-4 space-y-1.5">
                      <h4 className="font-bold text-slate-900">1. Quy định cấp phát đồng phục</h4>
                      <ul className="space-y-1 text-slate-600 list-disc pl-4">
                        <li>
                          NLĐ khi vào công ty được cấp mới toàn bộ đồng phục theo định mức bộ phận.
                        </li>
                        <li>
                          Nghỉ việc trước khi hết thời gian khấu hao mà không trả lại sẽ bị{' '}
                          <strong className="text-slate-800">trừ % khấu hao còn lại theo ngày</strong>. Làm việc quá thời gian khấu hao sẽ không bị trừ tiền.
                        </li>
                        <li>
                          Riêng <strong className="text-slate-800">áo gile văn phòng</strong>: làm dưới 6 tháng nghỉ việc vẫn trừ khấu hao còn lại kể cả khi trả áo; cấp mới 1 chiếc/người vào tháng 9 hàng năm.
                        </li>
                      </ul>
                    </div>

                    <div className="p-4 space-y-1.5">
                      <h4 className="font-bold text-slate-900">
                        2. Quy định đổi / cấp mới trong quá trình làm việc
                      </h4>
                      <ul className="space-y-1 text-slate-600 list-disc pl-4">
                        <li>
                          Thời gian khấu hao tính từ ngày được cấp đồng phục mới gần nhất.
                        </li>
                        <li>
                          Đồng phục rách/hỏng <strong className="text-slate-800">chưa hết khấu hao</strong> được đổi sang đồ tái sử dụng (miễn phí).
                        </li>
                        <li>
                          Đồng phục đã sử dụng <strong className="text-slate-800">hết thời gian khấu hao</strong> được cấp phát đồng phục mới.
                        </li>
                      </ul>
                    </div>

                    <div className="p-4 space-y-1.5">
                      <h4 className="font-bold text-slate-900">
                        3. Thời gian chốt đăng ký VPP & Đồng phục hàng tháng
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                          <div className="font-bold text-slate-900">Đồng phục & Dép</div>
                          <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                            Đăng ký trước ngày <strong className="text-indigo-700">13</strong> hàng tháng (từ mùng 01–12)
                          </div>
                        </div>
                        <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/70">
                          <div className="font-bold text-slate-900">Văn phòng phẩm & Thiết bị</div>
                          <div className="text-[11px] text-slate-600 mt-0.5 tabular-nums">
                            Đề nghị trước ngày <strong className="text-indigo-700">20</strong> hàng tháng (từ mùng 01–19)
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Mandatory Signature & Return Reminder */}
                  <div className="p-4 rounded-xl bg-amber-50/80 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-950">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-bold">Lưu ý bắt buộc khi làm thủ tục đổi đồng phục:</div>
                      <p className="text-amber-900 leading-relaxed">
                        Tất cả các trường hợp cấp đổi phải làm <strong>giấy xác nhận có đầy đủ chữ ký của quản lý người Việt Nam và quản lý người Hàn Quốc</strong>, đồng thời <strong>gửi lại đồng phục cũ cho phòng Hành chính</strong>.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Compact Single-Row Filter Bar */}
            <div className="px-5 py-3.5 bg-slate-50/60 border-b border-slate-100 flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setCurrentPage(1);
                  }}
                  placeholder={
                    mainTab === 'uniform'
                      ? 'Tìm Dép, Áo phòng sạch, Áo gile, nhân viên...'
                      : 'Tìm vật phẩm VPP, thiết bị, người đề nghị...'
                  }
                  className="w-full pl-9 pr-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-900 outline-none focus:border-indigo-400"
                />
              </div>

              {mainTab === 'vpp' && (
                <div className="relative">
                  <select
                    value={vppSubFilter}
                    onChange={(e) => {
                      setVppSubFilter(e.target.value as any);
                      setCurrentPage(1);
                    }}
                    className="pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none appearance-none cursor-pointer"
                  >
                    <option value="all">VPP & Thiết bị</option>
                    <option value="stationery">Chỉ Văn phòng phẩm</option>
                    <option value="equipment">Chỉ Thiết bị</option>
                  </select>
                  <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
                </div>
              )}

              <div className="relative">
                <select
                  value={filterStatus}
                  onChange={(e) => {
                    setFilterStatus(e.target.value as any);
                    setCurrentPage(1);
                  }}
                  className="pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none appearance-none cursor-pointer"
                >
                  <option value="all">Mọi trạng thái</option>
                  <option value="pending">Chờ duyệt</option>
                  <option value="approved">Đã duyệt</option>
                  <option value="completed">Đã cấp / Mua</option>
                  <option value="rejected">Từ chối</option>
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              </div>

              <div className="relative">
                <select
                  value={filterMonth}
                  onChange={(e) => {
                    setFilterMonth(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="pl-3 pr-8 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 outline-none appearance-none cursor-pointer"
                >
                  <option value="all">Tất cả các kỳ</option>
                  {availableMonths.map((mk) => (
                    <option key={mk} value={mk}>
                      {formatMonthLabel(mk)}
                    </option>
                  ))}
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400 pointer-events-none" />
              </div>

              {(mainTab === 'vpp' || isAdmin) && (
                <button
                  type="button"
                  onClick={() => {
                    setOnlyMine((v) => !v);
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                    onlyMine
                      ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                      : 'bg-white border-slate-200 text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Chỉ của tôi
                </button>
              )}

              <button
                type="button"
                onClick={() => refetchSupplies()}
                className="p-2 rounded-xl bg-white hover:bg-slate-100 text-slate-500 border border-slate-200 transition-colors"
                title="Làm mới"
              >
                {isRefreshing ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              </button>
            </div>

            {/* Data List */}
            {loading ? (
              <div className="py-16 text-center flex flex-col items-center gap-3">
                <Loader2 className="w-7 h-7 animate-spin text-indigo-600" />
                <p className="text-xs font-medium text-slate-400">Đang tải dữ liệu...</p>
              </div>
            ) : paginatedRequests.length === 0 ? (
          <div className="py-16 px-6 text-center space-y-3">
            <div className="w-12 h-12 bg-slate-100 rounded-2xl flex items-center justify-center mx-auto text-slate-400">
              <ShoppingBag className="w-6 h-6" />
            </div>
            <p className="text-sm font-bold text-slate-800">
              {mainTab === 'uniform' ? 'Chưa có lịch sử đăng ký đồng phục' : 'Chưa có đề nghị VPP hoặc thiết bị nào'}
            </p>
            <p className="text-xs text-slate-500">
              {mainTab === 'uniform'
                ? 'Đăng ký đổi Dép, Áo phòng sạch, Áo gile xanh trước ngày 13 hàng tháng.'
                : 'Gửi đề nghị mua văn phòng phẩm hoặc thiết bị trước ngày 20 hàng tháng.'}
            </p>
            <div className="pt-2">
              <button
                onClick={() => openCreateModal()}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-colors"
              >
                {mainTab === 'uniform' ? '+ Đăng ký đồng phục' : '+ Tạo đề nghị đầu tiên'}
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Desktop High-Density Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/80 text-[11px] font-bold text-slate-500 bg-slate-50/40">
                    <th className="py-3 px-5">Vật phẩm & Ghi chú</th>
                    <th className="py-3 px-4">Người đề nghị</th>
                    <th className="py-3 px-4 text-right">Số lượng</th>
                    <th className="py-3 px-4">Kỳ / Ngày đề nghị</th>
                    <th className="py-3 px-4">Trạng thái</th>
                    <th className="py-3 px-5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {paginatedRequests.map((req) => {
                    const isSelf = req.user_id === user.id;
                    const completedDateStr =
                      req.status === 'completed' ? formatDateVN(req.completed_at || req.approved_at) : '';
                    return (
                      <tr key={req.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-5 max-w-[300px]">
                          <div className="font-bold text-slate-900">{req.item_name}</div>
                          <div className="text-[11px] text-slate-500 flex items-center gap-1.5 mt-0.5 flex-wrap">
                            <span>{CATEGORY_LABELS[req.category]}</span>
                            {req.size && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Size {req.size}</span>
                              </>
                            )}
                            {req.reason && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="truncate max-w-[180px]" title={req.reason}>
                                  {req.reason}
                                </span>
                              </>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4">
                          <div className="font-semibold text-slate-800">
                            {req.user_name}
                            {isSelf && <span className="text-indigo-600 font-medium"> (Bạn)</span>}
                          </div>
                          <div className="text-[11px] text-slate-400 font-mono tabular-nums">{req.employee_id}</div>
                        </td>

                        <td className="py-3.5 px-4 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                          {req.quantity} <span className="font-sans font-normal text-slate-500">{req.unit}</span>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="font-semibold text-slate-800">{formatMonthLabel(req.target_month)}</div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            Đề nghị: {formatDateVN(req.created_at)}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {renderStatusBadge(req.status)}
                          {req.approved_by && (
                            <div className="text-[11px] text-slate-500 mt-1">
                              {req.is_self_approved ? 'Tự duyệt: ' : 'Duyệt: '}
                              <span className="font-semibold text-slate-700">{req.approved_by}</span>
                            </div>
                          )}
                          {req.status === 'rejected' && req.rejected_by && !req.approved_by && (
                            <div className="text-[11px] text-rose-600 mt-1">
                              Từ chối: {req.rejected_by}
                            </div>
                          )}
                          {completedDateStr && (
                            <div className="text-[11px] text-emerald-700 font-semibold mt-0.5 tabular-nums">
                              {req.category === 'uniform' ? 'Ngày cấp: ' : 'Ngày cấp/mua: '}
                              {completedDateStr}
                            </div>
                          )}
                        </td>

                        <td className="py-3.5 px-5 text-right whitespace-nowrap">
                          {processingId === req.id ? (
                            <Loader2 className="w-4 h-4 animate-spin text-indigo-600 ml-auto" />
                          ) : (
                            <div className="inline-flex items-center gap-1">
                              {isAdmin && req.status === 'pending' && (
                                <>
                                  <button
                                    onClick={() => handleStatusUpdate(req, 'approved')}
                                    className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-[11px] inline-flex items-center gap-1"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    Duyệt
                                  </button>
                                  <button
                                    onClick={() => handleStatusUpdate(req, 'rejected')}
                                    className="px-2.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-600 text-rose-700 hover:text-white border border-rose-200 font-semibold text-[11px] inline-flex items-center gap-1"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                    Từ chối
                                  </button>
                                </>
                              )}

                              {isAdmin && req.status === 'approved' && (
                                <button
                                  onClick={() => handleStatusUpdate(req, 'completed')}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-black text-white font-semibold text-[11px] inline-flex items-center gap-1"
                                >
                                  <PackageCheck className="w-3.5 h-3.5" />
                                  Đã cấp
                                </button>
                              )}

                              {isAdmin && (
                                <button
                                  onClick={() => openEditModal(req)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
                                  title="Sửa thông tin"
                                >
                                  <Pencil className="w-4 h-4" />
                                </button>
                              )}

                              {(isAdmin || (isSelf && req.status === 'pending')) && (
                                <button
                                  onClick={() => handleDelete(req)}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                                  title={isAdmin ? 'Xóa bản ghi' : 'Hủy yêu cầu'}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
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

            {/* Mobile Compact Cards */}
            <div className="lg:hidden divide-y divide-slate-100">
              {paginatedRequests.map((req) => {
                const isSelf = req.user_id === user.id;
                return (
                  <div key={req.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-sm text-slate-900">{req.item_name}</div>
                        <div className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <span>{CATEGORY_LABELS[req.category]}</span>
                          {req.size && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Size {req.size}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="font-semibold text-slate-800 tabular-nums">
                            {req.quantity} {req.unit}
                          </span>
                        </div>
                      </div>
                      {renderStatusBadge(req.status)}
                    </div>

                    <div className="text-xs text-slate-500 flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-slate-800">
                        {req.user_name}
                        {isSelf ? ' (Bạn)' : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>{formatMonthLabel(req.target_month)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">Đề nghị: {formatDateVN(req.created_at)}</span>
                    </div>

                    {(req.approved_by || (req.status === 'completed' && (req.completed_at || req.approved_at))) && (
                      <div className="text-[11px] flex items-center gap-2 flex-wrap tabular-nums">
                        {req.approved_by && (
                          <span className="text-slate-500">
                            {req.is_self_approved ? 'Tự duyệt: ' : 'Duyệt: '}
                            <strong className="text-slate-700">{req.approved_by}</strong>
                          </span>
                        )}
                        {req.status === 'completed' && (req.completed_at || req.approved_at) && (
                          <>
                            {req.approved_by && <span className="text-slate-300" aria-hidden="true">·</span>}
                            <span className="text-emerald-700 font-semibold">
                              {req.category === 'uniform' ? 'Ngày cấp: ' : 'Ngày cấp/mua: '}
                              {formatDateVN(req.completed_at || req.approved_at)}
                            </span>
                          </>
                        )}
                      </div>
                    )}

                    {req.reason && <p className="text-xs text-slate-500">{req.reason}</p>}

                    <div className="flex items-center justify-end gap-2 pt-1">
                      {isAdmin && req.status === 'pending' && (
                        <>
                          <button
                            onClick={() => handleStatusUpdate(req, 'approved')}
                            disabled={processingId === req.id}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" /> Duyệt
                          </button>
                          <button
                            onClick={() => handleStatusUpdate(req, 'rejected')}
                            disabled={processingId === req.id}
                            className="px-3 py-1.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 text-xs font-bold inline-flex items-center gap-1"
                          >
                            <X className="w-3.5 h-3.5" /> Từ chối
                          </button>
                        </>
                      )}
                      {isAdmin && req.status === 'approved' && (
                        <button
                          onClick={() => handleStatusUpdate(req, 'completed')}
                          disabled={processingId === req.id}
                          className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1"
                        >
                          <PackageCheck className="w-3.5 h-3.5" /> Đã cấp
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          onClick={() => openEditModal(req)}
                          className="p-2 rounded-lg text-slate-600 bg-slate-100"
                          title="Sửa"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {(isAdmin || (isSelf && req.status === 'pending')) && (
                        <button
                          onClick={() => handleDelete(req)}
                          disabled={processingId === req.id}
                          className="p-2 rounded-lg text-rose-600 bg-rose-50"
                          title="Xóa"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pagination */}
            <div className="px-5 py-3.5 bg-slate-50/70 border-t border-slate-100 flex items-center justify-between text-xs text-slate-600">
              <span className="tabular-nums font-medium">
                Trang {safePage} / {totalPages} · {filteredRequests.length} mục
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={safePage <= 1}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold disabled:opacity-40 hover:bg-slate-50"
                >
                  Trước
                </button>
                <button
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={safePage >= totalPages}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white font-semibold disabled:opacity-40 hover:bg-slate-50"
                >
                  Sau
                </button>
              </div>
            </div>
          </>
        )}
          </>
        )}
      </Card>

      {/* Create Request Modal */}
      {isCreateOpen &&
        createPortal(
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4 pt-12 overflow-y-auto animate-fade-in">
            <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full max-h-[calc(100dvh-4rem)] flex flex-col border border-slate-100 animate-zoom-in overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  {modalCategory === 'uniform'
                    ? 'Đăng ký đổi đồng phục'
                    : modalCategory === 'stationery'
                    ? 'Đề nghị mua văn phòng phẩm'
                    : 'Đề nghị mua thiết bị'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {modalCategory === 'uniform'
                    ? 'Lịch đăng ký giày dép & đồng phục: trước ngày 13 hàng tháng'
                    : 'Lịch đăng ký văn phòng phẩm & thiết bị: trước ngày 20 hàng tháng'}
                </p>
              </div>
              <button
                onClick={() => setIsCreateOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="flex-1 overflow-y-auto p-6 space-y-5">
              {/* Category Segmented Switcher */}
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => handleCategorySwitchInModal('stationery')}
                  className={`py-2 px-3 rounded-lg text-xs font-bold transition-all ${
                    modalCategory === 'stationery'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Văn phòng phẩm
                </button>
                <button
                  type="button"
                  onClick={() => handleCategorySwitchInModal('equipment')}
                  className={`py-2 px-3 rounded-lg text-xs font-bold transition-all ${
                    modalCategory === 'equipment'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Mua thiết bị
                </button>
                <button
                  type="button"
                  onClick={() => handleCategorySwitchInModal('uniform')}
                  className={`py-2 px-3 rounded-lg text-xs font-bold transition-all ${
                    modalCategory === 'uniform'
                      ? 'bg-white text-indigo-700 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Đổi đồng phục
                </button>
              </div>

              {!activeModalSchedule.isCurrentMonthOpen && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">
                      Đã qua hạn kỳ {activeModalSchedule.currentMonthLabel} (trước ngày{' '}
                      {activeModalSchedule.deadlineDay}).{' '}
                    </span>
                    <span>
                      {isAdmin
                        ? 'Admin có thể chọn kỳ tháng kế tiếp hoặc bổ sung vào tháng hiện tại.'
                        : `Đề nghị sẽ được chuyển sang kỳ ${activeModalSchedule.nextMonthLabel}.`}
                    </span>
                  </div>
                </div>
              )}

              {isAdmin && (
                <div className="p-3.5 rounded-xl bg-indigo-50/50 border border-indigo-100 grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Người đề nghị</label>
                    <select
                      value={targetUserId}
                      onChange={(e) => setTargetUserId(e.target.value)}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none"
                    >
                      <option value={user.id}>
                        {user.name} ({user.employeeCode}) — Admin
                      </option>
                      {employees
                        .filter((emp) => emp.id !== user.id)
                        .map((emp) => (
                          <option key={emp.id} value={emp.id}>
                            {emp.name} ({emp.employee_id})
                          </option>
                        ))}
                    </select>
                  </div>

                  <label className="flex items-center gap-2 p-2.5 bg-white rounded-xl border border-indigo-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoApproveByAdmin}
                      onChange={(e) => setAutoApproveByAdmin(e.target.checked)}
                      className="rounded text-indigo-600 focus:ring-indigo-500"
                    />
                    <span className="text-xs font-bold text-indigo-900 inline-flex items-center gap-1">
                      <UserCheck className="w-3.5 h-3.5" />
                      Tự phê duyệt ngay
                    </span>
                  </label>
                </div>
              )}

              {/* Target Month */}
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={!isAdmin && !activeModalSchedule.isCurrentMonthOpen}
                  onClick={() => setTargetMonth(activeModalSchedule.currentMonthKey)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    targetMonth === activeModalSchedule.currentMonthKey
                      ? 'border-indigo-600 bg-indigo-50/70 text-indigo-900'
                      : 'border-slate-200 bg-white text-slate-700'
                  } ${!isAdmin && !activeModalSchedule.isCurrentMonthOpen ? 'opacity-50 cursor-not-allowed bg-slate-50' : ''}`}
                >
                  <div className="text-xs font-bold">{activeModalSchedule.currentMonthLabel}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {activeModalSchedule.isCurrentMonthOpen
                      ? `Đang mở (trước ${activeModalSchedule.deadlineDay}/${now.getMonth() + 1})`
                      : isAdmin
                      ? 'Bổ sung tháng hiện tại'
                      : 'Đã hết hạn'}
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setTargetMonth(activeModalSchedule.nextMonthKey)}
                  className={`p-3 rounded-xl border text-left transition-all ${
                    targetMonth === activeModalSchedule.nextMonthKey
                      ? 'border-indigo-600 bg-indigo-50/70 text-indigo-900'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  <div className="text-xs font-bold">{activeModalSchedule.nextMonthLabel}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Kỳ tháng kế tiếp</div>
                </button>
              </div>

              {modalCategory === 'uniform' ? (
                <div className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-2">
                      <label className="block text-xs font-bold text-slate-700">Chọn loại đồng phục</label>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCreateOpen(false);
                          setMainTab('policy');
                        }}
                        className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        Xem quy định & bảng giá
                      </button>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {UNIFORM_ITEMS.map((item) => {
                        const imgBroken = failedImages[item.imageUrl];
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleSelectUniformItem(item.id)}
                            className={`p-3 rounded-xl border-2 text-left transition-all flex items-center sm:items-start gap-2.5 ${
                              selectedUniformId === item.id
                                ? 'border-indigo-600 bg-indigo-50/70'
                                : 'border-slate-200 bg-white hover:border-slate-300'
                            }`}
                          >
                            <div className="w-10 h-10 rounded-lg border border-slate-200 bg-white overflow-hidden shrink-0 flex items-center justify-center">
                              {!imgBroken ? (
                                <img
                                  src={item.imageUrl}
                                  alt={item.name}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setFailedImages((prev) => ({ ...prev, [item.imageUrl]: true }))
                                  }
                                  className="w-full h-full object-contain"
                                />
                              ) : (
                                <FileText className="w-4 h-4 text-slate-400" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-extrabold text-slate-900 truncate">{item.name}</div>
                              <div className="text-[11px] font-semibold text-indigo-700 tabular-nums mt-0.5">
                                {item.price.toLocaleString('vi-VN')}đ · KH {item.depreciation}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5 truncate">{item.subtitle}</div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">Kích cỡ (Size)</label>
                      <select
                        value={uniformSize}
                        onChange={(e) => setUniformSize(e.target.value)}
                        className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none"
                      >
                        {activeUniformItem.sizes.map((sz) => (
                          <option key={sz} value={sz}>
                            Size {sz}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1">
                        Số lượng ({activeUniformItem.unit})
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={uniformQty}
                        onChange={(e) => setUniformQty(Math.max(1, Number(e.target.value) || 1))}
                        className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono tabular-nums text-slate-900 outline-none"
                      />
                    </div>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 text-[11px] text-slate-600 space-y-1">
                    <div className="font-semibold text-slate-800 tabular-nums">
                      Đơn giá tham chiếu: {activeUniformItem.price.toLocaleString('vi-VN')} VNĐ · Khấu hao:{' '}
                      {activeUniformItem.depreciation} · Định mức: {activeUniformItem.quota}
                    </div>
                    <div>
                      Lưu ý: Cần giấy xác nhận đủ chữ ký quản lý VN & HQ và gửi lại đồng phục cũ cho phòng HC khi đổi.
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-slate-700">
                      Danh sách {modalCategory === 'stationery' ? 'văn phòng phẩm' : 'thiết bị'}
                    </label>
                    <button
                      type="button"
                      onClick={handleAddDraftLine}
                      className="text-xs font-bold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Thêm dòng
                    </button>
                  </div>

                  {modalCategory === 'stationery' && (
                    <div className="flex flex-wrap gap-1.5">
                      {STATIONERY_SUGGESTIONS.map((s) => (
                        <button
                          key={s.name}
                          type="button"
                          onClick={() => handleApplySuggestion(s)}
                          className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-[11px] font-medium transition-colors"
                        >
                          + {s.name}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2">
                    {draftItems.map((line, index) => (
                      <div key={line.id} className="grid grid-cols-12 gap-2 items-center">
                        <div className="col-span-6 sm:col-span-7">
                          <input
                            type="text"
                            required={index === 0}
                            value={line.item_name}
                            onChange={(e) => handleUpdateDraftLine(line.id, 'item_name', e.target.value)}
                            placeholder={
                              modalCategory === 'stationery'
                                ? 'Nhập tên văn phòng phẩm...'
                                : 'Nhập tên thiết bị cần mua...'
                            }
                            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:bg-white focus:border-indigo-400"
                          />
                        </div>
                        <div className="col-span-2">
                          <input
                            type="number"
                            min={1}
                            value={line.quantity}
                            onChange={(e) =>
                              handleUpdateDraftLine(line.id, 'quantity', Math.max(1, Number(e.target.value) || 1))
                            }
                            className="w-full px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono tabular-nums text-center outline-none"
                          />
                        </div>
                        <div className="col-span-3 sm:col-span-2">
                          <select
                            value={line.unit}
                            onChange={(e) => handleUpdateDraftLine(line.id, 'unit', e.target.value)}
                            className="w-full px-2 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none"
                          >
                            {UNIT_OPTIONS.map((u) => (
                              <option key={u} value={u}>
                                {u}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleRemoveDraftLine(line.id)}
                            disabled={draftItems.length === 1}
                            className="p-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-30"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Lý do / Ghi chú</label>
                {modalCategory === 'uniform' && (
                  <div className="flex flex-wrap gap-1.5 mb-2">
                    {['Hỏng / rách', 'Đổi size', 'Cấp phát mới', 'Xuống cấp'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setReason(preset)}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-700 text-[11px] font-medium"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                )}
                <textarea
                  rows={2}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ghi chú thêm (không bắt buộc)..."
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-900 outline-none focus:bg-white focus:border-indigo-400 resize-none"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  disabled={isSubmitting}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`px-5 py-2 rounded-xl text-xs font-bold text-white inline-flex items-center gap-1.5 ${
                    isNoel || isTet ? 'bg-red-700 hover:bg-red-800' : 'bg-indigo-600 hover:bg-indigo-700'
                  }`}
                >
                  {isSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  {isAdmin && autoApproveByAdmin ? 'Gửi & Tự duyệt' : 'Gửi đề nghị'}
                </button>
              </div>
            </form>
          </div>
        </div>,
          document.body
        )}

      {/* Admin Edit Modal */}
      {editingReq &&
        isAdmin &&
        createPortal(
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[115] flex items-center justify-center p-4 pt-12 overflow-y-auto animate-fade-in">
            <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[calc(100dvh-4rem)] overflow-y-auto border border-slate-100 animate-zoom-in">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Chỉnh sửa thông tin đề nghị</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingReq.user_name} ({editingReq.employee_id}) · {CATEGORY_LABELS[editingReq.category]}
                </p>
              </div>
              <button
                onClick={() => setEditingReq(null)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Tên vật phẩm / Đồng phục</label>
                <input
                  type="text"
                  required
                  value={editItemName}
                  onChange={(e) => setEditItemName(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 outline-none focus:bg-white focus:border-indigo-400"
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                {editingReq.category === 'uniform' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Size</label>
                    <input
                      type="text"
                      value={editSize}
                      onChange={(e) => setEditSize(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Số lượng</label>
                  <input
                    type="number"
                    min={1}
                    value={editQty}
                    onChange={(e) => setEditQty(Math.max(1, Number(e.target.value) || 1))}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold font-mono tabular-nums outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Đơn vị</label>
                  <input
                    type="text"
                    value={editUnit}
                    onChange={(e) => setEditUnit(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Kỳ đăng ký (YYYY-MM)</label>
                  <input
                    type="month"
                    value={editMonth}
                    onChange={(e) => setEditMonth(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Trạng thái</label>
                  <select
                    value={editStatus}
                    onChange={(e) => {
                      const next = e.target.value as SupplyRequestStatus;
                      setEditStatus(next);
                      if (next === 'completed' && !editCompletedDate) {
                        setEditCompletedDate(toDateInputValue(new Date().toISOString()));
                      }
                    }}
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none"
                  >
                    <option value="pending">Chờ duyệt</option>
                    <option value="approved">Đã duyệt</option>
                    <option value="completed">Đã cấp / Mua</option>
                    <option value="rejected">Từ chối</option>
                  </select>
                </div>
              </div>

              {editStatus === 'completed' && (
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    {editingReq.category === 'uniform' ? 'Ngày đã cấp' : 'Ngày đã cấp / mua'}
                  </label>
                  <input
                    type="date"
                    value={editCompletedDate}
                    onChange={(e) => setEditCompletedDate(e.target.value)}
                    className="w-full px-3 py-2 bg-emerald-50/50 border border-emerald-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:bg-white focus:border-emerald-400 tabular-nums"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Ghi chú / Lý do</label>
                <textarea
                  rows={2}
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium outline-none resize-none"
                />
              </div>

              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingReq(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  {isSavingEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  Lưu thay đổi
                </button>
              </div>
            </form>
          </div>
        </div>,
          document.body
        )}

      {/* Admin Cleanup Old History Modal */}
      {isCleanupOpen &&
        isAdmin &&
        createPortal(
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[115] flex items-center justify-center p-4 pt-12 overflow-y-auto animate-fade-in">
            <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full max-h-[calc(100dvh-4rem)] overflow-y-auto border border-slate-100 animate-zoom-in">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-rose-50 text-rose-600">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">Dọn dữ liệu lịch sử cũ</h3>
                  <p className="text-xs text-slate-500">Xóa các bản ghi quá hạn lưu trữ</p>
                </div>
              </div>
              <button
                onClick={() => setIsCleanupOpen(false)}
                className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Mốc thời gian cũ hơn</label>
                <div className="grid grid-cols-3 gap-2">
                  {([3, 6, 12] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setCleanupMonths(m)}
                      className={`py-2 rounded-xl border text-xs font-bold transition-colors ${
                        cleanupMonths === m
                          ? 'border-rose-500 bg-rose-50 text-rose-700'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {m} tháng
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Danh mục</label>
                <select
                  value={cleanupCategory}
                  onChange={(e) => setCleanupCategory(e.target.value as any)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none"
                >
                  <option value="all">Cả Đồng phục & VPP / Thiết bị</option>
                  <option value="vpp">Chỉ Văn phòng phẩm & Thiết bị</option>
                  <option value="uniform">Chỉ Lịch sử Đồng phục</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">Phạm vi trạng thái</label>
                <select
                  value={cleanupScope}
                  onChange={(e) => setCleanupScope(e.target.value as any)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 outline-none"
                >
                  <option value="finished">Chỉ mục Đã cấp / Đã mua / Từ chối</option>
                  <option value="all">Tất cả bản ghi trước mốc thời gian</option>
                </select>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                <div>
                  Mốc ngày cắt: <strong className="tabular-nums">{cleanupCutoffDate.toLocaleDateString('vi-VN')}</strong>
                </div>
                <div>
                  Số bản ghi sẽ bị xóa:{' '}
                  <strong className={recordsToCleanup.length > 0 ? 'text-rose-600 tabular-nums' : 'text-slate-900'}>
                    {recordsToCleanup.length} bản ghi
                  </strong>
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsCleanupOpen(false)}
                  disabled={isCleaning}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={isCleaning || recordsToCleanup.length === 0}
                  onClick={handleConfirmCleanup}
                  className="px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  {isCleaning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
                  Xóa {recordsToCleanup.length} bản ghi
                </button>
              </div>
            </div>
          </div>
        </div>,
          document.body
        )}

      {/* Document & Uniform Image Lightbox Portal */}
      {previewImage &&
        createPortal(
          <div
            onClick={() => setPreviewImage(null)}
            className="fixed inset-0 bg-slate-900/75 backdrop-blur-sm z-[125] flex items-center justify-center p-4 pt-12 overflow-y-auto animate-fade-in"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full max-h-[calc(100dvh-4rem)] flex flex-col border border-slate-200 overflow-hidden animate-zoom-in"
            >
              <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-slate-900 truncate">{previewImage.title}</h3>
                  {previewImage.subtitle && (
                    <p className="text-xs text-slate-500 mt-0.5 truncate">{previewImage.subtitle}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewImage(null)}
                  className="p-2 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
                  aria-label="Đóng xem ảnh"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-4 sm:p-6 bg-slate-50 overflow-auto flex items-center justify-center">
                {!failedImages[previewImage.url] ? (
                  <img
                    src={previewImage.url}
                    alt={previewImage.title}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [previewImage.url]: true }))
                    }
                    className="max-h-[75dvh] w-auto max-w-full object-contain rounded-lg border border-slate-200 bg-white"
                  />
                ) : (
                  <div className="py-16 text-center text-slate-400 text-xs flex flex-col items-center gap-2">
                    <FileText className="w-10 h-10" />
                    <span>Không thể hiển thị hình ảnh này.</span>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
