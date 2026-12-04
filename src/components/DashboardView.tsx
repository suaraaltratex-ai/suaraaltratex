import React, { useCallback, useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from 'recharts';
import {
  Download,
  FileSpreadsheet,
  RotateCcw,
  Plus,
  Megaphone,
  FileText,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Timer,
  Building2,
  Phone,
  ArrowRight,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { DEFAULT_UI_APPEARANCE, type UiAppearanceConfig } from '../lib/appearance.ts';
import { exportReportsToExcel, exportReportsToPdf, type ExportRow } from '../lib/exportUtils.ts';
import {
  REPORT_CATEGORIES,
  REPORT_STATUSES,
  REPORT_URGENCIES,
  STATUS_LABEL,
  type AuthUser,
  type Company,
  type DashboardFilters,
  type Department,
} from '../types.ts';
import { ExportReportsModal } from './ExportReportsModal.tsx';

interface DashboardData {
  kpi: {
    total: number;
    baru: number;
    dalamProses: number;
    investigasi: number;
    selesai: number;
    terlambat: number;
    berulang: number;
    completionRate: number;
    avgFirstResponseHours: number;
    avgResolutionHours: number;
    topCompany: string;
    topDepartment: string;
  };
  charts: {
    trend: Array<{ period: string; total: number; selesai: number; terlambat: number }>;
    byCompany: Array<{
      companyId: number;
      name: string;
      total: number;
      selesai: number;
      terlambat: number;
      avgResolutionHours: number | null;
    }>;
    byDepartment: Array<{ name: string; total: number }>;
    byCategory: Array<{ name: string; total: number }>;
    byUrgency: Array<{ name: string; total: number }>;
    byStatus: Array<{ name: string; total: number }>;
    managerPerformance: Array<{
      id: number;
      name: string;
      companyName: string | null;
      assignedCount: number;
      resolvedCount: number;
      overdueCount: number;
      avgResolutionHours: number | null;
    }>;
  };
}

interface DashboardViewProps {
  currentUser: AuthUser;
  companies: Company[];
  departments: Department[];
  appearance?: UiAppearanceConfig;
  onCreateReport?: () => void;
  onSelectCompanyForReport?: (companyId: number) => void;
  showExportControls?: boolean;
  focusMode?: 'EXECUTIVE' | 'COMPANIES' | 'MANAGERS' | 'RECAP' | 'SLA';
}

const STATUS_BADGE_MAP: Record<string, string> = {
  BARU: 'bg-sky-100 text-sky-800 border-sky-200',
  DITERIMA: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  DALAM_REVIEW: 'bg-amber-100 text-amber-800 border-amber-200',
  INVESTIGASI: 'bg-purple-100 text-purple-800 border-purple-200',
  MENUNGGU_TANGGAPAN: 'bg-yellow-100 text-yellow-800 border-yellow-200',
  DALAM_PERBAIKAN: 'bg-orange-100 text-orange-800 border-orange-200',
  SELESAI: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  DITOLAK: 'bg-rose-100 text-rose-800 border-rose-200',
  DIBUKA_KEMBALI: 'bg-violet-100 text-violet-800 border-violet-200',
};

export const DashboardView: React.FC<DashboardViewProps> = ({
  currentUser,
  companies,
  departments,
  appearance = DEFAULT_UI_APPEARANCE,
  onCreateReport,
  onSelectCompanyForReport,
  showExportControls = true,
  focusMode = 'EXECUTIVE',
}) => {
  const [filters, setFilters] = useState<DashboardFilters>({
    companyIds: [],
    departmentId: '',
    category: '',
    status: '',
    urgency: '',
    recipientType: '',
    dateFrom: '',
    dateTo: '',
    granularity: 'daily',
  });

  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [includeDetailsInQuickExport, setIncludeDetailsInQuickExport] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filters.companyIds.length > 0) params.set('companyIds', filters.companyIds.join(','));
      if (filters.departmentId) params.set('departmentId', filters.departmentId);
      if (filters.category) params.set('category', filters.category);
      if (filters.status) params.set('status', filters.status);
      if (filters.urgency) params.set('urgency', filters.urgency);
      if (filters.recipientType) params.set('recipientType', filters.recipientType);
      if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
      if (filters.dateTo) params.set('dateTo', filters.dateTo);
      params.set('granularity', filters.granularity);

      const res = await apiRequest<DashboardData>(`/api/analytics/dashboard?${params.toString()}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data analitik.');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard]);

  const toggleCompanyFilter = (companyId: number) => {
    setFilters((prev) => {
      const exists = prev.companyIds.includes(companyId);
      return {
        ...prev,
        companyIds: exists ? prev.companyIds.filter((id) => id !== companyId) : [...prev.companyIds, companyId],
      };
    });
  };

  const resetFilters = () => {
    setFilters({
      companyIds: [],
      departmentId: '',
      category: '',
      status: '',
      urgency: '',
      recipientType: '',
      dateFrom: '',
      dateTo: '',
      granularity: 'daily',
    });
  };

  const handleExport = async (format: 'PDF' | 'EXCEL') => {
    setExporting(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (filters.companyIds.length > 0) params.set('companyIds', filters.companyIds.join(','));
      if (filters.departmentId) params.set('departmentId', filters.departmentId);
      if (filters.category) params.set('category', filters.category);
      if (filters.status) params.set('status', filters.status);
      if (filters.urgency) params.set('urgency', filters.urgency);
      if (filters.recipientType) params.set('recipientType', filters.recipientType);
      if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
      if (filters.dateTo) params.set('dateTo', filters.dateTo);
      params.set('format', format);

      const res = await apiRequest<{ rows: ExportRow[] }>(`/api/analytics/export?${params.toString()}`);
      if (res.rows.length === 0) {
        setError('Tidak ada laporan masuk yang sesuai dengan filter ekspor saat ini.');
        return;
      }

      const scopeLabel =
        filters.companyIds.length === 0
          ? 'Seluruh-Unit'
          : companies
              .filter((c) => filters.companyIds.includes(c.id))
              .map((c) => c.code)
              .join('-');

      const filterParts: string[] = [];
      if (filters.companyIds.length > 0) {
        filterParts.push(
          companies
            .filter((c) => filters.companyIds.includes(c.id))
            .map((c) => c.name)
            .join(', ')
        );
      } else {
        filterParts.push('Semua Perusahaan');
      }
      if (filters.dateFrom || filters.dateTo) {
        filterParts.push(`Tgl ${filters.dateFrom || '...'} s/d ${filters.dateTo || '...'}`);
      }
      if (filters.departmentId) {
        const dept = departments.find((d) => String(d.id) === filters.departmentId);
        if (dept) filterParts.push(`Dept ${dept.name}`);
      }
      if (filters.category) filterParts.push(`Kategori ${filters.category}`);
      if (filters.status) filterParts.push(`Status ${STATUS_LABEL[filters.status] || filters.status}`);
      if (filters.urgency) filterParts.push(`Urgensi ${filters.urgency}`);
      if (filters.recipientType) filterParts.push(`Penerima ${filters.recipientType}`);

      const options = {
        includeDetails: includeDetailsInQuickExport,
        filterSummary: filterParts.join(' · '),
      };

      if (format === 'EXCEL') {
        exportReportsToExcel(res.rows, scopeLabel, options);
      } else {
        exportReportsToPdf(res.rows, scopeLabel, options);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor data.');
    } finally {
      setExporting(false);
    }
  };

  const canFilterCompanies = currentUser.roleCode === 'SUPERADMIN' || currentUser.roleCode === 'OWNER';
  const canExport = currentUser.permissions.includes('analytics.export') && showExportControls;

  return (
    <div className="space-y-6">
      {appearance.welcomeBannerEnabled && (
        <div
          className={`flex items-start gap-3 rounded-lg border px-4 py-3 text-xs ${
            appearance.welcomeBannerTone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : appearance.welcomeBannerTone === 'warning'
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : appearance.welcomeBannerTone === 'neutral'
              ? 'border-slate-200 bg-slate-100 text-slate-900'
              : 'border-blue-200 bg-blue-50 text-blue-950'
          }`}
        >
          <Megaphone className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">{appearance.welcomeBannerTitle}</p>
            {appearance.welcomeBannerMessage && (
              <p className="mt-0.5 opacity-90">{appearance.welcomeBannerMessage}</p>
            )}
          </div>
        </div>
      )}

      {/* Header & Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            {focusMode === 'COMPANIES'
              ? 'Analisis Perbandingan Antarperusahaan'
              : focusMode === 'MANAGERS'
              ? 'Evaluasi Kinerja Manager & Penanggung Jawab'
              : focusMode === 'RECAP'
              ? 'Rekap dan Evaluasi Pelaporan'
              : focusMode === 'SLA'
              ? 'Evaluasi SLA & Kepatuhan Tenggat'
              : currentUser.roleCode === 'EMPLOYEE'
              ? appearance.employeeTitle
              : appearance.executiveTitle}
          </h1>
          <p className="text-xs text-slate-500">
            Data aktual dari basis data ·{' '}
            {filters.companyIds.length === 0
              ? currentUser.roleCode === 'MANAGER'
                ? currentUser.companyName || 'Unit Kerja'
                : `Seluruh Unit ${appearance.groupName}`
              : `${filters.companyIds.length} perusahaan dipilih`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onCreateReport && (
            <button
              type="button"
              onClick={onCreateReport}
              className="inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: appearance.primaryColor }}
            >
              <Plus className="h-3.5 w-3.5" />
              {appearance.topBarCreateButtonLabel || 'Buat Laporan'}
            </button>
          )}
          {canExport && (
            <>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap shrink-0">
                <input
                  type="checkbox"
                  checked={includeDetailsInQuickExport}
                  onChange={(e) => setIncludeDetailsInQuickExport(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300"
                />
                <span>Termasuk Rincian</span>
              </label>
              <button
                type="button"
                onClick={() => setShowExportModal(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-blue-900 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-100 whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Ekspor & Analisa AI
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExport('PDF')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Ekspor PDF
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => void handleExport('EXCEL')}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Ekspor Excel
              </button>
            </>
          )}
        </div>
      </div>

      {/* Multi-Company & Operational Filter Bar */}
      {currentUser.roleCode !== 'EMPLOYEE' && (
        <div className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
          {canFilterCompanies && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-2 text-xs font-medium text-slate-500">Perusahaan:</span>
              <button
                type="button"
                onClick={() => setFilters((p) => ({ ...p, companyIds: [] }))}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  filters.companyIds.length === 0
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                }`}
              >
                Semua Perusahaan
              </button>
              {companies.map((c) => {
                const active = filters.companyIds.includes(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleCompanyFilter(c.id)}
                    className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'border-blue-800 bg-blue-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    {c.name}
                    {!c.is_active ? ' (Nonaktif)' : ''}
                  </button>
                );
              })}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-7">
            <select
              value={filters.departmentId}
              onChange={(e) => setFilters((p) => ({ ...p, departmentId: e.target.value }))}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="">Semua Departemen</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>

            <select
              value={filters.category}
              onChange={(e) => setFilters((p) => ({ ...p, category: e.target.value }))}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="">Semua Kategori</option>
              {REPORT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              value={filters.status}
              onChange={(e) => setFilters((p) => ({ ...p, status: e.target.value }))}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="">Semua Status</option>
              {REPORT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </select>

            <select
              value={filters.urgency}
              onChange={(e) => setFilters((p) => ({ ...p, urgency: e.target.value }))}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="">Semua Urgensi</option>
              {REPORT_URGENCIES.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>

            <select
              value={filters.recipientType}
              onChange={(e) => setFilters((p) => ({ ...p, recipientType: e.target.value }))}
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            >
              <option value="">Semua Penerima</option>
              <option value="OWNER">Owner</option>
              <option value="MANAGER">Manager</option>
              <option value="ADMIN">Admin</option>
              <option value="DEPARTMENT">Departemen</option>
              <option value="CUSTOM">Penerima Khusus</option>
            </select>

            <input
              type="date"
              value={filters.dateFrom}
              onChange={(e) => setFilters((p) => ({ ...p, dateFrom: e.target.value }))}
              aria-label="Dari Tanggal"
              className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
            />

            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={filters.dateTo}
                onChange={(e) => setFilters((p) => ({ ...p, dateTo: e.target.value }))}
                aria-label="Sampai Tanggal"
                className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
              />
              <button
                type="button"
                onClick={resetFilters}
                title="Reset Filter"
                className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* KPI Grid */}
      {loading || !data ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white p-4" />
          ))}
        </div>
      ) : (
        <>
          {appearance.showKpiCards && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-lg border border-slate-200 border-t-4 border-t-blue-600 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-600">Total Laporan</p>
                <span className="rounded-md bg-blue-50 p-1.5 text-blue-700">
                  <FileText className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-slate-900 tabular-nums">{data.kpi.total}</p>
              <span className="mt-1.5 inline-block rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-800">
                Baru: {data.kpi.baru}
              </span>
            </div>

            <div className="rounded-lg border border-slate-200 border-t-4 border-t-amber-500 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-600">Dalam Proses</p>
                <span className="rounded-md bg-amber-50 p-1.5 text-amber-700">
                  <Clock className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-amber-700 tabular-nums">
                {data.kpi.dalamProses}
              </p>
              <span className="mt-1.5 inline-block rounded bg-purple-50 px-1.5 py-0.5 text-[11px] font-medium text-purple-800">
                Investigasi: {data.kpi.investigasi}
              </span>
            </div>

            <div className="rounded-lg border border-slate-200 border-t-4 border-t-emerald-600 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-600">Laporan Selesai</p>
                <span className="rounded-md bg-emerald-50 p-1.5 text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {data.kpi.selesai}
              </p>
              <span className="mt-1.5 inline-block rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-800 tabular-nums">
                Selesai: {data.kpi.completionRate}%
              </span>
            </div>

            <div className="rounded-lg border border-slate-200 border-t-4 border-t-red-600 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-600">Terlambat SLA</p>
                <span className="rounded-md bg-red-50 p-1.5 text-red-700">
                  <AlertTriangle className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-red-700 tabular-nums">
                {data.kpi.terlambat}
              </p>
              <span className="mt-1.5 inline-block rounded bg-red-50 px-1.5 py-0.5 text-[11px] font-medium text-red-800">
                Berulang: {data.kpi.berulang}
              </span>
            </div>

            <div className="rounded-lg border border-slate-200 border-t-4 border-t-violet-600 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-600">Rata-rata Tanggapan</p>
                <span className="rounded-md bg-violet-50 p-1.5 text-violet-700">
                  <Timer className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-1.5 font-mono text-2xl font-bold text-violet-900 tabular-nums">
                {data.kpi.avgFirstResponseHours}j
              </p>
              <span className="mt-1.5 inline-block rounded bg-violet-50 px-1.5 py-0.5 font-mono text-[11px] font-medium text-violet-800 tabular-nums">
                Selesai: {data.kpi.avgResolutionHours}j
              </span>
            </div>

            <div className="rounded-lg border border-slate-200 border-t-4 border-t-teal-600 bg-white p-4 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-600">Unit Teratas</p>
                <span className="rounded-md bg-teal-50 p-1.5 text-teal-700">
                  <Building2 className="h-3.5 w-3.5" />
                </span>
              </div>
              <p className="mt-1.5 truncate text-sm font-bold text-teal-950">{data.kpi.topCompany}</p>
              <span className="mt-1.5 inline-block max-w-full truncate rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-medium text-teal-800">
                Dept: {data.kpi.topDepartment}
              </span>
            </div>
          </div>
          )}

          {/* Employee / Frontend User Service Company Directory */}
          {currentUser.roleCode === 'EMPLOYEE' && (
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Direktori Perusahaan & Unit Layanan {appearance.groupName}
                  </h2>
                  <p className="text-xs text-slate-500">
                    Pilih perusahaan tujuan untuk menyampaikan laporan, kritik, atau saran secara langsung
                  </p>
                </div>
                <span className="rounded-md bg-blue-50 px-2.5 py-1 text-[11px] font-semibold text-blue-800">
                  {companies.filter((c) => Boolean(c.is_active ?? 1) && Boolean(c.show_on_frontend ?? 1)).length}{' '}
                  Unit Aktif
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {companies
                  .filter((c) => Boolean(c.is_active ?? 1) && Boolean(c.show_on_frontend ?? 1))
                  .map((c) => (
                    <div
                      key={c.id}
                      className="flex flex-col justify-between rounded-lg border border-slate-200 border-l-4 border-l-blue-600 bg-slate-50/60 p-4 transition-colors hover:bg-blue-50/30"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-bold text-slate-900">{c.name}</p>
                            <p className="font-mono text-[11px] text-slate-500">
                              {c.code} · {c.unit_type}
                            </p>
                          </div>
                          {c.frontend_badge && (
                            <span className="shrink-0 rounded bg-blue-100 px-2 py-0.5 text-[10px] font-semibold text-blue-800">
                              {c.frontend_badge}
                            </span>
                          )}
                        </div>
                        {c.frontend_description && (
                          <p className="mt-2 text-xs leading-relaxed text-slate-600">
                            {c.frontend_description}
                          </p>
                        )}
                        {c.contact_info && (
                          <p className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700">
                            <Phone className="h-3 w-3 text-blue-700" />
                            {c.contact_info}
                          </p>
                        )}
                      </div>

                      {onSelectCompanyForReport && (
                        <button
                          type="button"
                          onClick={() => onSelectCompanyForReport(c.id)}
                          className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-blue-900"
                        >
                          <span>Buat Laporan ke Unit Ini</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Trend & Company Charts */}
          {currentUser.roleCode !== 'EMPLOYEE' && appearance.showTrendCharts && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-7">
                <div className="mb-4 flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">Tren Volume Laporan</h2>
                    <p className="text-xs text-slate-500">Masuk vs Selesai vs Terlambat</p>
                  </div>
                  <div className="flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-0.5">
                    {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((g) => (
                      <button
                        key={g}
                        type="button"
                        onClick={() => setFilters((p) => ({ ...p, granularity: g }))}
                        className={`rounded px-2 py-1 text-[11px] font-medium ${
                          filters.granularity === g ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                        }`}
                      >
                        {g === 'daily'
                          ? 'Harian'
                          : g === 'weekly'
                          ? 'Mingguan'
                          : g === 'monthly'
                          ? 'Bulanan'
                          : 'Tahunan'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="h-64 w-full">
                  {data.charts.trend.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-xs text-slate-500">
                      Belum ada data tren laporan pada periode ini.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={data.charts.trend}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                        <Tooltip />
                        <Area
                          type="monotone"
                          dataKey="total"
                          name="Total Masuk"
                          stroke="#1e3a8a"
                          fill="#dbeafe"
                          strokeWidth={2}
                        />
                        <Area
                          type="monotone"
                          dataKey="selesai"
                          name="Selesai"
                          stroke="#16a34a"
                          fill="#dcfce7"
                          strokeWidth={2}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-5">
                <div className="mb-4">
                  <h2 className="text-sm font-semibold text-slate-900">Distribusi per Perusahaan</h2>
                  <p className="text-xs text-slate-500">Total laporan dan penyelesaian lintas unit</p>
                </div>
                <div className="h-64 w-full">
                  {data.charts.byCompany.length === 0 ? (
                    <div className="flex h-full items-center justify-center text-xs text-slate-500">
                      Belum ada laporan pada perusahaan yang dipilih.
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.charts.byCompany} layout="vertical" margin={{ left: 16 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                        <YAxis
                          type="category"
                          dataKey="name"
                          width={96}
                          tick={{ fontSize: 11, fill: '#334155' }}
                        />
                        <Tooltip />
                        <Bar dataKey="total" name="Total" fill="#0f172a" radius={[0, 3, 3, 0]} />
                        <Bar dataKey="selesai" name="Selesai" fill="#16a34a" radius={[0, 3, 3, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Secondary Breakdown Charts */}
          {currentUser.roleCode !== 'EMPLOYEE' && appearance.showBreakdownCards && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-lg border border-slate-200 border-t-4 border-t-blue-600 bg-white p-4">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">Kategori Masalah</h3>
                <div className="space-y-2.5">
                  {data.charts.byCategory.length === 0 ? (
                    <p className="text-xs text-slate-500">Belum ada data.</p>
                  ) : (
                    (() => {
                      const maxCat = Math.max(1, ...data.charts.byCategory.map((x) => x.total));
                      return data.charts.byCategory.map((item) => {
                        const pct = Math.round((item.total / maxCat) * 100);
                        return (
                          <div key={item.name} className="space-y-1 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-medium text-slate-700">{item.name}</span>
                              <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono font-semibold text-blue-800 tabular-nums">
                                {item.total}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div className="h-full rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      });
                    })()
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 border-t-4 border-t-indigo-600 bg-white p-4">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">Departemen Terdampak</h3>
                <div className="space-y-2.5">
                  {data.charts.byDepartment.length === 0 ? (
                    <p className="text-xs text-slate-500">Belum ada data.</p>
                  ) : (
                    (() => {
                      const maxDept = Math.max(1, ...data.charts.byDepartment.map((x) => x.total));
                      return data.charts.byDepartment.map((item) => {
                        const pct = Math.round((item.total / maxDept) * 100);
                        return (
                          <div key={item.name} className="space-y-1 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="font-medium text-slate-700">{item.name}</span>
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono font-semibold text-indigo-800 tabular-nums">
                                {item.total}
                              </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                              <div className="h-full rounded-full bg-indigo-600" style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      });
                    })()
                  )}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 border-t-4 border-t-amber-500 bg-white p-4">
                <h3 className="mb-3 text-sm font-semibold text-slate-900">Urgensi & Status</h3>
                <div className="space-y-2 border-b border-slate-100 pb-3">
                  {data.charts.byUrgency.map((item) => (
                    <div key={item.name} className="flex items-center justify-between text-xs">
                      <span
                        className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-semibold ${
                          item.name === 'KRITIS'
                            ? 'border-red-200 bg-red-100 text-red-800'
                            : item.name === 'TINGGI'
                            ? 'border-amber-200 bg-amber-100 text-amber-800'
                            : item.name === 'SEDANG'
                            ? 'border-blue-200 bg-blue-50 text-blue-800'
                            : 'border-slate-200 bg-slate-100 text-slate-700'
                        }`}
                      >
                        Urgensi {item.name}
                      </span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">{item.total}</span>
                    </div>
                  ))}
                </div>
                <div className="mt-3 space-y-2">
                  {data.charts.byStatus.map((item) => (
                    <div key={item.name} className="flex items-center justify-between text-xs">
                      <span
                        className={`inline-flex items-center rounded border px-2 py-0.5 text-[11px] font-medium ${
                          STATUS_BADGE_MAP[item.name] || 'border-slate-200 bg-slate-100 text-slate-700'
                        }`}
                      >
                        {STATUS_LABEL[item.name] || item.name}
                      </span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums">{item.total}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Company Performance & Manager Performance Tables */}
          {currentUser.roleCode !== 'EMPLOYEE' && appearance.showComparisonTables && (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="overflow-hidden rounded-lg border border-slate-200 border-t-4 border-t-teal-600 bg-white">
                <div className="border-b border-slate-200 bg-teal-50/40 px-5 py-3.5">
                  <h3 className="text-sm font-semibold text-slate-900">Perbandingan Performa Perusahaan</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Perusahaan</th>
                        <th className="px-4 py-2.5 text-right font-medium">Total</th>
                        <th className="px-4 py-2.5 text-right font-medium">Selesai</th>
                        <th className="px-4 py-2.5 text-right font-medium">Terlambat</th>
                        <th className="px-4 py-2.5 text-right font-medium">Rata-rata Selesai</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.charts.byCompany.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                            Belum ada laporan pada cakupan filter ini.
                          </td>
                        </tr>
                      ) : (
                        data.charts.byCompany.map((row) => (
                          <tr key={row.companyId} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5 font-medium text-slate-900">{row.name}</td>
                            <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                              {row.total}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700">
                                {row.selesai}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              <span
                                className={`rounded px-1.5 py-0.5 font-semibold ${
                                  row.terlambat > 0 ? 'bg-red-50 text-red-700' : 'text-slate-400'
                                }`}
                              >
                                {row.terlambat}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono text-slate-600 tabular-nums">
                              {row.avgResolutionHours ? `${row.avgResolutionHours.toFixed(1)} jam` : '-'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="overflow-hidden rounded-lg border border-slate-200 border-t-4 border-t-violet-600 bg-white">
                <div className="border-b border-slate-200 bg-violet-50/40 px-5 py-3.5">
                  <h3 className="text-sm font-semibold text-slate-900">Rekap Kinerja Manager</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5 font-medium">Manager</th>
                        <th className="px-4 py-2.5 font-medium">Unit</th>
                        <th className="px-4 py-2.5 text-right font-medium">Ditugaskan</th>
                        <th className="px-4 py-2.5 text-right font-medium">Selesai</th>
                        <th className="px-4 py-2.5 text-right font-medium">Terlambat</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.charts.managerPerformance.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                            Belum ada akun Manager terdaftar.
                          </td>
                        </tr>
                      ) : (
                        data.charts.managerPerformance.map((m) => (
                          <tr key={m.id} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5 font-medium text-slate-900">{m.name}</td>
                            <td className="px-4 py-2.5 text-slate-600">{m.companyName || '-'}</td>
                            <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                              {m.assignedCount}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-semibold text-emerald-700">
                                {m.resolvedCount}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              <span
                                className={`rounded px-1.5 py-0.5 font-semibold ${
                                  m.overdueCount > 0 ? 'bg-red-50 text-red-700' : 'text-slate-400'
                                }`}
                              >
                                {m.overdueCount}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {canExport && (
        <ExportReportsModal
          isOpen={showExportModal}
          onClose={() => setShowExportModal(false)}
          currentUser={currentUser}
          companies={companies}
          departments={departments}
          initialFilters={{
            companyIds: filters.companyIds,
            departmentId: filters.departmentId,
            category: filters.category,
            status: filters.status,
            urgency: filters.urgency,
            recipientType: filters.recipientType,
            dateFrom: filters.dateFrom,
            dateTo: filters.dateTo,
          }}
        />
      )}
    </div>
  );
};
