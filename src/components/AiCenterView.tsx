import React, { useCallback, useEffect, useState } from 'react';
import {
  Power,
  RefreshCw,
  PlugZap,
  Sparkles,
  Send,
  AlertCircle,
  CheckCircle2,
  Coins,
  Calculator,
  Activity,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { calculateTokenCost, formatRupiah } from '../lib/formatters.ts';
import type { AuthUser, Company } from '../types.ts';

interface AiCenterViewProps {
  currentUser: AuthUser;
  companies: Company[];
  mode: 'INTEGRATION' | 'TOKENS' | 'ANALYSIS';
}

interface ProviderConfig {
  id: number;
  provider_code: 'GEMINI' | 'OPENAI' | 'CLAUDE';
  display_name: string;
  is_enabled: boolean;
  is_primary: boolean;
  hasApiKey: boolean;
  api_key_mask: string | null;
  default_model_economy: string;
  default_model_standard: string;
  default_model_deep: string;
  last_test_status: string;
  last_test_message: string | null;
  last_latency_ms: number | null;
  last_tested_at: string | null;
}

interface AiModelRow {
  provider_code: string;
  model_id: string;
  tier: string;
  display_name: string;
  input_price_per_1m_usd: number;
  output_price_per_1m_usd: number;
}

interface BudgetConfig {
  master_ai_enabled: number;
  primary_provider: 'GEMINI' | 'OPENAI' | 'CLAUDE';
  fallback_enabled: number;
  daily_token_limit: number;
  monthly_token_limit: number;
  monthly_budget_idr: number;
  max_cost_per_process_idr: number;
  max_input_chars: number;
  max_input_tokens: number;
  max_output_tokens: number;
  max_total_tokens_per_process: number;
  per_user_daily_token_limit: number;
  rate_limit_per_minute: number;
  usd_to_idr_rate: number;
  alert_threshold_pct: number;
  stop_on_budget_exceeded: number;
  enforce_token_limits: number;
  allow_ai1_intake: number;
  allow_ai2_recurring: number;
  allow_ai3_strategic: number;
  allow_export_ai: number;
}

interface UsageSummary {
  budget: BudgetConfig;
  today: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costIdr: number;
    costUsd?: number;
    calls: number;
  };
  month: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costIdr: number;
    costUsd: number;
    calls: number;
  };
  userToday?: { totalTokens: number; costIdr?: number; calls: number };
  remainingDailyTokens?: number;
  remainingMonthlyTokens?: number;
  remainingUserDailyTokens?: number;
  remainingBudgetIdr: number;
  byProvider: Array<{ providerCode: string; totalTokens: number; costIdr: number; calls: number }>;
  byModel: Array<{
    providerCode: string;
    modelId: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costIdr: number;
    calls: number;
  }>;
  byUser?: Array<{
    userId: number | null;
    userName: string;
    roleCode: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costIdr?: number;
    calls: number;
  }>;
  byFeature?: Array<{
    analysisType: string;
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costIdr?: number;
    calls: number;
  }>;
}

interface AnalysisHistoryRow {
  id: number;
  report_id: number | null;
  ticket_number: string | null;
  analysis_type: string;
  provider_code: string;
  model_id: string;
  summary: string;
  facts_json: string;
  allegations_json: string;
  patterns_json: string;
  risks_json: string;
  recommendations_json: string;
  referenced_tickets_json: string;
  raw_question: string | null;
  created_by_name: string | null;
  created_at: string;
}

const STRATEGIC_PRESETS = [
  'Apa lima masalah terbesar Altratex Group?',
  'Perusahaan mana yang memiliki laporan terbanyak?',
  'Masalah apa yang paling sering berulang?',
  'Departemen mana yang lambat menyelesaikan laporan?',
  'Apa masalah lintas perusahaan yang membutuhkan perhatian Owner?',
  'Apakah masalah yang telah dinyatakan selesai muncul kembali?',
  'Apa rekomendasi perbaikan manajemen berdasarkan data laporan?',
];

export const AiCenterView: React.FC<AiCenterViewProps> = ({ currentUser, companies, mode }) => {
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [models, setModels] = useState<AiModelRow[]>([]);
  const [usageSummary, setUsageSummary] = useState<UsageSummary | null>(null);
  const [usageLogs, setUsageLogs] = useState<
    Array<{
      id: number;
      provider_code: string;
      model_id: string;
      analysis_type: string;
      total_tokens: number;
      estimated_cost_idr: number;
      latency_ms: number;
      status: string;
      error_message: string | null;
      fallback_used: number;
      created_at: string;
    }>
  >([]);

  // Editable provider drafts
  const [keyDrafts, setKeyDrafts] = useState<{ GEMINI: string; OPENAI: string; CLAUDE: string }>({
    GEMINI: '',
    OPENAI: '',
    CLAUDE: '',
  });
  const [providerDrafts, setProviderDrafts] = useState<Record<string, ProviderConfig>>({});
  const [budgetDraft, setBudgetDraft] = useState<BudgetConfig | null>(null);

  // Analysis console state
  const [history, setHistory] = useState<AnalysisHistoryRow[]>([]);
  const [analysisProviders, setAnalysisProviders] = useState<
    Array<{ provider_code: 'GEMINI' | 'OPENAI' | 'CLAUDE'; display_name: string; is_enabled: number; is_primary: number }>
  >([]);
  const [preferredProvider, setPreferredProvider] = useState<string>('');
  const [selectedCompanyIds, setSelectedCompanyIds] = useState<number[]>([]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [question, setQuestion] = useState('');
  const [activeResult, setActiveResult] = useState<AnalysisHistoryRow | null>(null);
  const [liveQuota, setLiveQuota] = useState<{
    masterAiEnabled: boolean;
    dailyTokenLimit: number;
    dailyTokensUsed: number;
    monthlyTokenLimit: number;
    monthlyTokensUsed: number;
    perUserDailyTokenLimit: number;
    userTodayTokens: number;
    maxInputTokens: number;
    maxOutputTokens: number;
    maxTotalTokensPerProcess: number;
    usdToIdrRate?: number;
    todayCostIdr?: number;
    monthCostIdr?: number;
    userTodayCostIdr?: number;
    monthlyBudgetIdr?: number;
    remainingBudgetIdr?: number;
    features: { ai1Intake: boolean; ai2Recurring: boolean; ai3Strategic: boolean; exportAi: boolean };
  } | null>(null);

  // Real-time Rupiah monitor & simulator state
  const [livePolling, setLivePolling] = useState(true);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [simModelId, setSimModelId] = useState<string>('');
  const [simInputTokens, setSimInputTokens] = useState<number>(1500);
  const [simOutputTokens, setSimOutputTokens] = useState<number>(500);
  const [simDailyCalls, setSimDailyCalls] = useState<number>(20);
  const [simRateIdr, setSimRateIdr] = useState<number>(16200);

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadCenter = useCallback(async () => {
    if (currentUser.roleCode !== 'SUPERADMIN') return;
    try {
      const res = await apiRequest<{
        providers: ProviderConfig[];
        models: AiModelRow[];
        usageSummary: UsageSummary;
        usageLogs: typeof usageLogs;
      }>('/api/ai/center');
      setProviders(res.providers);
      setModels(res.models);
      setUsageSummary(res.usageSummary);
      setUsageLogs(res.usageLogs);
      setBudgetDraft(res.usageSummary.budget);
      setLastSyncedAt(new Date().toLocaleTimeString('id-ID'));
      setSimRateIdr((prev) =>
        prev === 16200 && res.usageSummary.budget.usd_to_idr_rate
          ? res.usageSummary.budget.usd_to_idr_rate
          : prev
      );
      setSimModelId((prev) => prev || res.models[0]?.model_id || '');
      const map: Record<string, ProviderConfig> = {};
      for (const p of res.providers) map[p.provider_code] = p;
      setProviderDrafts(map);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat AI Integration Center.');
    }
  }, [currentUser.roleCode]);

  const loadAnalysisHistory = useCallback(async () => {
    try {
      const [res, provRes, quotaRes] = await Promise.all([
        apiRequest<{ results: AnalysisHistoryRow[] }>('/api/ai/analysis/history'),
        apiRequest<{
          providers: Array<{ provider_code: 'GEMINI' | 'OPENAI' | 'CLAUDE'; display_name: string; is_enabled: number; is_primary: number }>;
        }>('/api/ai/analysis/providers'),
        apiRequest<NonNullable<typeof liveQuota>>('/api/ai/analysis/quota'),
      ]);
      setHistory(res.results);
      setAnalysisProviders(provRes.providers);
      setLiveQuota(quotaRes);
      if (!activeResult && res.results.length > 0) {
        setActiveResult(res.results[0]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat analisis AI.');
    }
  }, [activeResult]);

  useEffect(() => {
    if (mode === 'INTEGRATION' || mode === 'TOKENS') {
      void loadCenter();
    } else {
      void loadAnalysisHistory();
    }
  }, [mode, loadCenter, loadAnalysisHistory]);

  useEffect(() => {
    if (mode !== 'TOKENS' || !livePolling || currentUser.roleCode !== 'SUPERADMIN') return;
    const timer = setInterval(() => {
      void loadCenter();
    }, 5000);
    return () => clearInterval(timer);
  }, [mode, livePolling, currentUser.roleCode, loadCenter]);

  const handleSaveMaster = async (overrideMaster?: boolean) => {
    if (!budgetDraft) return;
    setBusyKey('MASTER');
    setError(null);
    setNotice(null);
    try {
      const nextMaster =
        overrideMaster !== undefined ? overrideMaster : Boolean(budgetDraft.master_ai_enabled);
      await apiRequest('/api/ai/center/master', {
        method: 'PUT',
        body: JSON.stringify({
          ...budgetDraft,
          master_ai_enabled: nextMaster,
          fallback_enabled: Boolean(budgetDraft.fallback_enabled),
          stop_on_budget_exceeded: Boolean(budgetDraft.stop_on_budget_exceeded),
          enforce_token_limits: Boolean(budgetDraft.enforce_token_limits),
          allow_ai1_intake: Boolean(budgetDraft.allow_ai1_intake),
          allow_ai2_recurring: Boolean(budgetDraft.allow_ai2_recurring),
          allow_ai3_strategic: Boolean(budgetDraft.allow_ai3_strategic),
          allow_export_ai: Boolean(budgetDraft.allow_export_ai),
        }),
      });
      setNotice(
        overrideMaster !== undefined
          ? `Master AI Switch diubah menjadi ${nextMaster ? 'ON' : 'OFF'}.`
          : 'Pengaturan Master AI, kuota token, dan fitur manual tersimpan.'
      );
      await loadCenter();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan AI.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveProvider = async (code: 'GEMINI' | 'OPENAI' | 'CLAUDE', clearApiKey = false) => {
    const draft = providerDrafts[code];
    if (!draft) return;
    setBusyKey(`SAVE_${code}`);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/ai/center/providers/${code}`, {
        method: 'PUT',
        body: JSON.stringify({
          is_enabled: draft.is_enabled,
          apiKey: keyDrafts[code] || undefined,
          clearApiKey,
          default_model_economy: draft.default_model_economy,
          default_model_standard: draft.default_model_standard,
          default_model_deep: draft.default_model_deep,
        }),
      });
      setKeyDrafts((prev) => ({ ...prev, [code]: '' }));
      setNotice(`Konfigurasi ${draft.display_name} berhasil disimpan.`);
      await loadCenter();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan provider.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleTestConnection = async (code: 'GEMINI' | 'OPENAI' | 'CLAUDE') => {
    setBusyKey(`TEST_${code}`);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ ok: boolean; latencyMs: number; message: string }>(
        `/api/ai/center/providers/${code}/test`,
        { method: 'POST' }
      );
      if (res.ok) {
        setNotice(`${res.message} (${res.latencyMs} ms)`);
      } else {
        setError(`${res.message} (${res.latencyMs} ms)`);
      }
      await loadCenter();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Tes koneksi gagal.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDetectModels = async (code: 'GEMINI' | 'OPENAI' | 'CLAUDE') => {
    setBusyKey(`DETECT_${code}`);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ ok: boolean; message: string }>(
        `/api/ai/center/providers/${code}/detect-models`,
        { method: 'POST' }
      );
      if (res.ok) setNotice(res.message);
      else setError(res.message);
      await loadCenter();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mendeteksi model.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunRecurring = async () => {
    setBusyKey('AI2');
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        tokenUsage?: { totalTokens: number; costIdr?: number };
      }>('/api/ai/analysis/recurring', {
        method: 'POST',
        body: JSON.stringify({
          companyIds: selectedCompanyIds,
          preferredProvider: preferredProvider || undefined,
        }),
      });
      const tokenInfo = res.tokenUsage
        ? ` (${res.tokenUsage.totalTokens.toLocaleString('id-ID')} token · ${formatRupiah(
            res.tokenUsage.costIdr ?? 0
          )})`
        : '';
      setNotice(`Analisis AI 2 (masalah berulang & lintas perusahaan) selesai${tokenInfo}.`);
      const [hist, quotaRes] = await Promise.all([
        apiRequest<{ results: AnalysisHistoryRow[] }>('/api/ai/analysis/history'),
        apiRequest<NonNullable<typeof liveQuota>>('/api/ai/analysis/quota'),
      ]);
      setHistory(hist.results);
      setLiveQuota(quotaRes);
      if (hist.results[0]) setActiveResult(hist.results[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menjalankan analisis AI 2.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunStrategic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    setBusyKey('AI3');
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{
        tokenUsage?: { totalTokens: number; costIdr?: number };
      }>('/api/ai/analysis/strategic', {
        method: 'POST',
        body: JSON.stringify({
          question: question.trim(),
          companyIds: selectedCompanyIds,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          preferredProvider: preferredProvider || undefined,
        }),
      });
      setQuestion('');
      const tokenInfo = res.tokenUsage
        ? ` (${res.tokenUsage.totalTokens.toLocaleString('id-ID')} token · ${formatRupiah(
            res.tokenUsage.costIdr ?? 0
          )})`
        : '';
      setNotice(`Analisis strategis AI 3 selesai${tokenInfo}.`);
      const [hist, quotaRes] = await Promise.all([
        apiRequest<{ results: AnalysisHistoryRow[] }>('/api/ai/analysis/history'),
        apiRequest<NonNullable<typeof liveQuota>>('/api/ai/analysis/quota'),
      ]);
      setHistory(hist.results);
      setLiveQuota(quotaRes);
      if (hist.results[0]) setActiveResult(hist.results[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menjalankan analisis strategis AI 3.');
    } finally {
      setBusyKey(null);
    }
  };

  // RENDER INTEGRATION CENTER
  if (mode === 'INTEGRATION') {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">AI Integration Center</h1>
            <p className="text-xs text-slate-500">
              Kendali plug-and-play Anthropic Claude AI, Google Gemini API & OpenAI API tanpa mengubah kode server
            </p>
          </div>
          {budgetDraft && (
            <button
              type="button"
              disabled={busyKey === 'MASTER'}
              onClick={() => void handleSaveMaster(!budgetDraft.master_ai_enabled)}
              className={`inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold text-white transition-colors ${
                budgetDraft.master_ai_enabled
                  ? 'bg-emerald-700 hover:bg-emerald-800'
                  : 'bg-red-700 hover:bg-red-800'
              }`}
            >
              <Power className="h-4 w-4" />
              {budgetDraft.master_ai_enabled ? 'Master AI: ON' : 'Master AI: OFF'}
            </button>
          )}
        </div>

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

        {/* Primary Provider & Fallback */}
        {budgetDraft && (
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-white p-5 lg:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-800">Provider AI Utama</label>
              <select
                value={budgetDraft.primary_provider}
                onChange={(e) =>
                  setBudgetDraft({
                    ...budgetDraft,
                    primary_provider: e.target.value as 'GEMINI' | 'OPENAI' | 'CLAUDE',
                  })
                }
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="GEMINI">Google Gemini API</option>
                <option value="CLAUDE">Anthropic Claude AI</option>
                <option value="OPENAI">OpenAI API</option>
              </select>
            </div>
            <div className="flex flex-col justify-center">
              <label className="flex items-center gap-2 text-xs font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={Boolean(budgetDraft.fallback_enabled)}
                  onChange={(e) =>
                    setBudgetDraft({ ...budgetDraft, fallback_enabled: e.target.checked ? 1 : 0 })
                  }
                  className="h-4 w-4 rounded border-slate-300"
                />
                <span>Aktifkan Fallback Otomatis ke Provider Cadangan</span>
              </label>
              <p className="mt-1 text-[11px] text-slate-500">
                Jika provider utama gagal, sistem mencoba provider aktif lain sekali tanpa retry berulang.
              </p>
            </div>
            <div className="flex items-center justify-end">
              <button
                type="button"
                disabled={busyKey === 'MASTER'}
                onClick={() => void handleSaveMaster()}
                className="rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                Simpan Pengaturan Utama
              </button>
            </div>
          </div>
        )}

        {/* Provider Cards: Gemini, Claude & OpenAI */}
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          {providers.map((p) => {
            const draft = providerDrafts[p.provider_code] || p;
            const provModels = models.filter((m) => m.provider_code === p.provider_code);
            return (
              <div key={p.provider_code} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">{p.display_name}</h2>
                    <p className="font-mono text-[11px] text-slate-500">
                      Status: {p.last_test_status}{' '}
                      {p.last_latency_ms ? `· ${p.last_latency_ms} ms` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setProviderDrafts((prev) => ({
                        ...prev,
                        [p.provider_code]: { ...draft, is_enabled: !draft.is_enabled },
                      }))
                    }
                    className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                      draft.is_enabled
                        ? 'bg-emerald-700 text-white'
                        : 'border border-slate-300 bg-slate-100 text-slate-700'
                    }`}
                  >
                    {draft.is_enabled ? 'Aktif (ON)' : 'Nonaktif (OFF)'}
                  </button>
                </div>

                {p.last_test_message && (
                  <p className="rounded bg-slate-50 px-3 py-2 text-[11px] text-slate-700">
                    {p.last_test_message}
                  </p>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    API Key (Terenkripsi di Server)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      value={keyDrafts[p.provider_code]}
                      onChange={(e) =>
                        setKeyDrafts((prev) => ({ ...prev, [p.provider_code]: e.target.value }))
                      }
                      placeholder={p.api_key_mask || 'Masukkan API Key baru...'}
                      className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs"
                    />
                    {p.hasApiKey && (
                      <button
                        type="button"
                        onClick={() => void handleSaveProvider(p.provider_code, true)}
                        className="rounded-md border border-red-200 px-2.5 py-1.5 text-[11px] font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
                      >
                        Hapus Key
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Model Ekonomis (AI 1)</label>
                    <select
                      value={draft.default_model_economy}
                      onChange={(e) =>
                        setProviderDrafts((prev) => ({
                          ...prev,
                          [p.provider_code]: { ...draft, default_model_economy: e.target.value },
                        }))
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      {provModels.map((m) => (
                        <option key={m.model_id} value={m.model_id}>
                          {m.model_id}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Model Menengah (AI 2)</label>
                    <select
                      value={draft.default_model_standard}
                      onChange={(e) =>
                        setProviderDrafts((prev) => ({
                          ...prev,
                          [p.provider_code]: { ...draft, default_model_standard: e.target.value },
                        }))
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      {provModels.map((m) => (
                        <option key={m.model_id} value={m.model_id}>
                          {m.model_id}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Model Mendalam (AI 3)</label>
                    <select
                      value={draft.default_model_deep}
                      onChange={(e) =>
                        setProviderDrafts((prev) => ({
                          ...prev,
                          [p.provider_code]: { ...draft, default_model_deep: e.target.value },
                        }))
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
                    >
                      {provModels.map((m) => (
                        <option key={m.model_id} value={m.model_id}>
                          {m.model_id}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    disabled={busyKey === `SAVE_${p.provider_code}`}
                    onClick={() => void handleSaveProvider(p.provider_code)}
                    className="rounded-md bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
                  >
                    Simpan Konfigurasi
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === `TEST_${p.provider_code}`}
                    onClick={() => void handleTestConnection(p.provider_code)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <PlugZap className="h-3.5 w-3.5" />
                    Tes Koneksi
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === `DETECT_${p.provider_code}`}
                    onClick={() => void handleDetectModels(p.provider_code)}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Deteksi Model
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Token Governance & Manual Feature Switches */}
        {budgetDraft && (
          <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-5">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Pengaturan Tata Kelola Token & Kebijakan Klik Manual AI
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Semua fitur AI hanya berjalan melalui klik manual dan dibatasi secara ketat berdasarkan kuota token (berlaku untuk Gemini Free Tier maupun API berbayar).
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Batas Token Harian Global
                </label>
                <input
                  type="number"
                  min={0}
                  value={budgetDraft.daily_token_limit}
                  onChange={(e) =>
                    setBudgetDraft({ ...budgetDraft, daily_token_limit: Number(e.target.value) })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Batas Token Bulanan Global
                </label>
                <input
                  type="number"
                  min={0}
                  value={budgetDraft.monthly_token_limit}
                  onChange={(e) =>
                    setBudgetDraft({ ...budgetDraft, monthly_token_limit: Number(e.target.value) })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Batas Token Harian / Akun
                </label>
                <input
                  type="number"
                  min={0}
                  value={budgetDraft.per_user_daily_token_limit ?? 60000}
                  onChange={(e) =>
                    setBudgetDraft({
                      ...budgetDraft,
                      per_user_daily_token_limit: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Peringatan Kuota (%)
                </label>
                <input
                  type="number"
                  min={10}
                  max={100}
                  value={budgetDraft.alert_threshold_pct}
                  onChange={(e) =>
                    setBudgetDraft({ ...budgetDraft, alert_threshold_pct: Number(e.target.value) })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Maks Input Token / Proses
                </label>
                <input
                  type="number"
                  min={200}
                  value={budgetDraft.max_input_tokens ?? 6000}
                  onChange={(e) =>
                    setBudgetDraft({ ...budgetDraft, max_input_tokens: Number(e.target.value) })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Maks Output Token / Proses
                </label>
                <input
                  type="number"
                  min={128}
                  value={budgetDraft.max_output_tokens}
                  onChange={(e) =>
                    setBudgetDraft({ ...budgetDraft, max_output_tokens: Number(e.target.value) })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Maks Total Token / Proses
                </label>
                <input
                  type="number"
                  min={300}
                  value={budgetDraft.max_total_tokens_per_process ?? 10000}
                  onChange={(e) =>
                    setBudgetDraft({
                      ...budgetDraft,
                      max_total_tokens_per_process: Number(e.target.value),
                    })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600">
                  Batas Klik / Menit
                </label>
                <input
                  type="number"
                  min={1}
                  value={budgetDraft.rate_limit_per_minute}
                  onChange={(e) =>
                    setBudgetDraft({ ...budgetDraft, rate_limit_per_minute: Number(e.target.value) })
                  }
                  className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            {/* Per-Feature Manual AI Switches */}
            <div className="rounded-md border border-slate-200 bg-slate-50 p-3.5">
              <p className="mb-2.5 text-xs font-semibold text-slate-900">
                Izin Fitur AI Manual (Hanya Aktif Saat Diklik Pengguna)
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4 text-xs text-slate-700">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(budgetDraft.allow_ai1_intake ?? 1)}
                    onChange={(e) =>
                      setBudgetDraft({ ...budgetDraft, allow_ai1_intake: e.target.checked ? 1 : 0 })
                    }
                  />
                  <span>AI 1: Analisis Tiket (Manual)</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(budgetDraft.allow_ai2_recurring ?? 1)}
                    onChange={(e) =>
                      setBudgetDraft({ ...budgetDraft, allow_ai2_recurring: e.target.checked ? 1 : 0 })
                    }
                  />
                  <span>AI 2: Masalah Berulang</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(budgetDraft.allow_ai3_strategic ?? 1)}
                    onChange={(e) =>
                      setBudgetDraft({ ...budgetDraft, allow_ai3_strategic: e.target.checked ? 1 : 0 })
                    }
                  />
                  <span>AI 3: Tanya Strategis Owner</span>
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={Boolean(budgetDraft.allow_export_ai ?? 1)}
                    onChange={(e) =>
                      setBudgetDraft({ ...budgetDraft, allow_export_ai: e.target.checked ? 1 : 0 })
                    }
                  />
                  <span>Ringkasan AI Ekspor</span>
                </label>
              </div>
            </div>

            {/* Optional Paid IDR Budget Guardrails */}
            <details className="rounded-md border border-slate-200 p-3 text-xs">
              <summary className="cursor-pointer font-medium text-slate-700">
                Estimasi Biaya API Berbayar (Opsional — Abaikan jika menggunakan Gemini Free Tier)
              </summary>
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Anggaran Bulanan (Rp)
                  </label>
                  <input
                    type="number"
                    value={budgetDraft.monthly_budget_idr}
                    onChange={(e) =>
                      setBudgetDraft({ ...budgetDraft, monthly_budget_idr: Number(e.target.value) })
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Kurs USD ke IDR
                  </label>
                  <input
                    type="number"
                    value={budgetDraft.usd_to_idr_rate}
                    onChange={(e) =>
                      setBudgetDraft({ ...budgetDraft, usd_to_idr_rate: Number(e.target.value) })
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Batas Biaya/Proses (Rp)
                  </label>
                  <input
                    type="number"
                    value={budgetDraft.max_cost_per_process_idr}
                    onChange={(e) =>
                      setBudgetDraft({
                        ...budgetDraft,
                        max_cost_per_process_idr: Number(e.target.value),
                      })
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">
                    Maks Karakter Input
                  </label>
                  <input
                    type="number"
                    value={budgetDraft.max_input_chars}
                    onChange={(e) =>
                      setBudgetDraft({ ...budgetDraft, max_input_chars: Number(e.target.value) })
                    }
                    className="w-full rounded-md border border-slate-300 px-3 py-1.5 font-mono text-xs tabular-nums"
                  />
                </div>
              </div>
            </details>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-xs font-medium text-slate-800">
                  <input
                    type="checkbox"
                    checked={Boolean(budgetDraft.enforce_token_limits ?? 1)}
                    onChange={(e) =>
                      setBudgetDraft({
                        ...budgetDraft,
                        enforce_token_limits: e.target.checked ? 1 : 0,
                      })
                    }
                  />
                  <span>
                    Blokir otomatis tombol AI saat batas token harian, bulanan, atau per-akun tercapai
                  </span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={Boolean(budgetDraft.stop_on_budget_exceeded)}
                    onChange={(e) =>
                      setBudgetDraft({
                        ...budgetDraft,
                        stop_on_budget_exceeded: e.target.checked ? 1 : 0,
                      })
                    }
                  />
                  <span>Hentikan pula jika estimasi biaya Rupiah bulanan terlampaui (fungsi pelaporan tetap normal)</span>
                </label>
              </div>
              <button
                type="button"
                disabled={busyKey === 'MASTER'}
                onClick={() => void handleSaveMaster()}
                className="rounded-md bg-blue-900 px-4 py-2 text-xs font-medium text-white hover:bg-blue-800"
              >
                Simpan Kebijakan Token AI
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // RENDER TOKEN & COST MONITOR
  if (mode === 'TOKENS') {
    const dailyPct =
      usageSummary && usageSummary.budget.daily_token_limit > 0
        ? Math.min(100, Math.round((usageSummary.today.totalTokens / usageSummary.budget.daily_token_limit) * 100))
        : 0;
    const monthlyPct =
      usageSummary && usageSummary.budget.monthly_token_limit > 0
        ? Math.min(100, Math.round((usageSummary.month.totalTokens / usageSummary.budget.monthly_token_limit) * 100))
        : 0;
    const budgetPct =
      usageSummary && usageSummary.budget.monthly_budget_idr > 0
        ? Math.min(
            100,
            Math.round((usageSummary.month.costIdr / usageSummary.budget.monthly_budget_idr) * 100)
          )
        : 0;

    const selectedModelObj = models.find((m) => m.model_id === simModelId) || models[0] || null;
    const simPerCall = selectedModelObj
      ? calculateTokenCost({
          inputTokens: simInputTokens,
          outputTokens: simOutputTokens,
          inputPricePer1mUsd: selectedModelObj.input_price_per_1m_usd,
          outputPricePer1mUsd: selectedModelObj.output_price_per_1m_usd,
          usdToIdrRate: simRateIdr,
        })
      : { usd: 0, idr: 0 };
    const simDailyIdr = simPerCall.idr * Math.max(0, simDailyCalls);
    const simMonthlyIdr = simDailyIdr * 30;

    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold text-slate-900">
              Monitor Token & Biaya Rupiah Real-Time
            </h1>
            <p className="text-xs text-slate-500">
              Pemantauan real-time pemakaian token, konversi otomatis ke Rupiah per klik, per pengguna, per fitur, dan simulasi tarif API
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {lastSyncedAt && (
              <span className="rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-[11px] text-slate-600 tabular-nums">
                Update: {lastSyncedAt}
              </span>
            )}
            <button
              type="button"
              onClick={() => setLivePolling((p) => !p)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold ${
                livePolling
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                  : 'border-slate-300 bg-white text-slate-700'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              {livePolling ? 'Live 5d: AKTIF' : 'Live 5d: JEDA'}
            </button>
            <button
              type="button"
              onClick={() => void loadCenter()}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {usageSummary && (
          <>
            {/* Top Real-Time Token & Rupiah KPI Strip */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-lg border border-slate-200 border-t-4 border-t-blue-600 bg-white p-4">
                <p className="text-xs font-medium text-slate-600">Pemakaian Hari Ini (Real-Time)</p>
                <p className="mt-1 font-mono text-xl font-bold text-blue-950 tabular-nums">
                  {formatRupiah(usageSummary.today.costIdr)}
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full ${dailyPct >= 90 ? 'bg-red-600' : 'bg-blue-600'}`}
                    style={{ width: `${dailyPct}%` }}
                  />
                </div>
                <p className="mt-1.5 font-mono text-[11px] text-slate-500 tabular-nums">
                  {usageSummary.today.totalTokens.toLocaleString('id-ID')} /{' '}
                  {usageSummary.budget.daily_token_limit.toLocaleString('id-ID')} token ({dailyPct}% ·{' '}
                  {usageSummary.today.calls} klik)
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 border-t-4 border-t-emerald-600 bg-white p-4">
                <p className="text-xs font-medium text-slate-600">Total Biaya Bulan Ini (Rupiah)</p>
                <p className="mt-1 font-mono text-xl font-bold text-emerald-700 tabular-nums">
                  {formatRupiah(usageSummary.month.costIdr)}
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full ${monthlyPct >= 90 ? 'bg-red-600' : 'bg-emerald-600'}`}
                    style={{ width: `${monthlyPct}%` }}
                  />
                </div>
                <p className="mt-1.5 font-mono text-[11px] text-slate-500 tabular-nums">
                  {usageSummary.month.totalTokens.toLocaleString('id-ID')} token · US${' '}
                  {usageSummary.month.costUsd.toFixed(4)}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 border-t-4 border-t-amber-500 bg-white p-4">
                <p className="text-xs font-medium text-slate-600">Sisa Anggaran Rupiah Bulanan</p>
                <p className="mt-1 font-mono text-xl font-bold text-amber-700 tabular-nums">
                  {formatRupiah(usageSummary.remainingBudgetIdr, false)}
                </p>
                <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full ${budgetPct >= 90 ? 'bg-red-600' : 'bg-amber-500'}`}
                    style={{ width: `${budgetPct}%` }}
                  />
                </div>
                <p className="mt-1.5 font-mono text-[11px] text-slate-500 tabular-nums">
                  Pagu: {formatRupiah(usageSummary.budget.monthly_budget_idr, false)} ({budgetPct}% terpakai)
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 border-t-4 border-t-violet-600 bg-white p-4">
                <p className="text-xs font-medium text-slate-600">Sisa Token & Kurs Acuan</p>
                <p className="mt-1 font-mono text-xl font-bold text-violet-900 tabular-nums">
                  {(usageSummary.remainingMonthlyTokens ?? 0).toLocaleString('id-ID')} token
                </p>
                <p className="mt-1.5 font-mono text-[11px] text-slate-600 tabular-nums">
                  Kurs aktif: 1 USD = {formatRupiah(usageSummary.budget.usd_to_idr_rate, false)}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                  Kuota/Akun/Hari: {(usageSummary.budget.per_user_daily_token_limit ?? 60000).toLocaleString('id-ID')}
                </p>
              </div>
            </div>

            {/* Interactive Real-Time Rupiah Token Cost Calculator */}
            <div className="rounded-lg border border-blue-200 border-t-4 border-t-blue-700 bg-white p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-blue-50 p-1.5 text-blue-700">
                    <Calculator className="h-4 w-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">
                      Kalkulator & Simulasi Biaya Token Real-Time (Rupiah)
                    </h2>
                    <p className="text-[11px] text-slate-500">
                      Hitung estimasi biaya Rupiah secara langsung berdasarkan model AI, jumlah token input/output, frekuensi klik harian, dan kurs USD/IDR
                    </p>
                  </div>
                </div>
                {selectedModelObj && (
                  <span className="rounded bg-slate-100 px-2.5 py-1 font-mono text-[11px] text-slate-700">
                    Tarif {selectedModelObj.display_name}: In US${selectedModelObj.input_price_per_1m_usd}/1M · Out US$
                    {selectedModelObj.output_price_per_1m_usd}/1M
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <div className="lg:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">Pilih Model AI</label>
                  <select
                    value={selectedModelObj?.model_id || ''}
                    onChange={(e) => setSimModelId(e.target.value)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
                  >
                    {models.map((m) => (
                      <option key={`${m.provider_code}-${m.model_id}`} value={m.model_id}>
                        {m.provider_code} · {m.display_name} ({m.tier})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">Token Input / Proses</label>
                  <input
                    type="number"
                    min={0}
                    step={100}
                    value={simInputTokens}
                    onChange={(e) => setSimInputTokens(Number(e.target.value))}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600">Token Output / Proses</label>
                  <input
                    type="number"
                    min={0}
                    step={50}
                    value={simOutputTokens}
                    onChange={(e) => setSimOutputTokens(Number(e.target.value))}
                    className="w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Klik / Hari</label>
                    <input
                      type="number"
                      min={1}
                      value={simDailyCalls}
                      onChange={(e) => setSimDailyCalls(Number(e.target.value))}
                      className="w-full rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">Kurs (Rp)</label>
                    <input
                      type="number"
                      min={1000}
                      step={100}
                      value={simRateIdr}
                      onChange={(e) => setSimRateIdr(Number(e.target.value))}
                      className="w-full rounded-md border border-slate-300 px-2 py-1.5 font-mono text-xs tabular-nums"
                    />
                  </div>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 rounded-md border border-slate-200 bg-slate-50 p-3.5 sm:grid-cols-4">
                <div>
                  <p className="text-[11px] text-slate-500">Biaya per 1x Klik Manual</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-blue-900 tabular-nums">
                    {formatRupiah(simPerCall.idr)}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                    US${simPerCall.usd.toFixed(6)} · {(simInputTokens + simOutputTokens).toLocaleString('id-ID')} token
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Proyeksi Harian ({simDailyCalls} klik)</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-emerald-700 tabular-nums">
                    {formatRupiah(simDailyIdr)}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                    {((simInputTokens + simOutputTokens) * simDailyCalls).toLocaleString('id-ID')} token/hari
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Proyeksi Bulanan (30 Hari)</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-amber-700 tabular-nums">
                    {formatRupiah(simMonthlyIdr)}
                  </p>
                  <p className="font-mono text-[10px] text-slate-500 tabular-nums">
                    {((simInputTokens + simOutputTokens) * simDailyCalls * 30).toLocaleString('id-ID')} token/bln
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-500">Perbandingan terhadap Pagu</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums">
                    {usageSummary.budget.monthly_budget_idr > 0
                      ? `${Math.min(999, Math.round((simMonthlyIdr / usageSummary.budget.monthly_budget_idr) * 100))}% dari Pagu`
                      : '-'}
                  </p>
                  <p className="text-[10px] text-slate-500">
                    Catatan: API Gemini Free Tier Rp 0 hingga kuota gratis harian habis.
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="overflow-hidden rounded-lg border border-slate-200 border-t-4 border-t-indigo-600 bg-white">
                <div className="border-b border-slate-200 bg-indigo-50/40 px-4 py-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Pemakaian Token & Biaya Rupiah per Pengguna (Bulan Ini)
                  </h2>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2 font-medium">Pengguna</th>
                      <th className="px-4 py-2 font-medium">Role</th>
                      <th className="px-4 py-2 text-right font-medium">Klik</th>
                      <th className="px-4 py-2 text-right font-medium">Total Token</th>
                      <th className="px-4 py-2 text-right font-medium">Biaya (Rp)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!usageSummary.byUser || usageSummary.byUser.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-5 text-center text-slate-500">
                          Belum ada pemakaian AI bulan ini.
                        </td>
                      </tr>
                    ) : (
                      usageSummary.byUser.map((u, idx) => (
                        <tr key={`${u.userId}-${idx}`} className="hover:bg-slate-50">
                          <td className="px-4 py-2 font-medium text-slate-900">{u.userName}</td>
                          <td className="px-4 py-2 font-mono text-[11px] text-slate-600">{u.roleCode}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">{u.calls}</td>
                          <td className="px-4 py-2 text-right font-mono font-semibold tabular-nums">
                            {u.totalTokens.toLocaleString('id-ID')}
                          </td>
                          <td className="px-4 py-2 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                            {formatRupiah(u.costIdr ?? 0)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="overflow-hidden rounded-lg border border-slate-200 border-t-4 border-t-teal-600 bg-white">
                <div className="border-b border-slate-200 bg-teal-50/40 px-4 py-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Pemakaian Token & Biaya Rupiah per Fitur AI
                  </h2>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2 font-medium">Fitur</th>
                      <th className="px-4 py-2 text-right font-medium">Input</th>
                      <th className="px-4 py-2 text-right font-medium">Output</th>
                      <th className="px-4 py-2 text-right font-medium">Total Token</th>
                      <th className="px-4 py-2 text-right font-medium">Biaya (Rp)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {!usageSummary.byFeature || usageSummary.byFeature.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-5 text-center text-slate-500">
                          Belum ada pemakaian fitur AI bulan ini.
                        </td>
                      </tr>
                    ) : (
                      usageSummary.byFeature.map((f) => (
                        <tr key={f.analysisType} className="hover:bg-slate-50">
                          <td className="px-4 py-2 font-medium text-slate-900">
                            {f.analysisType} ({f.calls}x)
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">
                            {f.inputTokens.toLocaleString('id-ID')}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">
                            {f.outputTokens.toLocaleString('id-ID')}
                          </td>
                          <td className="px-4 py-2 text-right font-mono font-semibold tabular-nums">
                            {f.totalTokens.toLocaleString('id-ID')}
                          </td>
                          <td className="px-4 py-2 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                            {formatRupiah(f.costIdr ?? 0)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <div className="overflow-hidden rounded-lg border border-slate-200 border-t-4 border-t-amber-500 bg-white">
                <div className="border-b border-slate-200 bg-amber-50/40 px-4 py-3">
                  <h2 className="text-sm font-semibold text-slate-900">Pemakaian & Biaya Rupiah per Model</h2>
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2 font-medium">Provider</th>
                      <th className="px-4 py-2 font-medium">Model</th>
                      <th className="px-4 py-2 text-right font-medium">Token</th>
                      <th className="px-4 py-2 text-right font-medium">Biaya (Rp)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {usageSummary.byModel.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-5 text-center text-slate-500">
                          Belum ada pemakaian AI bulan ini.
                        </td>
                      </tr>
                    ) : (
                      usageSummary.byModel.map((m) => (
                        <tr key={`${m.providerCode}-${m.modelId}`} className="hover:bg-slate-50">
                          <td className="px-4 py-2 font-medium">{m.providerCode}</td>
                          <td className="px-4 py-2 font-mono">{m.modelId}</td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums">
                            {m.totalTokens.toLocaleString('id-ID')}
                          </td>
                          <td className="px-4 py-2 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                            {formatRupiah(m.costIdr)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div className="overflow-hidden rounded-lg border border-slate-200 border-t-4 border-t-slate-700 bg-white">
                <div className="border-b border-slate-200 bg-slate-50 px-4 py-3">
                  <h2 className="text-sm font-semibold text-slate-900">Riwayat Pemanggilan AI Real-Time</h2>
                </div>
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 font-medium">Jenis</th>
                        <th className="px-3 py-2 font-medium">Model</th>
                        <th className="px-3 py-2 text-right font-medium">Token</th>
                        <th className="px-3 py-2 text-right font-medium">Biaya (Rp)</th>
                        <th className="px-3 py-2 text-right font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {usageLogs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-5 text-center text-slate-500">
                            Belum ada log pemanggilan.
                          </td>
                        </tr>
                      ) : (
                        usageLogs.map((l) => (
                          <tr key={l.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-medium text-slate-800">{l.analysis_type}</td>
                            <td className="px-3 py-2 font-mono text-[11px]">
                              {l.provider_code}/{l.model_id}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">{l.total_tokens}</td>
                            <td className="px-3 py-2 text-right font-mono font-medium text-emerald-700 tabular-nums">
                              {formatRupiah(l.estimated_cost_idr || 0)}
                            </td>
                            <td className="px-3 py-2 text-right">
                              <span
                                className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                  l.status === 'SUCCESS'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : 'bg-red-100 text-red-800'
                                }`}
                              >
                                {l.status}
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
          </>
        )}
      </div>
    );
  }

  // RENDER AI 2 & AI 3 STRATEGIC ANALYSIS CONSOLE
  const canStrategic = currentUser.permissions.includes('ai.strategic');

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-slate-900">Analisis Manajemen Berbasis AI</h1>
          <p className="text-xs text-slate-500">
            Mode Manual (hanya berjalan saat tombol diklik) · Mendukung Claude AI, Gemini & OpenAI
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={preferredProvider}
            onChange={(e) => setPreferredProvider(e.target.value)}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
            aria-label="Pilih Engine AI"
          >
            <option value="">Engine AI: Default Utama</option>
            {analysisProviders.map((ap) => (
              <option key={ap.provider_code} value={ap.provider_code} disabled={!ap.is_enabled}>
                {ap.display_name} {!ap.is_enabled ? '(Nonaktif)' : ap.is_primary ? '(Utama)' : ''}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={
              busyKey === 'AI2' ||
              (liveQuota !== null && (!liveQuota.masterAiEnabled || !liveQuota.features.ai2Recurring))
            }
            onClick={() => void handleRunRecurring()}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-900 bg-white px-3.5 py-2 text-xs font-medium text-slate-900 hover:bg-slate-50 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {busyKey === 'AI2' ? 'Menganalisis...' : 'Jalankan AI 2 (Manual)'}
          </button>
        </div>
      </div>

      {liveQuota && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-blue-200 bg-blue-50/40 px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-medium text-slate-700">
              Status Master AI:{' '}
              <strong className={liveQuota.masterAiEnabled ? 'text-emerald-700' : 'text-red-700'}>
                {liveQuota.masterAiEnabled ? 'AKTIF (Klik Manual)' : 'NONAKTIF'}
              </strong>
            </span>
            <span className="font-mono text-slate-700 tabular-nums">
              Akun Hari Ini: {liveQuota.userTodayTokens.toLocaleString('id-ID')} /{' '}
              {liveQuota.perUserDailyTokenLimit > 0
                ? liveQuota.perUserDailyTokenLimit.toLocaleString('id-ID')
                : '∞'}{' '}
              ({formatRupiah(liveQuota.userTodayCostIdr ?? 0)})
            </span>
            <span className="font-mono text-slate-700 tabular-nums">
              Global Hari Ini: {liveQuota.dailyTokensUsed.toLocaleString('id-ID')} /{' '}
              {liveQuota.dailyTokenLimit.toLocaleString('id-ID')} (
              {formatRupiah(liveQuota.todayCostIdr ?? 0)})
            </span>
          </div>
          <span className="font-mono text-[11px] font-semibold text-emerald-800 tabular-nums">
            Bulan Ini: {formatRupiah(liveQuota.monthCostIdr ?? 0)} · Batas/Proses:{' '}
            {liveQuota.maxTotalTokensPerProcess.toLocaleString('id-ID')} token
          </span>
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {/* Company & Date Scope + Strategic Q&A */}
      {canStrategic && (
        <div className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-2 text-xs font-medium text-slate-600">Cakupan Perusahaan:</span>
            <button
              type="button"
              onClick={() => setSelectedCompanyIds([])}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                selectedCompanyIds.length === 0
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700'
              }`}
            >
              Semua Perusahaan
            </button>
            {companies.map((c) => {
              const active = selectedCompanyIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() =>
                    setSelectedCompanyIds((prev) =>
                      prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id]
                    )
                  }
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                    active
                      ? 'border-blue-900 bg-blue-900 text-white'
                      : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {c.name}
                </button>
              );
            })}
          </div>

          <form onSubmit={handleRunStrategic} className="space-y-3">
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-md border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ajukan pertanyaan strategis kepada AI 3..."
                className="rounded-md border border-slate-300 px-3 py-1.5 text-xs sm:col-span-2"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {STRATEGIC_PRESETS.slice(0, 4).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQuestion(q)}
                    className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-700 hover:bg-slate-100"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <button
                type="submit"
                disabled={busyKey === 'AI3' || question.trim().length < 5}
                className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {busyKey === 'AI3' ? 'Memproses AI 3...' : 'Tanya AI Strategis'}
              </button>
            </div>
          </form>
        </div>
      )}

      {!canStrategic && (
        <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-700">
          Cakupan analisis AI Anda terbatas pada laporan <strong>level Manager &amp; unit kerja Anda</strong>. Laporan level <strong>Owner</strong> beserta analisa AI-nya bersifat privat dan hanya dapat diakses oleh Owner &amp; Superadmin.
        </div>
      )}

      {/* Results Viewer */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white lg:col-span-4">
          <div className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-xs font-semibold text-slate-900">Riwayat Hasil Analisis ({history.length})</h2>
          </div>
          <div className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto">
            {history.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Belum ada riwayat analisis AI tersimpan.
              </p>
            ) : (
              history.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => setActiveResult(h)}
                  className={`w-full px-4 py-3 text-left text-xs ${
                    activeResult?.id === h.id ? 'bg-slate-100' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span className="font-semibold text-blue-900">{h.analysis_type}</span>
                    <span className="font-mono tabular-nums">
                      {new Date(h.created_at).toLocaleDateString('id-ID')}
                    </span>
                  </div>
                  <p className="mt-1 line-clamp-2 font-medium text-slate-900">
                    {h.raw_question || h.ticket_number || h.summary}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-5 lg:col-span-8">
          {!activeResult ? (
            <div className="flex h-60 items-center justify-center text-xs text-slate-500">
              Pilih atau jalankan analisis AI untuk melihat temuan terstruktur.
            </div>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between border-b border-slate-200 pb-3 text-[11px] text-slate-500">
                <span>
                  {activeResult.analysis_type} · {activeResult.provider_code} / {activeResult.model_id}
                </span>
                <span className="font-mono tabular-nums">
                  {new Date(activeResult.created_at).toLocaleString('id-ID')}
                </span>
              </div>

              {activeResult.raw_question && (
                <p className="text-sm font-semibold text-slate-900">Pertanyaan: {activeResult.raw_question}</p>
              )}

              <div className="rounded-md border border-slate-200 border-l-4 border-l-slate-800 bg-slate-50 p-3.5">
                <p className="font-semibold text-slate-900">Ringkasan Eksekutif</p>
                <p className="mt-1 leading-relaxed text-slate-700">{activeResult.summary}</p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-md border border-blue-200 border-l-4 border-l-blue-600 bg-blue-50/70 p-3">
                  <p className="flex items-center gap-2 font-semibold text-blue-950">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-blue-600 text-[11px] font-bold text-white">
                      1
                    </span>
                    Fakta dari Laporan
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-800 marker:text-blue-600">
                    {(JSON.parse(activeResult.facts_json) as string[]).map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-md border border-amber-200 border-l-4 border-l-amber-500 bg-amber-50/75 p-3">
                  <p className="flex items-center gap-2 font-semibold text-amber-950">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-amber-600 text-[11px] font-bold text-white">
                      2
                    </span>
                    Dugaan / Tuduhan Pelapor (Belum Terbukti)
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-800 marker:text-amber-600">
                    {(JSON.parse(activeResult.allegations_json) as string[]).map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-md border border-violet-200 border-l-4 border-l-violet-600 bg-violet-50/70 p-3">
                  <p className="flex items-center gap-2 font-semibold text-violet-950">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-violet-600 text-[11px] font-bold text-white">
                      3
                    </span>
                    Pola yang Ditemukan
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-800 marker:text-violet-600">
                    {(JSON.parse(activeResult.patterns_json) as string[]).map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
                <div className="rounded-md border border-rose-200 border-l-4 border-l-rose-600 bg-rose-50/75 p-3">
                  <p className="flex items-center gap-2 font-semibold text-rose-950">
                    <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-rose-600 text-[11px] font-bold text-white">
                      4
                    </span>
                    Risiko yang Terindikasi
                  </p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-800 marker:text-rose-600">
                    {(JSON.parse(activeResult.risks_json) as string[]).map((item, i) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="rounded-md border border-emerald-200 border-l-4 border-l-emerald-600 bg-emerald-50/75 p-3">
                <p className="flex items-center gap-2 font-semibold text-emerald-950">
                  <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded bg-emerald-600 text-[11px] font-bold text-white">
                    5
                  </span>
                  Rekomendasi Tindak Lanjut Manajemen
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-800 marker:text-emerald-600">
                  {(JSON.parse(activeResult.recommendations_json) as string[]).map((item, i) => (
                    <li key={i}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="border-t border-slate-100 pt-2 text-[11px] text-slate-600">
                Referensi Nomor Tiket:{' '}
                <span className="font-mono font-semibold text-slate-900">
                  {(JSON.parse(activeResult.referenced_tickets_json) as string[]).join(', ') || '-'}
                </span>
                {' · '}
                <span>Catatan: Analisis AI hanya bersifat pendukung keputusan dan tidak menyimpulkan kesalahan individu.</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
