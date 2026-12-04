import React, { useEffect, useMemo, useState } from 'react';
import { X, FileSpreadsheet, Download, Sparkles, AlertCircle, CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatRupiah } from '../lib/formatters.ts';
import {
  exportReportsToExcel,
  exportReportsToPdf,
  type ExportAiSummary,
  type ExportRow,
} from '../lib/exportUtils.ts';
import {
  REPORT_CATEGORIES,
  REPORT_STATUSES,
  REPORT_URGENCIES,
  STATUS_LABEL,
  type AuthUser,
  type Company,
  type Department,
} from '../types.ts';

interface ExportReportsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AuthUser;
  companies: Company[];
  departments: Department[];
  initialFilters?: {
    companyIds?: number[];
    departmentId?: string;
    category?: string;
    status?: string;
    urgency?: string;
    recipientType?: string;
    month?: string;
    dateFrom?: string;
    dateTo?: string;
    search?: string;
  };
}

export const ExportReportsModal: React.FC<ExportReportsModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  companies,
  departments,
  initialFilters,
}) => {
  const canFilterCompanies = currentUser.roleCode === 'SUPERADMIN' || currentUser.roleCode === 'OWNER';
  const canUseAi = currentUser.permissions.includes('ai.view');

  const [companyIds, setCompanyIds] = useState<number[]>(initialFilters?.companyIds || []);
  const [departmentId, setDepartmentId] = useState(initialFilters?.departmentId || '');
  const [category, setCategory] = useState(initialFilters?.category || '');
  const [status, setStatus] = useState(initialFilters?.status || '');
  const [urgency, setUrgency] = useState(initialFilters?.urgency || '');
  const [recipientType, setRecipientType] = useState(initialFilters?.recipientType || '');
  const [month, setMonth] = useState(initialFilters?.month || '');
  const [dateFrom, setDateFrom] = useState(initialFilters?.dateFrom || '');
  const [dateTo, setDateTo] = useState(initialFilters?.dateTo || '');
  const [search, setSearch] = useState(initialFilters?.search || '');

  // Manual export scope controls
  const [includeDetails, setIncludeDetails] = useState(false);
  const [includeAi, setIncludeAi] = useState(false);
  const [preferredProvider, setPreferredProvider] = useState<'AUTO' | 'GEMINI' | 'CLAUDE' | 'OPENAI'>('AUTO');
  const [availableProviders, setAvailableProviders] = useState<
    Array<{ provider_code: string; display_name: string; is_enabled: number; is_primary: number }>
  >([]);
  const [manualAiSummary, setManualAiSummary] = useState<ExportAiSummary | null>(null);
  const [aiQuota, setAiQuota] = useState<{
    masterAiEnabled: boolean;
    dailyTokenLimit: number;
    dailyTokensUsed: number;
    perUserDailyTokenLimit: number;
    userTodayTokens: number;
    todayCostIdr?: number;
    userTodayCostIdr?: number;
    features?: { exportAi: boolean };
  } | null>(null);
  const [generatingAi, setGeneratingAi] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'PDF' | 'EXCEL' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setCompanyIds(initialFilters?.companyIds || []);
    setDepartmentId(initialFilters?.departmentId || '');
    setCategory(initialFilters?.category || '');
    setStatus(initialFilters?.status || '');
    setUrgency(initialFilters?.urgency || '');
    setRecipientType(initialFilters?.recipientType || '');
    setMonth(initialFilters?.month || '');
    setDateFrom(initialFilters?.dateFrom || '');
    setDateTo(initialFilters?.dateTo || '');
    setSearch(initialFilters?.search || '');
    setError(null);
    setNotice(null);
  }, [isOpen, initialFilters]);

  useEffect(() => {
    if (!isOpen || !canUseAi) return;
    void (async () => {
      try {
        const [res, quotaRes] = await Promise.all([
          apiRequest<{
            providers: Array<{
              provider_code: string;
              display_name: string;
              is_enabled: number;
              is_primary: number;
            }>;
          }>('/api/ai/analysis/providers'),
          apiRequest<{
            masterAiEnabled: boolean;
            dailyTokenLimit: number;
            dailyTokensUsed: number;
            perUserDailyTokenLimit: number;
            userTodayTokens: number;
            todayCostIdr?: number;
            userTodayCostIdr?: number;
            features?: { exportAi: boolean };
          }>('/api/ai/analysis/quota'),
        ]);
        setAvailableProviders(res.providers.filter((p) => p.is_enabled === 1));
        setAiQuota(quotaRes);
      } catch {
        // ignore
      }
    })();
  }, [isOpen, canUseAi]);

  const visibleDepartments = useMemo(() => {
    if (companyIds.length === 0) return departments;
    return departments.filter((d) => companyIds.includes(d.company_id));
  }, [departments, companyIds]);

  if (!isOpen) return null;

  const toggleCompany = (id: number) => {
    setCompanyIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
    setManualAiSummary(null);
  };

  const buildFilterSummary = () => {
    const parts: string[] = [];
    if (companyIds.length > 0) {
      parts.push(
        companies
          .filter((c) => companyIds.includes(c.id))
          .map((c) => c.name)
          .join(', ')
      );
    } else {
      parts.push('Semua Perusahaan');
    }
    if (month) parts.push(`Bulan ${month}`);
    if (dateFrom || dateTo) parts.push(`Tgl ${dateFrom || '...'} s/d ${dateTo || '...'}`);
    if (departmentId) {
      const dept = departments.find((d) => String(d.id) === departmentId);
      if (dept) parts.push(`Dept ${dept.name}`);
    }
    if (category) parts.push(`Kategori ${category}`);
    if (status) parts.push(`Status ${STATUS_LABEL[status] || status}`);
    if (urgency) parts.push(`Urgensi ${urgency}`);
    if (recipientType) parts.push(`Penerima ${recipientType}`);
    if (search.trim()) parts.push(`Kata Kunci "${search.trim()}"`);
    return parts.join(' · ');
  };

  const handleGenerateManualAi = async () => {
    setError(null);
    setNotice(null);
    setGeneratingAi(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        reportCount: number;
        provider: string;
        modelId: string;
        tokenUsage?: { totalTokens: number; costIdr?: number };
        analysis: {
          summary: string;
          facts?: string[];
          patterns?: string[];
          risks?: string[];
          recommendations?: string[];
          referencedTickets?: string[];
        };
      }>('/api/analytics/export/ai-summary', {
        method: 'POST',
        body: JSON.stringify({
          companyIds,
          departmentId: departmentId || undefined,
          category: category || undefined,
          status: status || undefined,
          urgency: urgency || undefined,
          recipientType: recipientType || undefined,
          month: month || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          search: search.trim() || undefined,
          preferredProvider: preferredProvider === 'AUTO' ? undefined : preferredProvider,
        }),
      });

      setIncludeAi(true);
      setManualAiSummary({
        provider: res.provider,
        modelId: res.modelId,
        summary: res.analysis.summary,
        facts: res.analysis.facts || [],
        patterns: res.analysis.patterns || [],
        risks: res.analysis.risks || [],
        recommendations: res.analysis.recommendations || [],
        referencedTickets: res.analysis.referencedTickets || [],
      });
      apiRequest<typeof aiQuota>('/api/ai/analysis/quota')
        .then((q) => setAiQuota(q))
        .catch(() => undefined);
      const tokenStr = res.tokenUsage
        ? ` · ${res.tokenUsage.totalTokens.toLocaleString('id-ID')} token (${formatRupiah(
            res.tokenUsage.costIdr ?? 0
          )})`
        : '';
      setNotice(
        `Analisa AI eksekutif berhasil dibuat (${res.provider}${tokenStr}) dari ${res.reportCount} laporan dan siap disertakan ke file ekspor.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menjalankan analisa AI.');
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleDownloadExport = async (format: 'PDF' | 'EXCEL') => {
    setError(null);
    setNotice(null);
    setExportingFormat(format);
    try {
      const params = new URLSearchParams();
      if (companyIds.length > 0) params.set('companyIds', companyIds.join(','));
      if (departmentId) params.set('departmentId', departmentId);
      if (category) params.set('category', category);
      if (status) params.set('status', status);
      if (urgency) params.set('urgency', urgency);
      if (recipientType) params.set('recipientType', recipientType);
      if (month) params.set('month', month);
      if (dateFrom) params.set('dateFrom', dateFrom);
      if (dateTo) params.set('dateTo', dateTo);
      if (search.trim()) params.set('search', search.trim());
      if (includeAi && canUseAi) params.set('includeAi', '1');
      params.set('format', format);

      const res = await apiRequest<{ rows: ExportRow[] }>(`/api/analytics/export?${params.toString()}`);
      if (res.rows.length === 0) {
        setError('Tidak ada laporan masuk yang sesuai dengan filter ekspor saat ini.');
        return;
      }

      const scopeLabel =
        companyIds.length === 0
          ? 'Seluruh-Unit'
          : companies
              .filter((c) => companyIds.includes(c.id))
              .map((c) => c.code)
              .join('-');

      const options = {
        includeAi: includeAi && canUseAi,
        includeDetails,
        aiSummary: includeAi && canUseAi ? manualAiSummary : null,
        filterSummary: buildFilterSummary(),
      };

      if (format === 'EXCEL') {
        exportReportsToExcel(res.rows, scopeLabel, options);
      } else {
        exportReportsToPdf(res.rows, scopeLabel, options);
      }

      const extras: string[] = [];
      if (options.includeDetails) extras.push('Rincian Lengkap');
      if (options.includeAi) extras.push('Analisa AI');
      setNotice(
        `${res.rows.length} laporan masuk berhasil diekspor ke ${format}${
          extras.length > 0 ? ` (dengan ${extras.join(' & ')})` : ''
        }.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor laporan.');
    } finally {
      setExportingFormat(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="relative max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-200 bg-white px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Ekspor Hasil Kritik & Laporan Masuk
            </h2>
            <p className="text-xs text-slate-500">
              Pilih filter perusahaan, bulan, tanggal, departemen, kategori, penerima, dan sertakan analisa AI secara manual
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Tutup"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-5 p-6">
          {error && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* Company multi-select */}
          {canFilterCompanies && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700">
                Filter Perusahaan / Unit
              </label>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setCompanyIds([]);
                    setManualAiSummary(null);
                  }}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    companyIds.length === 0
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                  }`}
                >
                  Semua Perusahaan
                </button>
                {companies.map((c) => {
                  const selected = companyIds.includes(c.id);
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleCompany(c.id)}
                      className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-blue-800 bg-blue-900 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      {c.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Month & Date Range */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Filter Bulan</label>
              <input
                type="month"
                value={month}
                onChange={(e) => {
                  setMonth(e.target.value);
                  setManualAiSummary(null);
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Dari Tanggal</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => {
                  setDateFrom(e.target.value);
                  setManualAiSummary(null);
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Sampai Tanggal</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => {
                  setDateTo(e.target.value);
                  setManualAiSummary(null);
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
            </div>
          </div>

          {/* Department, Category, Status, Urgency, Recipient, Search */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Departemen</label>
              <select
                value={departmentId}
                onChange={(e) => {
                  setDepartmentId(e.target.value);
                  setManualAiSummary(null);
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
              >
                <option value="">Semua Departemen</option>
                {visibleDepartments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.company_name ? `${d.company_name} — ${d.name}` : d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Kategori</label>
              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setManualAiSummary(null);
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
              >
                <option value="">Semua Kategori</option>
                {REPORT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Tujuan Penerima</label>
              <select
                value={recipientType}
                onChange={(e) => {
                  setRecipientType(e.target.value);
                  setManualAiSummary(null);
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
              >
                <option value="">Semua Penerima</option>
                <option value="OWNER">Owner</option>
                <option value="MANAGER">Manager</option>
                <option value="ADMIN">Admin</option>
                <option value="DEPARTMENT">Departemen</option>
                <option value="CUSTOM">Penerima Khusus</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Status Laporan</label>
              <select
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setManualAiSummary(null);
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
              >
                <option value="">Semua Status</option>
                {REPORT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABEL[s]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Urgensi</label>
              <select
                value={urgency}
                onChange={(e) => {
                  setUrgency(e.target.value);
                  setManualAiSummary(null);
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
              >
                <option value="">Semua Urgensi</option>
                {REPORT_URGENCIES.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Kata Kunci</label>
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setManualAiSummary(null);
                }}
                placeholder="Nomor tiket / judul / isi..."
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
              />
            </div>
          </div>

          {/* Optional Full Per-Ticket Details */}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs">
            <input
              type="checkbox"
              checked={includeDetails}
              onChange={(e) => setIncludeDetails(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300"
            />
            <div>
              <span className="font-semibold text-slate-900">
                Sertakan Rincian Lengkap Per Tiket (halaman / sheet selanjutnya)
              </span>
              <p className="mt-0.5 text-[11px] text-slate-600">
                Jika dicentang, PDF menambahkan rincian investigasi, tindakan korektif, tenggat SLA, lampiran, dan analisa AI per tiket pada halaman kertas berikutnya (serta sheet &ldquo;Rincian Lengkap&rdquo; di Excel). Jika tidak dicentang, ekspor hanya menampilkan tabel rekap laporan agar ringkas.
              </p>
            </div>
          </label>

          {/* Manual AI Analysis Inclusion Box */}
          {canUseAi && (
            <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                  <input
                    type="checkbox"
                    checked={includeAi}
                    onChange={(e) => setIncludeAi(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300"
                  />
                  <span>Sertakan Analisa AI pada hasil ekspor (Excel / PDF)</span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={preferredProvider}
                    onChange={(e) =>
                      setPreferredProvider(e.target.value as 'AUTO' | 'GEMINI' | 'CLAUDE' | 'OPENAI')
                    }
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                  >
                    <option value="AUTO">Engine Otomatis (Primary)</option>
                    {availableProviders.map((p) => (
                      <option key={p.provider_code} value={p.provider_code}>
                        {p.display_name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={
                      generatingAi ||
                      (aiQuota !== null && (!aiQuota.masterAiEnabled || aiQuota.features?.exportAi === false))
                    }
                    onClick={() => void handleGenerateManualAi()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-blue-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50 whitespace-nowrap"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    {generatingAi ? 'Menganalisis...' : 'Proses Analisa AI (Manual)'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                <p>
                  Analisa AI wajib diklik manual dan memakai kuota token aktif.
                </p>
                {aiQuota && (
                  <span className="font-mono text-slate-700 tabular-nums">
                    Token Anda: {aiQuota.userTodayTokens.toLocaleString('id-ID')}/
                    {aiQuota.perUserDailyTokenLimit > 0
                      ? aiQuota.perUserDailyTokenLimit.toLocaleString('id-ID')
                      : '∞'}{' '}
                    ({formatRupiah(aiQuota.userTodayCostIdr ?? 0)} · Global:{' '}
                    {formatRupiah(aiQuota.todayCostIdr ?? 0)})
                  </span>
                )}
              </div>

              {manualAiSummary && (
                <div className="rounded-md border border-slate-200 bg-white p-3.5 text-xs">
                  <p className="font-semibold text-slate-900">
                    Pratinjau Analisa AI ({manualAiSummary.provider} · {manualAiSummary.modelId})
                  </p>
                  <p className="mt-1.5 text-slate-700">{manualAiSummary.summary}</p>
                  {manualAiSummary.recommendations && manualAiSummary.recommendations.length > 0 && (
                    <ul className="mt-2 list-disc space-y-0.5 pl-4 text-slate-600">
                      {manualAiSummary.recommendations.slice(0, 3).map((rec, i) => (
                        <li key={i}>{rec}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Export Action Footer */}
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Tutup
            </button>
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => void handleDownloadExport('EXCEL')}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-900 bg-white px-4 py-2 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {exportingFormat === 'EXCEL' ? 'Mengekspor Excel...' : 'Ekspor Excel (.xlsx)'}
            </button>
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => void handleDownloadExport('PDF')}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" />
              {exportingFormat === 'PDF' ? 'Mengekspor PDF...' : 'Ekspor PDF (.pdf)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
