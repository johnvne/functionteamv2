
import React, { useState, useEffect, useRef, useContext } from 'react';
import { Card } from '../ui/Card';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell } from 'recharts';
import { Wrench, TrendingUp, Loader2, Package, ShoppingBag, BarChart as BarChartIcon, Activity, Snowflake, TreePine } from 'lucide-react';
import { useDashboardDataQuery } from '../../hooks/useSupabaseQueries';
import { ThemeContext } from '../../../App';

const DEFAULT_COLORS = ['#6366f1', '#a855f7', '#ec4899', '#f59e0b', '#10b981', '#3b82f6'];
const NOEL_COLORS = ['#0284c7', '#15803d', '#b91c1c', '#d97706', '#0ea5e9', '#475569'];

interface SafeChartContainerProps {
  children: React.ReactNode;
  height?: number;
  hasData?: boolean;
}

const SafeChartContainer: React.FC<SafeChartContainerProps> = ({ children, height = 300, hasData = true }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState({ width: 0, height: 0 });
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
    if (!containerRef.current) return;

    const observer = new ResizeObserver((entries) => {
      if (!entries.length) return;
      const { width, height: contentHeight } = entries[0].contentRect;
      if (width > 0) {
        setDimensions({ width, height: contentHeight || height });
      }
    });

    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [height]);

  if (!hasData) {
    return (
      <div style={{ height }} className="w-full flex flex-col items-center justify-center bg-slate-50/50 rounded-[2rem] border-2 border-dashed border-slate-200">
         <div className="p-4 bg-white rounded-2xl shadow-sm mb-3">
            <BarChartIcon className="w-8 h-8 text-slate-200" />
         </div>
         <span className="text-slate-400 text-[10px] font-black uppercase tracking-widest italic">Dữ liệu phân tích đang trống</span>
      </div>
    );
  }

  return (
    <div 
      ref={containerRef} 
      style={{ height: `${height}px`, width: '100%', position: 'relative' }} 
      className="overflow-hidden" 
    >
      {isMounted && dimensions.width > 0 ? (
        <ResponsiveContainer width="100%" height="100%">
          {children as React.ReactElement}
        </ResponsiveContainer>
      ) : (
        <div className="w-full h-full flex items-center justify-center">
           <Loader2 className="w-6 h-6 text-indigo-500 animate-spin" />
        </div>
      )}
    </div>
  );
};

export const DashboardStats: React.FC = () => {
  const { theme } = useContext(ThemeContext);
  const isNoel = theme === 'noel';
  const { data, isLoading } = useDashboardDataQuery();

  const chartColors = isNoel ? NOEL_COLORS : DEFAULT_COLORS;

  const stats = data?.stats || {
    totalToolsQuantity: 0,
    totalToolsAvailable: 0,
    borrowedTools: 0,
    pendingRequests: 0,
  };
  const pieData = data?.pieData || [];
  const barData = data?.barData || [];

  if (isLoading && !data) {
    return (
        <div className="flex h-[60vh] items-center justify-center">
            <div className="flex flex-col items-center gap-4">
              <Loader2 className={`w-10 h-10 animate-spin opacity-30 ${isNoel ? 'text-sky-600' : 'text-indigo-600'}`} />
              <p className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Đang đồng bộ dữ liệu...</p>
            </div>
        </div>
    );
  }

  const statCards = isNoel
    ? [
        { label: 'Kho thiết bị', val: stats.totalToolsQuantity, icon: Package, bg: 'bg-sky-50', text: 'text-sky-700', orb: 'bg-sky-500/8' },
        { label: 'Yêu cầu mới', val: stats.pendingRequests, icon: TrendingUp, bg: 'bg-red-50', text: 'text-red-700', orb: 'bg-red-500/8' },
        { label: 'Sẵn sàng', val: stats.totalToolsAvailable, icon: Wrench, bg: 'bg-emerald-50', text: 'text-emerald-700', orb: 'bg-emerald-500/8' },
        { label: 'Đang mượn', val: stats.borrowedTools, icon: ShoppingBag, bg: 'bg-amber-50', text: 'text-amber-700', orb: 'bg-amber-500/8' }
      ]
    : [
        { label: 'Kho thiết bị', val: stats.totalToolsQuantity, icon: Package, bg: 'bg-indigo-50', text: 'text-indigo-600', orb: 'bg-indigo-500/5' },
        { label: 'Yêu cầu mới', val: stats.pendingRequests, icon: TrendingUp, bg: 'bg-purple-50', text: 'text-purple-600', orb: 'bg-purple-500/5' },
        { label: 'Sẵn sàng', val: stats.totalToolsAvailable, icon: Wrench, bg: 'bg-emerald-50', text: 'text-emerald-600', orb: 'bg-emerald-500/5' },
        { label: 'Đang mượn', val: stats.borrowedTools, icon: ShoppingBag, bg: 'bg-amber-50', text: 'text-amber-600', orb: 'bg-amber-500/5' }
      ];

  return (
    <div className="space-y-8 animate-page-transition max-w-7xl mx-auto">
      <div
        className={`flex flex-col md:flex-row md:items-center justify-between gap-4 ${
          isNoel
            ? 'rounded-2xl bg-gradient-to-r from-[#0c2740] via-[#0f3d33] to-[#7f1d1d] p-6 text-white border border-sky-200/20 shadow-lg'
            : ''
        }`}
      >
        <div className="flex items-center gap-3.5">
          {isNoel && (
            <div className="w-11 h-11 rounded-xl bg-white/15 border border-white/20 flex items-center justify-center shrink-0">
              <TreePine className="w-6 h-6 text-emerald-200" />
            </div>
          )}
          <div>
            <h1 className={`text-2xl md:text-3xl font-black tracking-tight leading-none ${isNoel ? 'text-white' : 'text-slate-900 uppercase italic'}`}>
              Tổng quan V1
            </h1>
            <p className={`text-xs font-semibold mt-1.5 ${isNoel ? 'text-sky-100/80' : 'text-[10px] font-black text-slate-400 uppercase tracking-[0.3em] ml-1'}`}>
              {isNoel ? 'Giáng Sinh An Lành · Hệ thống quản lý vận hành Team V1' : 'Live tracking system'}
            </p>
          </div>
        </div>

        <div
          className={`flex items-center gap-2.5 px-4 py-2.5 rounded-xl border text-xs font-bold shrink-0 ${
            isNoel
              ? 'bg-white/10 border-white/20 text-sky-100 backdrop-blur-sm'
              : 'bg-white border-slate-100 text-slate-600 shadow-sm'
          }`}
        >
          {isNoel ? (
            <>
              <Snowflake className="w-4 h-4 text-sky-200" />
              <span>Mùa đông · Noel</span>
            </>
          ) : (
            <span className="text-[10px] font-black uppercase tracking-widest">Hệ thống đang hoạt động</span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
        {statCards.map((c, i) => (
          <Card
            key={i}
            className={`hover-lift group relative overflow-hidden bg-white ${
              isNoel ? 'border border-sky-200/70 shadow-sm' : 'border-none'
            }`}
          >
            <div className={`absolute -top-4 -right-4 w-24 h-24 ${c.orb} rounded-full transition-transform group-hover:scale-150`}></div>
            <div className="flex justify-between items-start mb-6 relative">
              <div className={`p-4 ${c.bg} ${c.text} rounded-2xl`}>
                <c.icon className="w-6 h-6" />
              </div>
              <Activity className="w-4 h-4 text-slate-200" />
            </div>
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">{c.label}</p>
            <p className="text-3xl font-black text-slate-900 tabular-nums">{c.val}</p>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <Card
          className={`lg:col-span-8 p-8 md:p-10 bg-white ${
            isNoel ? 'border border-sky-200/70 shadow-md' : 'border-none shadow-xl'
          }`}
          title="Hoạt động mượn đồ"
        >
          <div className="mb-8">
            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest italic">Thống kê 7 ngày gần nhất</p>
          </div>
          <SafeChartContainer height={300} hasData={barData.some(d => d.requests > 0)}>
            <BarChart data={barData} margin={{ top: 0, right: 0, left: -25, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={isNoel ? '#e0f2fe' : '#f1f5f9'} />
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 10, fontWeight: 700}} dy={10} />
              <YAxis axisLine={false} tickLine={false} tick={{fill: '#64748b', fontSize: 10, fontWeight: 700}} />
              <Tooltip cursor={{fill: isNoel ? '#f0f9ff' : '#f8fafc'}} contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 20px 40px rgba(0,0,0,0.1)', padding: '12px' }} />
              <Bar dataKey="requests" fill={isNoel ? '#b91c1c' : '#6366f1'} radius={[8, 8, 0, 0]} barSize={28} />
            </BarChart>
          </SafeChartContainer>
        </Card>

        <Card
          className={`lg:col-span-4 p-8 md:p-10 bg-white flex flex-col ${
            isNoel ? 'border border-sky-200/70 shadow-md' : 'border-none shadow-xl'
          }`}
          title="Tình trạng kho"
        >
          <div className="flex-1 min-h-[200px] flex items-center justify-center mt-6">
            <SafeChartContainer height={220} hasData={pieData.length > 0}>
              <PieChart>
                <Pie data={pieData} cx="50%" cy="50%" innerRadius={70} outerRadius={90} paddingAngle={10} dataKey="value" nameKey="name">
                  {pieData.map((_, index) => (<Cell key={`cell-${index}`} fill={chartColors[index % chartColors.length]} strokeWidth={0} />))}
                </Pie>
                <text x="50%" y="50%" textAnchor="middle" dominantBaseline="middle" className="text-slate-900 text-3xl font-black">{stats.totalToolsQuantity}</text>
              </PieChart>
            </SafeChartContainer>
          </div>
          
          <div className="grid grid-cols-1 gap-2 mt-8">
              {pieData.map((entry, index) => (
                  <div key={index} className={`flex items-center justify-between p-4 rounded-2xl border transition-colors ${isNoel ? 'bg-sky-50/40 border-sky-100' : 'bg-slate-50 border-slate-100'}`}>
                      <div className="flex items-center gap-3">
                        <div className="w-3 h-3 rounded-full" style={{ backgroundColor: chartColors[index % chartColors.length] }}></div>
                        <span className="text-[10px] font-black text-slate-600 uppercase tracking-tight">{entry.name}</span>
                      </div>
                      <span className="text-xs font-black text-slate-900 tabular-nums">{entry.value}</span>
                  </div>
              ))}
          </div>
        </Card>
      </div>
    </div>
  );
};
