import React, { useCallback, useEffect, useState } from 'react';
import {
  Search,
  Send,
  Paperclip,
  Download,
  CheckCircle2,
  Clock,
  Plus,
  Sparkles,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest, downloadProtectedFile } from '../lib/api.ts';
import { formatRupiah } from '../lib/formatters.ts';
import {
  REPORT_CATEGORIES,
  REPORT_STATUSES,
  STATUS_LABEL,
  type AuthUser,
  type Company,
  type Department,
  type ReportStatus,
  type ReportSummary,
} from '../types.ts';
import { ExportReportsModal } from './ExportReportsModal.tsx';

interface ReportsWorkspaceProps {
  currentUser: AuthUser;
  companies: Company[];
  departments: Department[];
  onCreateReport?: () => void;
  onReportsChanged?: () => void;
  defaultTab?: 'ALL' | 'INVESTIGATION' | 'TRIAGE' | 'CHAT';
}

const STATUS_PILL_STYLE: Record<string, string> = {
  BARU: 'border-sky-200 bg-sky-100 text-sky-800',
  DITERIMA: 'border-indigo-200 bg-indigo-100 text-indigo-800',
  DALAM_REVIEW: 'border-amber-200 bg-amber-100 text-amber-800',
  INVESTIGASI: 'border-purple-200 bg-purple-100 text-purple-800',
  MENUNGGU_TANGGAPAN: 'border-yellow-200 bg-yellow-100 text-yellow-800',
  DALAM_PERBAIKAN: 'border-orange-200 bg-orange-100 text-orange-800',
  SELESAI: 'border-emerald-200 bg-emerald-100 text-emerald-800',
  DITOLAK: 'border-rose-200 bg-rose-100 text-rose-800',
  DIBUKA_KEMBALI: 'border-violet-200 bg-violet-100 text-violet-800',
};

const URGENCY_PILL_STYLE: Record<string, string> = {
  KRITIS: 'border-red-200 bg-red-100 text-red-800',
  TINGGI: 'border-amber-200 bg-amber-100 text-amber-800',
  SEDANG: 'border-blue-200 bg-blue-50 text-blue-800',
  RENDAH: 'border-slate-200 bg-slate-100 text-slate-700',
};

interface ReportDetailPayload {
  report: ReportSummary;
  involvedCompanies: Array<{ id: number; name: string; code: string; involvement_role: string }>;
  recipients: Array<{ id: number; recipient_type: string; recipient_label: string }>;
  attachments: Array<{
    id: number;
    attachment_scope: string;
    original_filename: string;
    mime_type: string;
    file_size: number;
    uploader_role: string;
    created_at: string;
  }>;
  messages: Array<{
    id: number;
    sender_role: string;
    sender_display_name: string;
    is_internal_note: number;
    message: string;
    created_at: string;
  }>;
  histories: Array<{
    id: number;
    from_status: string | null;
    to_status: string;
    changed_by_name: string;
    reason: string | null;
    created_at: string;
  }>;
  investigation: {
    id: number;
    investigator_user_id: number | null;
    investigator_name?: string | null;
    summary: string;
    findings: string;
    evidence_request_note: string;
    status: string;
    updated_at: string;
  } | null;
  correctiveActions: Array<{
    id: number;
    action_plan: string;
    pic_name: string;
    target_date: string;
    completion_evidence: string | null;
    status: string;
  }>;
  ratings: Array<{
    id: number;
    rating: string;
    feedback: string | null;
    reopen_requested: number;
    reopen_reason: string | null;
    created_at: string;
  }>;
  escalations: Array<{
    id: number;
    escalated_from_role: string;
    escalated_to_role: string;
    reason: string;
    created_at: string;
  }>;
  aiIntake: {
    provider_code: string;
    model_id: string;
    summary: string;
    facts_json: string;
    allegations_json: string;
    risks_json: string;
    recommendations_json: string;
    suggested_category: string | null;
    suggested_urgency: string | null;
    suggested_recipient: string | null;
    duplicate_candidates_json: string | null;
  } | null;
}

export const ReportsWorkspace: React.FC<ReportsWorkspaceProps> = ({
  currentUser,
  companies,
  departments,
  onCreateReport,
  onReportsChanged,
  defaultTab = 'ALL',
}) => {
  const isStaff = currentUser.roleCode !== 'EMPLOYEE';
  const isSuperadmin = currentUser.roleCode === 'SUPERADMIN';
  const canExport = currentUser.permissions.includes('analytics.export');
  const [showExportModal, setShowExportModal] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; ticketNumber: string; title: string } | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  const [reports, setReports] = useState<ReportSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<ReportDetailPayload | null>(null);
  const [managers, setManagers] = useState<Array<{ id: number; name: string; company_name: string | null }>>([]);

  const [search, setSearch] = useState('');
  const [filterCompanyId, setFilterCompanyId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');

  // Chat & Internal notes
  const [messageText, setMessageText] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);

  // Status & Triage update
  const [nextStatus, setNextStatus] = useState<ReportStatus>('DITERIMA');
  const [statusReason, setStatusReason] = useState('');
  const [triageCategory, setTriageCategory] = useState('');
  const [triageManagerId, setTriageManagerId] = useState('');

  // Investigation & Corrective Action
  const [invSummary, setInvSummary] = useState('');
  const [invFindings, setInvFindings] = useState('');
  const [invEvidenceReq, setInvEvidenceReq] = useState('');
  const [invStatus, setInvStatus] = useState('BERJALAN');

  const [caPlan, setCaPlan] = useState('');
  const [caPic, setCaPic] = useState('');
  const [caDate, setCaDate] = useState('');

  // Rating / Reopen
  const [ratingChoice, setRatingChoice] = useState<'PUAS' | 'NETRAL' | 'TIDAK_PUAS'>('PUAS');
  const [ratingFeedback, setRatingFeedback] = useState('');
  const [reopenRequested, setReopenRequested] = useState(false);
  const [reopenReason, setReopenReason] = useState('');

  const [activeInspectorTab, setActiveInspectorTab] = useState<'CHAT' | 'INVESTIGATION' | 'HISTORY' | 'AI'>(
    defaultTab === 'INVESTIGATION' ? 'INVESTIGATION' : 'CHAT'
  );
  const [aiProviders, setAiProviders] = useState<
    Array<{ provider_code: string; display_name: string; is_enabled: number; is_primary: number }>
  >([]);
  const [preferredAiProvider, setPreferredAiProvider] = useState('');
  const [aiQuota, setAiQuota] = useState<{
    masterAiEnabled: boolean;
    dailyTokenLimit: number;
    dailyTokensUsed: number;
    perUserDailyTokenLimit: number;
    userTodayTokens: number;
    maxTotalTokensPerProcess: number;
    todayCostIdr?: number;
    userTodayCostIdr?: number;
    features?: { ai1Intake: boolean };
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    try {
      const q = new URLSearchParams();
      if (filterCompanyId) q.set('companyIds', filterCompanyId);
      if (filterStatus) q.set('status', filterStatus);
      if (search) q.set('search', search);

      const res = await apiRequest<{ reports: ReportSummary[] }>(`/api/reports?${q.toString()}`);
      setReports(res.reports);
      if (!selectedId && res.reports.length > 0) {
        setSelectedId(res.reports[0].id);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar laporan.');
    }
  }, [filterCompanyId, filterStatus, search, selectedId]);

  const loadDetail = useCallback(async () => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    try {
      const res = await apiRequest<ReportDetailPayload>(`/api/reports/${selectedId}`);
      setDetail(res);
      setNextStatus(res.report.status);
      setTriageCategory(res.report.category);
      setTriageManagerId(res.report.assignedManagerId ? String(res.report.assignedManagerId) : '');
      setInvSummary(res.investigation?.summary || '');
      setInvFindings(res.investigation?.findings || '');
      setInvEvidenceReq(res.investigation?.evidence_request_note || '');
      setInvStatus(res.investigation?.status || 'BERJALAN');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat detail laporan.');
    }
  }, [selectedId]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (!isStaff) return;
    void (async () => {
      try {
        const res = await apiRequest<{
          users: Array<{ id: number; name: string; role_code: string; company_name: string | null }>;
        }>('/api/org/users');
        setManagers(res.users.filter((u) => u.role_code === 'MANAGER' || u.role_code === 'OWNER'));
      } catch {
        // Manager list optional for restricted roles
      }
      if (currentUser.permissions.includes('ai.view')) {
        try {
          const [provRes, quotaRes] = await Promise.all([
            apiRequest<{
              providers: Array<{ provider_code: string; display_name: string; is_enabled: number; is_primary: number }>;
            }>('/api/ai/analysis/providers'),
            apiRequest<{
              masterAiEnabled: boolean;
              dailyTokenLimit: number;
              dailyTokensUsed: number;
              perUserDailyTokenLimit: number;
              userTodayTokens: number;
              maxTotalTokensPerProcess: number;
              todayCostIdr?: number;
              userTodayCostIdr?: number;
              features?: { ai1Intake: boolean };
            }>('/api/ai/analysis/quota'),
          ]);
          setAiProviders(provRes.providers.filter((p) => p.is_enabled === 1));
          setAiQuota(quotaRes);
        } catch {
          // ignore if AI permission restricted
        }
      }
    })();
  }, [isStaff, currentUser.permissions]);

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !messageText.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/reports/${detail.report.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ message: messageText.trim(), isInternalNote }),
      });
      setMessageText('');
      await loadDetail();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengirim pesan.');
    } finally {
      setBusy(false);
    }
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!detail || !e.target.files?.length) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      const formData = new FormData();
      for (const f of Array.from(e.target.files)) {
        formData.append('attachments', f);
      }
      formData.append('scope', isStaff && activeInspectorTab === 'INVESTIGATION' ? 'INVESTIGATION' : 'EVIDENCE');
      await apiRequest(`/api/reports/${detail.report.id}/attachments`, {
        method: 'POST',
        body: formData,
      });
      await loadDetail();
      setFeedbackMsg('Lampiran berhasil diunggah.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunggah file.');
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleUpdateStatusAndTriage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      await apiRequest(`/api/reports/${detail.report.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          reason: statusReason,
          category: triageCategory,
          assignedManagerId: triageManagerId ? Number(triageManagerId) : null,
        }),
      });
      setStatusReason('');
      setFeedbackMsg('Status dan penugasan laporan diperbarui.');
      await Promise.all([loadDetail(), loadReports()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memperbarui status.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveInvestigation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/reports/${detail.report.id}/investigation`, {
        method: 'POST',
        body: JSON.stringify({
          summary: invSummary,
          findings: invFindings,
          evidenceRequestNote: invEvidenceReq,
          status: invStatus,
        }),
      });
      setFeedbackMsg('Catatan investigasi tersimpan.');
      await loadDetail();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan investigasi.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddCorrectiveAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/reports/${detail.report.id}/corrective-actions`, {
        method: 'POST',
        body: JSON.stringify({ actionPlan: caPlan, picName: caPic, targetDate: caDate }),
      });
      setCaPlan('');
      setCaPic('');
      setCaDate('');
      await loadDetail();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menambah tindakan korektif.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteCorrectiveAction = async (caId: number) => {
    if (!detail) return;
    setBusy(true);
    try {
      await apiRequest(`/api/reports/${detail.report.id}/corrective-actions/${caId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'SELESAI', completionEvidence: 'Diverifikasi selesai oleh penanggung jawab' }),
      });
      await loadDetail();
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitRating = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiRequest(`/api/reports/${detail.report.id}/rating`, {
        method: 'POST',
        body: JSON.stringify({
          rating: ratingChoice,
          feedback: ratingFeedback,
          reopenRequested,
          reopenReason,
        }),
      });
      setFeedbackMsg(reopenRequested ? 'Permintaan buka kembali dikirim.' : 'Penilaian kepuasan tersimpan.');
      setRatingFeedback('');
      setReopenRequested(false);
      setReopenReason('');
      await loadDetail();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan penilaian.');
    } finally {
      setBusy(false);
    }
  };

  const handleRunAi1 = async () => {
    if (!detail) return;
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const res = await apiRequest<{ tokenUsage?: { totalTokens: number; costIdr?: number } }>(
        `/api/ai/analysis/intake/${detail.report.id}`,
        {
          method: 'POST',
          body: JSON.stringify({
            preferredProvider: preferredAiProvider || undefined,
          }),
        }
      );
      await loadDetail();
      if (currentUser.permissions.includes('ai.view')) {
        apiRequest<typeof aiQuota>('/api/ai/analysis/quota')
          .then((q) => setAiQuota(q))
          .catch(() => undefined);
      }
      setFeedbackMsg(
        res.tokenUsage
          ? `Analisis AI 1 selesai dijalankan (${res.tokenUsage.totalTokens.toLocaleString('id-ID')} token · ${formatRupiah(
              res.tokenUsage.costIdr ?? 0
            )}).`
          : 'Analisis AI 1 selesai dijalankan.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menjalankan AI 1.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget || !isSuperadmin) return;
    setBusy(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const deleted = deleteTarget;
      await apiRequest(`/api/reports/${deleted.id}`, {
        method: 'DELETE',
        body: JSON.stringify({ reason: deleteReason.trim() || undefined }),
      });
      setDeleteTarget(null);
      setDeleteReason('');
      setDetail(null);
      setSelectedId(null);
      setFeedbackMsg(`Laporan ${deleted.ticketNumber} telah dihapus permanen dari sistem.`);
      await loadReports();
      onReportsChanged?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus laporan.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">
            {defaultTab === 'INVESTIGATION'
              ? 'Investigasi & Tindak Lanjut'
              : defaultTab === 'TRIAGE'
              ? 'Verifikasi & Distribusi Laporan'
              : 'Manajemen & Percakapan Laporan'}
          </h1>
          <p className="text-xs text-slate-500">
            Alur penanganan terstruktur, SLA, investigasi internal, dan komunikasi tiket
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canExport && (
            <button
              type="button"
              onClick={() => setShowExportModal(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Ekspor Laporan & AI
            </button>
          )}
          {onCreateReport && (
            <button
              type="button"
              onClick={onCreateReport}
              className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Buat Laporan Baru
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {errorMsg}
        </div>
      )}
      {feedbackMsg && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {feedbackMsg}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="flex flex-col rounded-lg border border-slate-200 bg-white lg:col-span-4">
            <div className="space-y-2 border-b border-slate-200 p-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nomor tiket atau judul..."
                  className="w-full rounded-md border border-slate-200 py-1.5 pl-8 pr-3 text-xs focus:border-blue-700 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={filterCompanyId}
                  onChange={(e) => setFilterCompanyId(e.target.value)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700"
                >
                  <option value="">Semua Unit</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-xs text-slate-700"
                >
                  <option value="">Semua Status</option>
                  {REPORT_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto">
              {reports.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  Belum ada laporan yang sesuai dengan filter saat ini.
                </div>
              ) : (
                reports.map((rep) => {
                  const active = rep.id === selectedId;
                  const borderAccent = rep.isOverdue
                    ? 'border-l-4 border-l-red-500'
                    : rep.status === 'SELESAI'
                    ? 'border-l-4 border-l-emerald-500'
                    : rep.urgency === 'KRITIS'
                    ? 'border-l-4 border-l-rose-500'
                    : 'border-l-4 border-l-blue-500';
                  return (
                    <button
                      key={rep.id}
                      type="button"
                      onClick={() => setSelectedId(rep.id)}
                      className={`w-full px-4 py-3 text-left transition-colors ${borderAccent} ${
                        active ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {rep.ticketNumber}
                        </span>
                        <span
                          className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                            rep.isOverdue
                              ? 'border-red-200 bg-red-100 text-red-800'
                              : STATUS_PILL_STYLE[rep.status] || 'border-slate-200 bg-slate-100 text-slate-700'
                          }`}
                        >
                          {rep.isOverdue ? 'Terlambat SLA' : STATUS_LABEL[rep.status]}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-1 text-xs font-semibold text-slate-900">{rep.title}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px]">
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                          {rep.targetCompanyName}
                        </span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600">{rep.category}</span>
                        <span
                          className={`ml-auto rounded border px-1.5 py-0.5 font-semibold ${
                            URGENCY_PILL_STYLE[rep.urgency] || 'border-slate-200 bg-slate-100 text-slate-700'
                          }`}
                        >
                          {rep.urgency}
                        </span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

        {/* Right Detail Inspector */}
        <div className="lg:col-span-8">
          {!detail ? (
            <div className="flex h-72 items-center justify-center rounded-lg border border-slate-200 bg-white text-sm text-slate-500">
              Pilih salah satu tiket laporan untuk melihat rincian dan tindak lanjut.
            </div>
          ) : (
            <div className="space-y-4 rounded-lg border border-slate-200 border-t-4 border-t-blue-700 bg-white p-5">
              {/* Ticket Header */}
              <div className="border-b border-slate-200 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                      {detail.report.ticketNumber}
                    </span>
                    <span className="font-medium text-slate-700">{detail.report.targetCompanyName}</span>
                    <span>·</span>
                    <span>{detail.report.departmentName}</span>
                    <span>·</span>
                    <span className="rounded bg-blue-50 px-2 py-0.5 font-medium text-blue-800">
                      {detail.report.category}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                    <span
                      className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                        URGENCY_PILL_STYLE[detail.report.urgency] || 'border-slate-200 bg-slate-100 text-slate-700'
                      }`}
                    >
                      Urgensi {detail.report.urgency}
                    </span>
                    <span
                      className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                        STATUS_PILL_STYLE[detail.report.status] || 'border-slate-200 bg-slate-100 text-slate-700'
                      }`}
                    >
                      {STATUS_LABEL[detail.report.status]}
                    </span>
                    {isSuperadmin && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteTarget({
                            id: detail.report.id,
                            ticketNumber: detail.report.ticketNumber,
                            title: detail.report.title,
                          });
                          setDeleteReason('');
                        }}
                        className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Hapus Laporan
                      </button>
                    )}
                  </div>
                </div>

                <h2 className="mt-2 font-display text-lg font-bold text-slate-900">{detail.report.title}</h2>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-700">
                  {detail.report.description}
                </p>

                <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
                  <span>
                    Pelapor: <strong className="font-medium text-slate-800">{detail.report.reporterName}</strong>
                  </span>
                  <span>
                    Unit Dilaporkan: <strong className="font-medium text-slate-800">{detail.report.targetCompanyName}</strong>
                  </span>
                  <span>
                    Penerima: {detail.recipients.map((r) => r.recipient_label).join(', ')}
                  </span>
                  {detail.involvedCompanies.length > 1 && (
                    <span>
                      Unit Terlibat: {detail.involvedCompanies.map((c) => c.name).join(', ')}
                    </span>
                  )}
                </div>

                {detail.report.slaResolutionDue && (
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] font-mono text-slate-500 tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      Target Tanggapan: {new Date(detail.report.slaFirstResponseDue!).toLocaleString('id-ID')}
                    </span>
                    <span>·</span>
                    <span>
                      Target Selesai: {new Date(detail.report.slaResolutionDue).toLocaleString('id-ID')}
                    </span>
                    {detail.report.isOverdue && <span className="font-semibold text-red-700">· SLA TERLAMBAT</span>}
                  </div>
                )}
              </div>

              {/* Attachments */}
              <div className="space-y-2 border-b border-slate-200 pb-4">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Lampiran & Dokumen ({detail.attachments.length})
                  </h3>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
                    <Paperclip className="h-3.5 w-3.5" />
                    Unggah Dokumen
                    <input
                      type="file"
                      multiple
                      accept=".png,.jpg,.jpeg,.webp,.pdf,.docx,.xlsx,.txt"
                      onChange={handleUploadAttachment}
                      className="hidden"
                    />
                  </label>
                </div>
                {detail.attachments.length > 0 && (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {detail.attachments.map((att) => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() =>
                          void downloadProtectedFile(
                            `/api/reports/${detail.report.id}/attachments/${att.id}/download`,
                            att.original_filename
                          )
                        }
                        className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-left text-xs hover:bg-slate-100"
                      >
                        <span className="truncate font-medium text-slate-800">
                          {att.original_filename} ({att.attachment_scope})
                        </span>
                        <Download className="ml-2 h-3.5 w-3.5 shrink-0 text-slate-500" />
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Staff Triage & Status Control */}
              {isStaff && (
                <form
                  onSubmit={handleUpdateStatusAndTriage}
                  className="grid grid-cols-1 gap-3 rounded-md border border-slate-200 bg-slate-50 p-4 sm:grid-cols-4"
                >
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Status Laporan</label>
                    <select
                      value={nextStatus}
                      onChange={(e) => setNextStatus(e.target.value as ReportStatus)}
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {REPORT_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Kategori</label>
                    <select
                      value={triageCategory}
                      onChange={(e) => setTriageCategory(e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      {REPORT_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Tugaskan Manager / PIC
                    </label>
                    <select
                      value={triageManagerId}
                      onChange={(e) => setTriageManagerId(e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="">Belum Ditugaskan</option>
                      {managers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} ({m.company_name || 'Grup'})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col justify-end">
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      Simpan Status & Rute
                    </button>
                  </div>
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      value={statusReason}
                      onChange={(e) => setStatusReason(e.target.value)}
                      placeholder="Catatan perubahan status / alasan penutupan atau penolakan..."
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
                    />
                  </div>
                </form>
              )}

              {/* Sub-Navigation Tabs inside Inspector */}
              <div className="flex flex-wrap gap-1 rounded-md border border-slate-200 bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => setActiveInspectorTab('CHAT')}
                  className={`rounded px-3 py-1.5 text-xs font-medium ${
                    activeInspectorTab === 'CHAT' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Percakapan Tiket ({detail.messages.length})
                </button>
                {isStaff && (
                  <button
                    type="button"
                    onClick={() => setActiveInspectorTab('INVESTIGATION')}
                    className={`rounded px-3 py-1.5 text-xs font-medium ${
                      activeInspectorTab === 'INVESTIGATION'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600'
                    }`}
                  >
                    Investigasi & Korektif
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveInspectorTab('HISTORY')}
                  className={`rounded px-3 py-1.5 text-xs font-medium ${
                    activeInspectorTab === 'HISTORY' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  Riwayat Status ({detail.histories.length})
                </button>
                {isStaff && (
                  <button
                    type="button"
                    onClick={() => setActiveInspectorTab('AI')}
                    className={`rounded px-3 py-1.5 text-xs font-medium ${
                      activeInspectorTab === 'AI' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                    }`}
                  >
                    Analisis AI 1
                  </button>
                )}
              </div>

              {/* CHAT TAB */}
              {activeInspectorTab === 'CHAT' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                    <span className="font-medium text-slate-700">Keterangan Warna:</span>
                    <span className="inline-flex items-center gap-1 rounded border border-sky-200 bg-sky-50 px-2 py-0.5 text-sky-900">
                      Pelapor / Anonim
                    </span>
                    <span className="inline-flex items-center gap-1 rounded border border-teal-200 bg-teal-50 px-2 py-0.5 text-teal-900">
                      Admin
                    </span>
                    <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-900">
                      Manager
                    </span>
                    <span className="inline-flex items-center gap-1 rounded border border-violet-200 bg-violet-50 px-2 py-0.5 text-violet-900">
                      Owner
                    </span>
                    <span className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 text-indigo-900">
                      Superadmin
                    </span>
                    {isStaff && (
                      <span className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-900">
                        Catatan Internal
                      </span>
                    )}
                  </div>

                  <div className="max-h-72 space-y-2.5 overflow-y-auto rounded-md border border-slate-200 bg-slate-50 p-3">
                    {detail.messages.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-500">
                        Belum ada pesan percakapan pada tiket ini.
                      </p>
                    ) : (
                      detail.messages.map((m) => {
                        const roleUpper = (m.sender_role || '').toUpperCase();
                        const isReporterMsg =
                          !m.is_internal_note &&
                          (roleUpper === 'EMPLOYEE' ||
                            roleUpper === 'PELAPOR' ||
                            roleUpper === 'ANONIM' ||
                            roleUpper.includes('ANON'));
                        const style = m.is_internal_note
                          ? {
                              box: 'border-amber-300 border-l-4 border-l-amber-500 bg-amber-50/90',
                              badge: 'bg-amber-200/80 text-amber-950',
                              name: 'text-amber-950',
                              label: 'Catatan Internal Staf',
                            }
                          : isReporterMsg
                          ? {
                              box: 'border-sky-200 border-l-4 border-l-sky-500 bg-sky-50/80',
                              badge: 'bg-sky-200/70 text-sky-950',
                              name: 'text-sky-950',
                              label: m.sender_role,
                            }
                          : roleUpper === 'OWNER'
                          ? {
                              box: 'border-violet-200 border-l-4 border-l-violet-600 bg-violet-50/80',
                              badge: 'bg-violet-200/70 text-violet-950',
                              name: 'text-violet-950',
                              label: 'OWNER',
                            }
                          : roleUpper === 'MANAGER'
                          ? {
                              box: 'border-emerald-200 border-l-4 border-l-emerald-600 bg-emerald-50/80',
                              badge: 'bg-emerald-200/70 text-emerald-950',
                              name: 'text-emerald-950',
                              label: 'MANAGER',
                            }
                          : roleUpper === 'SUPERADMIN'
                          ? {
                              box: 'border-indigo-200 border-l-4 border-l-indigo-600 bg-indigo-50/80',
                              badge: 'bg-indigo-200/70 text-indigo-950',
                              name: 'text-indigo-950',
                              label: 'SUPERADMIN',
                            }
                          : {
                              box: 'border-teal-200 border-l-4 border-l-teal-600 bg-teal-50/80',
                              badge: 'bg-teal-200/70 text-teal-950',
                              name: 'text-teal-950',
                              label: m.sender_role || 'ADMIN',
                            };

                        return (
                          <div
                            key={m.id}
                            className={`rounded-md border p-3 text-xs ${style.box}`}
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className={`font-semibold ${style.name}`}>
                                  {m.sender_display_name}
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${style.badge}`}
                                >
                                  {style.label}
                                </span>
                              </div>
                              <span className="font-mono tabular-nums">
                                {new Date(m.created_at).toLocaleString('id-ID')}
                              </span>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap text-slate-800">{m.message}</p>
                          </div>
                        );
                      })
                    )}
                  </div>

                  <form onSubmit={handleSendMessage} className="space-y-2">
                    <textarea
                      rows={3}
                      value={messageText}
                      onChange={(e) => setMessageText(e.target.value)}
                      placeholder="Tulis balasan atau permintaan klarifikasi..."
                      className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs focus:border-blue-700 focus:outline-none"
                    />
                    <div className="flex items-center justify-between gap-3">
                      {isStaff ? (
                        <label className="flex items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={isInternalNote}
                            onChange={(e) => setIsInternalNote(e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300"
                          />
                          <span>Catat sebagai catatan internal (tidak terlihat oleh pelapor)</span>
                        </label>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          Pesan Anda aman dan hanya dapat dibaca oleh penerima laporan berwenang.
                        </span>
                      )}
                      <button
                        type="submit"
                        disabled={busy || !messageText.trim()}
                        className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" />
                        Kirim Pesan
                      </button>
                    </div>
                  </form>

                  {/* Employee / Anonymous Satisfaction Rating & Reopen Request */}
                  {!isStaff && ['SELESAI', 'DITOLAK'].includes(detail.report.status) && (
                    <form
                      onSubmit={handleSubmitRating}
                      className="space-y-3 rounded-md border border-slate-200 bg-slate-50 p-4"
                    >
                      <h4 className="text-xs font-semibold text-slate-900">
                        Penilaian Penyelesaian Laporan
                      </h4>
                      <div className="flex flex-wrap gap-2">
                        {(['PUAS', 'NETRAL', 'TIDAK_PUAS'] as const).map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => setRatingChoice(r)}
                            className={`rounded-md border px-3 py-1.5 text-xs font-medium ${
                              ratingChoice === r
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-200 bg-white text-slate-700'
                            }`}
                          >
                            {r === 'PUAS' ? 'Puas' : r === 'NETRAL' ? 'Netral' : 'Tidak Puas'}
                          </button>
                        ))}
                      </div>
                      <textarea
                        rows={2}
                        value={ratingFeedback}
                        onChange={(e) => setRatingFeedback(e.target.value)}
                        placeholder="Masukan terhadap tindak lanjut penyelesaian..."
                        className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
                      />
                      {ratingChoice === 'TIDAK_PUAS' && (
                        <div className="space-y-2">
                          <label className="flex items-center gap-2 text-xs text-slate-800">
                            <input
                              type="checkbox"
                              checked={reopenRequested}
                              onChange={(e) => setReopenRequested(e.target.checked)}
                            />
                            <span>Ajukan pembukaan kembali laporan ini</span>
                          </label>
                          {reopenRequested && (
                            <input
                              type="text"
                              required
                              value={reopenReason}
                              onChange={(e) => setReopenReason(e.target.value)}
                              placeholder="Alasan pembukaan kembali laporan..."
                              className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
                            />
                          )}
                        </div>
                      )}
                      <button
                        type="submit"
                        disabled={busy}
                        className="rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
                      >
                        Kirim Penilaian
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* INVESTIGATION TAB */}
              {activeInspectorTab === 'INVESTIGATION' && isStaff && (
                <div className="space-y-5">
                  <form onSubmit={handleSaveInvestigation} className="space-y-3">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700">Status Investigasi</label>
                        <select
                          value={invStatus}
                          onChange={(e) => setInvStatus(e.target.value)}
                          className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs"
                        >
                          <option value="BELUM_DIMULAI">Belum Dimulai</option>
                          <option value="BERJALAN">Sedang Berjalan</option>
                          <option value="MENUNGGU_BUKTI">Menunggu Bukti Tambahan</option>
                          <option value="SELESAI">Investigasi Selesai</option>
                        </select>
                      </div>
                      <div className="flex items-end text-xs text-slate-500">
                        Investigator: {detail.investigation?.investigator_name || currentUser?.name}
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Ringkasan & Rencana Pemeriksaan Internal
                      </label>
                      <textarea
                        rows={2}
                        value={invSummary}
                        onChange={(e) => setInvSummary(e.target.value)}
                        className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">Temuan Investigasi</label>
                      <textarea
                        rows={3}
                        value={invFindings}
                        onChange={(e) => setInvFindings(e.target.value)}
                        className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-700">
                        Catatan Permintaan Bukti Tambahan
                      </label>
                      <input
                        type="text"
                        value={invEvidenceReq}
                        onChange={(e) => setInvEvidenceReq(e.target.value)}
                        className="w-full rounded-md border border-slate-300 px-3 py-1.5 text-xs"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      Simpan Data Investigasi
                    </button>
                  </form>

                  {/* Corrective Actions */}
                  <div className="border-t border-slate-200 pt-4">
                    <h4 className="mb-3 text-xs font-semibold text-slate-900">Rencana Tindakan Korektif</h4>
                    {detail.correctiveActions.length > 0 && (
                      <div className="mb-3 space-y-2">
                        {detail.correctiveActions.map((ca) => (
                          <div
                            key={ca.id}
                            className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                          >
                            <div>
                              <p className="font-medium text-slate-900">{ca.action_plan}</p>
                              <p className="text-[11px] text-slate-500">
                                PIC: {ca.pic_name} · Target: {ca.target_date} · Status: {ca.status}
                              </p>
                            </div>
                            {ca.status !== 'SELESAI' && (
                              <button
                                type="button"
                                onClick={() => void handleCompleteCorrectiveAction(ca.id)}
                                className="inline-flex items-center gap-1 rounded border border-emerald-700 px-2.5 py-1 text-[11px] font-medium text-emerald-700 hover:bg-emerald-50"
                              >
                                <CheckCircle2 className="h-3 w-3" />
                                Tandai Selesai
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                    <form onSubmit={handleAddCorrectiveAction} className="grid grid-cols-1 gap-2 sm:grid-cols-4">
                      <input
                        type="text"
                        required
                        value={caPlan}
                        onChange={(e) => setCaPlan(e.target.value)}
                        placeholder="Rencana perbaikan..."
                        className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs sm:col-span-2"
                      />
                      <input
                        type="text"
                        required
                        value={caPic}
                        onChange={(e) => setCaPic(e.target.value)}
                        placeholder="Penanggung jawab"
                        className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
                      />
                      <div className="flex gap-2">
                        <input
                          type="date"
                          required
                          value={caDate}
                          onChange={(e) => setCaDate(e.target.value)}
                          className="w-full rounded-md border border-slate-300 px-2 py-1.5 text-xs"
                        />
                        <button
                          type="submit"
                          disabled={busy}
                          className="rounded-md bg-blue-900 px-3 py-1.5 text-xs font-medium text-white whitespace-nowrap"
                        >
                          Tambah
                        </button>
                      </div>
                    </form>
                  </div>

                </div>
              )}

              {/* HISTORY TAB */}
              {activeInspectorTab === 'HISTORY' && (
                <div className="space-y-3">
                  {detail.histories.map((h) => (
                    <div
                      key={h.id}
                      className="flex items-center justify-between border-b border-slate-100 pb-2 text-xs"
                    >
                      <div>
                        <p className="font-medium text-slate-900">
                          {h.from_status ? `${STATUS_LABEL[h.from_status]} → ` : ''}
                          {STATUS_LABEL[h.to_status]}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Oleh {h.changed_by_name} {h.reason ? `· ${h.reason}` : ''}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {new Date(h.created_at).toLocaleString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {/* AI 1 TAB (STRICTLY MANUAL CLICK ONLY) */}
              {activeInspectorTab === 'AI' && isStaff && (
                <div className="space-y-4">
                  <div className="flex flex-col gap-3 rounded-md border border-slate-200 bg-slate-50 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-0.5 text-xs">
                      <p className="font-semibold text-slate-900">
                        Analisis AI 1 (Mode Manual — Tidak Berjalan Otomatis)
                      </p>
                      <p className="text-[11px] text-slate-600">
                        AI hanya memproses tiket ini saat Anda menekan tombol manual di samping.
                      </p>
                      {aiQuota && (
                        <p className="font-mono text-[11px] text-slate-700 tabular-nums">
                          Kuota Anda: {aiQuota.userTodayTokens.toLocaleString('id-ID')} /{' '}
                          {aiQuota.perUserDailyTokenLimit > 0
                            ? aiQuota.perUserDailyTokenLimit.toLocaleString('id-ID')
                            : '∞'}{' '}
                          token ({formatRupiah(aiQuota.userTodayCostIdr ?? 0)}) · Global:{' '}
                          {aiQuota.dailyTokensUsed.toLocaleString('id-ID')} /{' '}
                          {aiQuota.dailyTokenLimit.toLocaleString('id-ID')} (
                          {formatRupiah(aiQuota.todayCostIdr ?? 0)})
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <select
                        value={preferredAiProvider}
                        onChange={(e) => setPreferredAiProvider(e.target.value)}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                      >
                        <option value="">Engine: Utama</option>
                        {aiProviders.map((p) => (
                          <option key={p.provider_code} value={p.provider_code}>
                            {p.display_name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={handleRunAi1}
                        disabled={
                          busy ||
                          (aiQuota !== null && (!aiQuota.masterAiEnabled || aiQuota.features?.ai1Intake === false))
                        }
                        className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {busy
                          ? 'Menganalisis...'
                          : detail.aiIntake
                          ? 'Analisis Ulang AI 1 (Manual)'
                          : 'Jalankan AI 1 (Manual)'}
                      </button>
                    </div>
                  </div>

                  {!detail.aiIntake ? (
                    <div className="rounded-md border border-dashed border-slate-300 bg-white p-5 text-center text-xs text-slate-500">
                      Belum ada hasil analisis AI 1 pada tiket ini. Klik tombol di atas jika ingin menganalisis tiket ini secara manual.
                    </div>
                  ) : (
                    <div className="space-y-3 text-xs">
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          Provider: {detail.aiIntake.provider_code} · Model: {detail.aiIntake.model_id}
                        </span>
                        <span>Rekomendasi Kategori: {detail.aiIntake.suggested_category || '-'}</span>
                      </div>
                      <div className="rounded-md border border-slate-200 border-l-4 border-l-slate-700 bg-slate-50 p-3">
                        <p className="font-semibold text-slate-900">Ringkasan AI</p>
                        <p className="mt-1 text-slate-700">{detail.aiIntake.summary}</p>
                      </div>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div className="rounded-md border border-blue-200 border-l-4 border-l-blue-600 bg-blue-50/70 p-3">
                          <p className="flex items-center gap-2 font-semibold text-blue-950">
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-blue-600 text-[11px] font-bold text-white">
                              1
                            </span>
                            Fakta Laporan
                          </p>
                          <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-800 marker:text-blue-600">
                            {(JSON.parse(detail.aiIntake.facts_json) as string[]).map((x, idx) => (
                              <li key={idx}>{x}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded-md border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50/75 p-3">
                          <p className="flex items-center gap-2 font-semibold text-amber-950">
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-amber-600 text-[11px] font-bold text-white">
                              2
                            </span>
                            Dugaan / Klaim Pelapor
                          </p>
                          <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-800 marker:text-amber-600">
                            {(JSON.parse(detail.aiIntake.allegations_json) as string[]).map((x, idx) => (
                              <li key={idx}>{x}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded-md border border-rose-200 border-l-4 border-l-rose-600 bg-rose-50/75 p-3">
                          <p className="flex items-center gap-2 font-semibold text-rose-950">
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-rose-600 text-[11px] font-bold text-white">
                              3
                            </span>
                            Risiko Terindikasi
                          </p>
                          <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-800 marker:text-rose-600">
                            {(JSON.parse(detail.aiIntake.risks_json) as string[]).map((x, idx) => (
                              <li key={idx}>{x}</li>
                            ))}
                          </ul>
                        </div>
                        <div className="rounded-md border border-emerald-200 border-l-4 border-l-emerald-600 bg-emerald-50/75 p-3">
                          <p className="flex items-center gap-2 font-semibold text-emerald-950">
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded bg-emerald-600 text-[11px] font-bold text-white">
                              4
                            </span>
                            Rekomendasi Tindak Lanjut
                          </p>
                          <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-800 marker:text-emerald-600">
                            {(JSON.parse(detail.aiIntake.recommendations_json) as string[]).map((x, idx) => (
                              <li key={idx}>{x}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {canExport && (
        <ExportReportsModal
          isOpen={showExportModal}
          onClose={() => setShowExportModal(false)}
          currentUser={currentUser}
          companies={companies}
          departments={departments}
          initialFilters={{
            companyIds: filterCompanyId ? [Number(filterCompanyId)] : [],
            status: filterStatus,
            search,
          }}
        />
      )}

      {deleteTarget && isSuperadmin && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form
            onSubmit={handleConfirmDeleteReport}
            className="w-full max-w-md space-y-4 rounded-lg border border-red-200 bg-white p-5 shadow-xl"
          >
            <div className="flex items-start gap-3">
              <span className="rounded-md bg-red-100 p-2 text-red-700">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-slate-900">Hapus Laporan Masuk Permanen?</h3>
                <p className="mt-1 text-xs text-slate-600">
                  Tiket <strong className="font-mono">{deleteTarget.ticketNumber}</strong> (
                  {deleteTarget.title}) beserta seluruh percakapan, lampiran, dan catatan investigasinya akan dihapus permanen.
                </p>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Alasan Penghapusan (Opsional, dicatat ke Audit Log)
              </label>
              <input
                type="text"
                value={deleteReason}
                onChange={(e) => setDeleteReason(e.target.value)}
                placeholder="Misalnya: laporan duplikat atau uji coba sistem..."
                className="w-full rounded-md border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-red-600 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                disabled={busy}
                onClick={() => setDeleteTarget(null)}
                className="rounded-md border border-slate-300 bg-white px-4 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-md bg-red-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-50"
              >
                {busy ? 'Menghapus...' : 'Ya, Hapus Permanen'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
