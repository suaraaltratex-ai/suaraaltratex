import { GoogleGenAI, Type } from '@google/genai';
import { getDb } from '../db.ts';
import { buildRoleReportScope, isOwnerLevelReport, NOT_OWNER_RECIPIENT_SQL } from '../reportAccess.ts';
import { decryptSensitive, recordAuditLog } from '../security.ts';
import { createNotification } from './slaEngine.ts';
import { REPORT_CATEGORIES, REPORT_URGENCIES, type AuthUser } from '../types.ts';

export type ProviderCode = 'GEMINI' | 'OPENAI' | 'CLAUDE';
export type ModelTier = 'ECONOMY' | 'STANDARD' | 'DEEP';

interface ProviderRow {
  provider_code: ProviderCode;
  display_name: string;
  is_enabled: number;
  is_primary: number;
  api_key_enc: string | null;
  api_key_mask: string | null;
  default_model_economy: string;
  default_model_standard: string;
  default_model_deep: string;
}

export type AiFeatureKey = 'AI1_INTAKE' | 'AI2_RECURRING' | 'AI3_STRATEGIC' | 'EXPORT_AI';

interface BudgetRow {
  master_ai_enabled: number;
  primary_provider: ProviderCode;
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

export interface StructuredAiPayload {
  summary: string;
  facts: string[];
  allegations: string[];
  patterns: string[];
  risks: string[];
  recommendations: string[];
  referencedTickets: string[];
  suggestedCategory?: string;
  suggestedUrgency?: string;
  suggestedRecipient?: string;
  duplicateCandidates?: string[];
}

function resolveProviderApiKey(providerCode: ProviderCode): string | null {
  const db = getDb();
  const row = db
    .prepare('SELECT api_key_enc FROM ai_providers WHERE provider_code = ?')
    .get(providerCode) as { api_key_enc: string | null } | undefined;

  if (row?.api_key_enc) {
    try {
      return decryptSensitive(row.api_key_enc);
    } catch {
      // Key encrypted under an older ephemeral key before restart
      if (providerCode === 'GEMINI' && process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY') {
        return process.env.GEMINI_API_KEY;
      }
      return null;
    }
  }

  if (providerCode === 'GEMINI') {
    const envKey = process.env.GEMINI_API_KEY;
    if (envKey && envKey !== 'MY_GEMINI_API_KEY') {
      return envKey;
    }
  } else if (providerCode === 'CLAUDE') {
    const envKey = process.env.ANTHROPIC_API_KEY || process.env.CLAUDE_API_KEY;
    if (envKey && envKey !== 'MY_ANTHROPIC_API_KEY' && envKey !== 'MY_CLAUDE_API_KEY') {
      return envKey;
    }
  } else if (providerCode === 'OPENAI') {
    const envKey = process.env.OPENAI_API_KEY;
    if (envKey && envKey !== 'MY_OPENAI_API_KEY') {
      return envKey;
    }
  }
  return null;
}

function getSafeErrorMessage(err: unknown): string {
  if (!err) return 'Terjadi kesalahan pada koneksi provider AI.';
  let raw = err instanceof Error ? err.message : String(err);
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: { code?: number; message?: string; status?: string } };
      if (parsed?.error?.message) {
        const codePrefix = parsed.error.code ? `[${parsed.error.code}] ` : '';
        raw = `${codePrefix}${parsed.error.message}`;
      }
    } catch {
      // keep raw message if not valid JSON
    }
  }
  // Strip any accidental key patterns
  const sanitized = raw
    .replace(/AIza[0-9A-Za-z\-_]{10,}/g, '[REDACTED_KEY]')
    .replace(/sk-ant-[0-9A-Za-z\-_]{10,}/g, '[REDACTED_KEY]')
    .replace(/sk-[0-9A-Za-z\-_]{10,}/g, '[REDACTED_KEY]');
  return sanitized.slice(0, 320);
}

function isRetryableProviderError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('503') ||
    lower.includes('429') ||
    lower.includes('500') ||
    lower.includes('unavailable') ||
    lower.includes('high demand') ||
    lower.includes('overloaded') ||
    lower.includes('resource_exhausted') ||
    lower.includes('quota') ||
    lower.includes('rate limit')
  );
}

function getModelPricing(providerCode: ProviderCode, modelId: string): { inUsd: number; outUsd: number } {
  const db = getDb();
  const row = db
    .prepare('SELECT input_price_per_1m_usd, output_price_per_1m_usd FROM ai_models WHERE provider_code = ? AND model_id = ?')
    .get(providerCode, modelId) as { input_price_per_1m_usd: number; output_price_per_1m_usd: number } | undefined;
  if (row) {
    return { inUsd: row.input_price_per_1m_usd, outUsd: row.output_price_per_1m_usd };
  }
  if (providerCode === 'GEMINI') return { inUsd: 0.15, outUsd: 0.6 };
  if (providerCode === 'CLAUDE') return { inUsd: 3.0, outUsd: 15.0 };
  return { inUsd: 0.5, outUsd: 1.5 };
}

export function getAiUsageSummary(userId?: number | null) {
  const db = getDb();
  const budget = db.prepare('SELECT * FROM ai_budgets WHERE id = 1').get() as unknown as BudgetRow;

  const todayStats = db
    .prepare(
      `
      SELECT COALESCE(SUM(input_tokens), 0) AS inputTokens,
             COALESCE(SUM(output_tokens), 0) AS outputTokens,
             COALESCE(SUM(total_tokens), 0) AS totalTokens,
             COALESCE(SUM(estimated_cost_idr), 0) AS costIdr,
             COALESCE(SUM(estimated_cost_usd), 0) AS costUsd,
             COUNT(*) AS calls
      FROM ai_usage_logs
      WHERE date(created_at) = date('now') AND status = 'SUCCESS'
    `
    )
    .get() as {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costIdr: number;
    costUsd: number;
    calls: number;
  };

  const monthStats = db
    .prepare(
      `
      SELECT COALESCE(SUM(input_tokens), 0) AS inputTokens,
             COALESCE(SUM(output_tokens), 0) AS outputTokens,
             COALESCE(SUM(total_tokens), 0) AS totalTokens,
             COALESCE(SUM(estimated_cost_idr), 0) AS costIdr,
             COALESCE(SUM(estimated_cost_usd), 0) AS costUsd,
             COUNT(*) AS calls
      FROM ai_usage_logs
      WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now') AND status = 'SUCCESS'
    `
    )
    .get() as {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    costIdr: number;
    costUsd: number;
    calls: number;
  };

  const userTodayStats = userId
    ? (db
        .prepare(
          `
          SELECT COALESCE(SUM(total_tokens), 0) AS totalTokens,
                 COALESCE(SUM(estimated_cost_idr), 0) AS costIdr,
                 COUNT(*) AS calls
          FROM ai_usage_logs
          WHERE user_id = ? AND date(created_at) = date('now') AND status = 'SUCCESS'
        `
        )
        .get(userId) as { totalTokens: number; costIdr: number; calls: number })
    : { totalTokens: 0, costIdr: 0, calls: 0 };

  const byProvider = db
    .prepare(
      `
      SELECT provider_code AS providerCode,
             COALESCE(SUM(total_tokens), 0) AS totalTokens,
             COALESCE(SUM(estimated_cost_idr), 0) AS costIdr,
             COUNT(*) AS calls
      FROM ai_usage_logs
      WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now') AND status = 'SUCCESS'
      GROUP BY provider_code
    `
    )
    .all();

  const byModel = db
    .prepare(
      `
      SELECT provider_code AS providerCode, model_id AS modelId,
             COALESCE(SUM(input_tokens), 0) AS inputTokens,
             COALESCE(SUM(output_tokens), 0) AS outputTokens,
             COALESCE(SUM(total_tokens), 0) AS totalTokens,
             COALESCE(SUM(estimated_cost_idr), 0) AS costIdr,
             COUNT(*) AS calls
      FROM ai_usage_logs
      WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now') AND status = 'SUCCESS'
      GROUP BY provider_code, model_id
      ORDER BY totalTokens DESC
    `
    )
    .all();

  const byUser = db
    .prepare(
      `
      SELECT l.user_id AS userId,
             COALESCE(u.name, 'Sistem') AS userName,
             COALESCE(u.role_code, '-') AS roleCode,
             COALESCE(SUM(l.input_tokens), 0) AS inputTokens,
             COALESCE(SUM(l.output_tokens), 0) AS outputTokens,
             COALESCE(SUM(l.total_tokens), 0) AS totalTokens,
             COALESCE(SUM(l.estimated_cost_idr), 0) AS costIdr,
             COUNT(*) AS calls
      FROM ai_usage_logs l
      LEFT JOIN users u ON u.id = l.user_id
      WHERE strftime('%Y-%m', l.created_at) = strftime('%Y-%m', 'now') AND l.status = 'SUCCESS'
      GROUP BY l.user_id
      ORDER BY totalTokens DESC
      LIMIT 20
    `
    )
    .all();

  const byFeature = db
    .prepare(
      `
      SELECT analysis_type AS analysisType,
             COALESCE(SUM(input_tokens), 0) AS inputTokens,
             COALESCE(SUM(output_tokens), 0) AS outputTokens,
             COALESCE(SUM(total_tokens), 0) AS totalTokens,
             COALESCE(SUM(estimated_cost_idr), 0) AS costIdr,
             COUNT(*) AS calls
      FROM ai_usage_logs
      WHERE strftime('%Y-%m', created_at) = strftime('%Y-%m', 'now') AND status = 'SUCCESS'
      GROUP BY analysis_type
      ORDER BY totalTokens DESC
    `
    )
    .all();

  return {
    budget,
    today: todayStats,
    month: monthStats,
    userToday: userTodayStats,
    remainingDailyTokens: Math.max(0, budget.daily_token_limit - todayStats.totalTokens),
    remainingMonthlyTokens: Math.max(0, budget.monthly_token_limit - monthStats.totalTokens),
    remainingUserDailyTokens: Math.max(0, (budget.per_user_daily_token_limit || 0) - userTodayStats.totalTokens),
    remainingBudgetIdr: Math.max(0, budget.monthly_budget_idr - monthStats.costIdr),
    byProvider,
    byModel,
    byUser,
    byFeature,
  };
}

function checkBudgetAndRateLimits(
  budget: BudgetRow,
  userId?: number | null,
  featureKey?: AiFeatureKey,
  estimatedInputTokens = 0
): { allowed: boolean; reason?: string; effectiveMaxOutputTokens?: number } {
  const db = getDb();
  if (!budget.master_ai_enabled) {
    return { allowed: false, reason: 'Master AI Switch sedang dalam kondisi OFF.' };
  }

  if (featureKey === 'AI1_INTAKE' && !budget.allow_ai1_intake) {
    return { allowed: false, reason: 'Fitur manual AI 1 (Analisis Tiket) dinonaktifkan oleh Superadmin.' };
  }
  if (featureKey === 'AI2_RECURRING' && !budget.allow_ai2_recurring) {
    return { allowed: false, reason: 'Fitur manual AI 2 (Masalah Berulang) dinonaktifkan oleh Superadmin.' };
  }
  if (featureKey === 'AI3_STRATEGIC' && !budget.allow_ai3_strategic) {
    return { allowed: false, reason: 'Fitur manual AI 3 (Analisis Strategis) dinonaktifkan oleh Superadmin.' };
  }
  if (featureKey === 'EXPORT_AI' && !budget.allow_export_ai) {
    return { allowed: false, reason: 'Fitur manual Ringkasan AI Ekspor dinonaktifkan oleh Superadmin.' };
  }

  // Rate limit per minute
  const recentCalls = db
    .prepare("SELECT COUNT(*) AS cnt FROM ai_usage_logs WHERE created_at >= datetime('now', '-1 minute')")
    .get() as { cnt: number };
  if (recentCalls.cnt >= budget.rate_limit_per_minute) {
    return { allowed: false, reason: 'Batas permintaan AI per menit tercapai. Coba lagi sebentar.' };
  }

  const usage = getAiUsageSummary(userId);
  const enforceTokens = Boolean(budget.enforce_token_limits ?? 1) || Boolean(budget.stop_on_budget_exceeded);

  let effectiveMaxOutputTokens = Math.max(128, budget.max_output_tokens || 2048);

  if (enforceTokens) {
    if (budget.daily_token_limit > 0 && usage.today.totalTokens >= budget.daily_token_limit) {
      return {
        allowed: false,
        reason: `Batas token harian global (${budget.daily_token_limit.toLocaleString('id-ID')} token) telah habis.`,
      };
    }
    if (budget.monthly_token_limit > 0 && usage.month.totalTokens >= budget.monthly_token_limit) {
      return {
        allowed: false,
        reason: `Batas token bulanan global (${budget.monthly_token_limit.toLocaleString('id-ID')} token) telah habis.`,
      };
    }
    if (
      userId &&
      budget.per_user_daily_token_limit > 0 &&
      usage.userToday.totalTokens >= budget.per_user_daily_token_limit
    ) {
      return {
        allowed: false,
        reason: `Kuota token harian akun Anda (${budget.per_user_daily_token_limit.toLocaleString('id-ID')} token) telah habis.`,
      };
    }

    if (budget.max_total_tokens_per_process > 0) {
      if (estimatedInputTokens >= budget.max_total_tokens_per_process) {
        return {
          allowed: false,
          reason: `Estimasi token input (${estimatedInputTokens}) melebihi batas total token per proses (${budget.max_total_tokens_per_process}).`,
        };
      }
      const remainingProcessTokens = budget.max_total_tokens_per_process - estimatedInputTokens;
      effectiveMaxOutputTokens = Math.max(128, Math.min(effectiveMaxOutputTokens, remainingProcessTokens));
    }

    if (budget.daily_token_limit > 0) {
      const remainingDaily = Math.max(0, budget.daily_token_limit - usage.today.totalTokens - estimatedInputTokens);
      if (remainingDaily < 64) {
        return {
          allowed: false,
          reason: 'Sisa kuota token harian tidak mencukupi untuk memproses permintaan ini.',
        };
      }
      effectiveMaxOutputTokens = Math.max(64, Math.min(effectiveMaxOutputTokens, remainingDaily));
    }
  }

  if (budget.stop_on_budget_exceeded && budget.monthly_budget_idr > 0 && usage.month.costIdr >= budget.monthly_budget_idr) {
    return { allowed: false, reason: 'Anggaran biaya AI bulanan (IDR) telah habis.' };
  }

  return { allowed: true, effectiveMaxOutputTokens };
}

function maybeEmitBudgetAlert(budget: BudgetRow): void {
  const usage = getAiUsageSummary();
  const db = getDb();
  const dailyPct = budget.daily_token_limit > 0 ? (usage.today.totalTokens / budget.daily_token_limit) * 100 : 0;
  const monthlyPct = budget.monthly_token_limit > 0 ? (usage.month.totalTokens / budget.monthly_token_limit) * 100 : 0;
  const costPct = budget.monthly_budget_idr > 0 ? (usage.month.costIdr / budget.monthly_budget_idr) * 100 : 0;
  const highestPct = Math.max(dailyPct, monthlyPct, costPct);

  if (highestPct >= budget.alert_threshold_pct) {
    const existing = db
      .prepare(
        "SELECT id FROM notifications WHERE type = 'AI_BUDGET_ALERT' AND date(created_at) = date('now')"
      )
      .get() as { id: number } | undefined;
    if (!existing) {
      createNotification({
        roleTarget: 'SUPERADMIN',
        type: 'AI_BUDGET_ALERT',
        title: 'Peringatan Kuota Token AI Mendekati Batas',
        message: `Pemakaian token harian ${dailyPct.toFixed(1)}% (${usage.today.totalTokens.toLocaleString('id-ID')}/${budget.daily_token_limit.toLocaleString('id-ID')}) dan bulanan ${monthlyPct.toFixed(1)}%.`,
      });
    }
  }
}

export async function testProviderConnection(providerCode: ProviderCode): Promise<{
  ok: boolean;
  latencyMs: number;
  message: string;
  detectedModels?: string[];
}> {
  const db = getDb();
  const apiKey = resolveProviderApiKey(providerCode);
  const start = Date.now();

  if (!apiKey) {
    const msg = `API Key ${providerCode} belum dikonfigurasi pada server.`;
    db.prepare(
      `UPDATE ai_providers SET last_test_status = 'ERROR', last_test_message = ?, last_tested_at = datetime('now') WHERE provider_code = ?`
    ).run(msg, providerCode);
    return { ok: false, latencyMs: Date.now() - start, message: msg };
  }

  try {
    if (providerCode === 'GEMINI') {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const providerRow = db
        .prepare('SELECT default_model_economy FROM ai_providers WHERE provider_code = ?')
        .get('GEMINI') as { default_model_economy: string } | undefined;
      const testModel = providerRow?.default_model_economy || 'gemini-4-hydrogen';
      const resp = await ai.models.generateContent({
        model: testModel,
        contents: 'Reply with OK in one word.',
      });
      const latencyMs = Date.now() - start;
      const text = (resp.text || '').trim();
      const message = `Koneksi Google Gemini berhasil (${testModel}, respons: "${text.slice(0, 30)}").`;
      db.prepare(
        `UPDATE ai_providers SET last_test_status = 'CONNECTED', last_test_message = ?, last_latency_ms = ?, last_tested_at = datetime('now') WHERE provider_code = 'GEMINI'`
      ).run(message, latencyMs);
      return { ok: true, latencyMs, message };
    } else if (providerCode === 'CLAUDE') {
      const providerRow = db
        .prepare('SELECT default_model_economy FROM ai_providers WHERE provider_code = ?')
        .get('CLAUDE') as { default_model_economy: string } | undefined;
      const testModel = providerRow?.default_model_economy || 'claude-3-5-haiku-latest';
      const response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        body: JSON.stringify({
          model: testModel,
          max_tokens: 16,
          messages: [{ role: 'user', content: 'Reply with OK in one word.' }],
        }),
        signal: AbortSignal.timeout(15000),
      });
      const latencyMs = Date.now() - start;
      if (!response.ok) {
        const errBody = await response.text();
        const message = `Claude API mengembalikan HTTP ${response.status}: ${getSafeErrorMessage(errBody)}`;
        db.prepare(
          `UPDATE ai_providers SET last_test_status = 'ERROR', last_test_message = ?, last_latency_ms = ?, last_tested_at = datetime('now') WHERE provider_code = 'CLAUDE'`
        ).run(message, latencyMs);
        return { ok: false, latencyMs, message };
      }
      const data = (await response.json()) as { content?: Array<{ text?: string }> };
      const text = (data.content?.[0]?.text || 'OK').trim();
      const message = `Koneksi Anthropic Claude berhasil (${testModel}, respons: "${text.slice(0, 30)}").`;
      db.prepare(
        `UPDATE ai_providers SET last_test_status = 'CONNECTED', last_test_message = ?, last_latency_ms = ?, last_tested_at = datetime('now') WHERE provider_code = 'CLAUDE'`
      ).run(message, latencyMs);
      return { ok: true, latencyMs, message };
    } else {
      const response = await fetch('https://api.openai.com/v1/models', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(12000),
      });
      const latencyMs = Date.now() - start;
      if (!response.ok) {
        const errBody = await response.text();
        const message = `OpenAI mengembalikan HTTP ${response.status}: ${getSafeErrorMessage(errBody)}`;
        db.prepare(
          `UPDATE ai_providers SET last_test_status = 'ERROR', last_test_message = ?, last_latency_ms = ?, last_tested_at = datetime('now') WHERE provider_code = 'OPENAI'`
        ).run(message, latencyMs);
        return { ok: false, latencyMs, message };
      }
      const data = (await response.json()) as { data?: Array<{ id: string }> };
      const ids = (data.data || [])
        .map((m) => m.id)
        .filter((id) => /^(gpt-4|gpt-5|o1|o3|o4)/.test(id))
        .slice(0, 20);
      const message = `Koneksi OpenAI berhasil (${ids.length} model chat kompatibel terdeteksi).`;
      db.prepare(
        `UPDATE ai_providers SET last_test_status = 'CONNECTED', last_test_message = ?, last_latency_ms = ?, last_tested_at = datetime('now') WHERE provider_code = 'OPENAI'`
      ).run(message, latencyMs);
      return { ok: true, latencyMs, message, detectedModels: ids };
    }
  } catch (err) {
    const latencyMs = Date.now() - start;
    const message = getSafeErrorMessage(err);
    db.prepare(
      `UPDATE ai_providers SET last_test_status = 'ERROR', last_test_message = ?, last_latency_ms = ?, last_tested_at = datetime('now') WHERE provider_code = ?`
    ).run(message, latencyMs, providerCode);
    createNotification({
      roleTarget: 'SUPERADMIN',
      type: 'AI_CONNECTION_ERROR',
      title: `Kegagalan Koneksi Provider ${providerCode}`,
      message,
    });
    return { ok: false, latencyMs, message };
  }
}

export async function autoDetectProviderModels(providerCode: ProviderCode): Promise<{
  ok: boolean;
  models: Array<{ model_id: string; tier: string; display_name: string }>;
  message: string;
}> {
  const db = getDb();
  const apiKey = resolveProviderApiKey(providerCode);
  if (!apiKey) {
    return { ok: false, models: [], message: `API Key ${providerCode} belum dikonfigurasi.` };
  }

  try {
    if (providerCode === 'OPENAI') {
      const response = await fetch('https://api.openai.com/v1/models', {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) {
        return { ok: false, models: [], message: `Gagal mengambil daftar model OpenAI (HTTP ${response.status}).` };
      }
      const data = (await response.json()) as { data?: Array<{ id: string }> };
      const candidates = (data.data || [])
        .map((m) => m.id)
        .filter((id) => /^(gpt-4o|gpt-4\.1|gpt-5|o1|o3|o4)/.test(id))
        .slice(0, 12);

      const upsert = db.prepare(`
        INSERT INTO ai_models (provider_code, model_id, tier, display_name, input_price_per_1m_usd, output_price_per_1m_usd, is_available, is_verified)
        VALUES ('OPENAI', ?, ?, ?, ?, ?, 1, 1)
        ON CONFLICT(provider_code, model_id) DO UPDATE SET is_available = 1, is_verified = 1
      `);
      for (const id of candidates) {
        const tier = id.includes('mini') || id.includes('nano') ? 'ECONOMY' : id.startsWith('o') ? 'DEEP' : 'STANDARD';
        const inPrice = tier === 'ECONOMY' ? 0.15 : tier === 'DEEP' ? 1.5 : 2.5;
        const outPrice = tier === 'ECONOMY' ? 0.6 : tier === 'DEEP' ? 6.0 : 10.0;
        upsert.run(id, tier, `${id} (Terdeteksi)`, inPrice, outPrice);
      }
      const saved = db
        .prepare("SELECT model_id, tier, display_name FROM ai_models WHERE provider_code = 'OPENAI' AND is_available = 1")
        .all() as Array<{ model_id: string; tier: string; display_name: string }>;
      return { ok: true, models: saved, message: `${candidates.length} model OpenAI berhasil dideteksi.` };
    } else if (providerCode === 'CLAUDE') {
      const response = await fetch('https://api.anthropic.com/v1/models', {
        headers: {
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(12000),
      });
      if (!response.ok) {
        return { ok: false, models: [], message: `Gagal mengambil daftar model Claude (HTTP ${response.status}).` };
      }
      const data = (await response.json()) as { data?: Array<{ id: string; display_name?: string }> };
      const candidates = (data.data || []).slice(0, 12);
      const upsert = db.prepare(`
        INSERT INTO ai_models (provider_code, model_id, tier, display_name, input_price_per_1m_usd, output_price_per_1m_usd, is_available, is_verified)
        VALUES ('CLAUDE', ?, ?, ?, ?, ?, 1, 1)
        ON CONFLICT(provider_code, model_id) DO UPDATE SET is_available = 1, is_verified = 1
      `);
      for (const m of candidates) {
        const tier = m.id.includes('haiku') ? 'ECONOMY' : m.id.includes('opus') || m.id.includes('sonnet-4') ? 'DEEP' : 'STANDARD';
        const inPrice = tier === 'ECONOMY' ? 0.8 : tier === 'DEEP' && m.id.includes('opus') ? 15.0 : 3.0;
        const outPrice = tier === 'ECONOMY' ? 4.0 : tier === 'DEEP' && m.id.includes('opus') ? 75.0 : 15.0;
        upsert.run(m.id, tier, m.display_name || m.id, inPrice, outPrice);
      }
      const saved = db
        .prepare("SELECT model_id, tier, display_name FROM ai_models WHERE provider_code = 'CLAUDE' AND is_available = 1")
        .all() as Array<{ model_id: string; tier: string; display_name: string }>;
      return { ok: true, models: saved, message: `${candidates.length} model Anthropic Claude berhasil dideteksi.` };
    } else {
      // Gemini validated model catalog verification via SDK models.list
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const pager = await ai.models.list();
      const detectedIds: string[] = [];
      const upsert = db.prepare(`
        INSERT INTO ai_models (provider_code, model_id, tier, display_name, input_price_per_1m_usd, output_price_per_1m_usd, is_available, is_verified)
        VALUES ('GEMINI', ?, ?, ?, ?, ?, 1, 1)
        ON CONFLICT(provider_code, model_id) DO UPDATE SET is_available = 1, is_verified = 1
      `);
      for await (const m of pager) {
        if (m.name) {
          const clean = m.name.replace(/^models\//, '');
          const isAllowedSeries = /^gemini-(2\.5|3|4)/.test(clean);
          const isNonTextOrDeprecated =
            /(image|tts|live|embedding|transcribe|translate|omni|lyria|genie|decision|1\.5|2\.0|^gemini-pro)/.test(
              clean
            );
          if (isAllowedSeries && !isNonTextOrDeprecated) {
            detectedIds.push(clean);
            const tier = clean.includes('lite')
              ? 'ECONOMY'
              : clean.includes('pro') || clean.includes('neon') || clean.includes('carbon')
              ? 'DEEP'
              : 'STANDARD';
            const inPrice = tier === 'ECONOMY' ? 0.075 : tier === 'DEEP' ? 1.25 : 0.15;
            const outPrice = tier === 'ECONOMY' ? 0.3 : tier === 'DEEP' ? 5.0 : 0.6;
            upsert.run(clean, tier, `${clean} (Terdeteksi)`, inPrice, outPrice);
          }
        }
        if (detectedIds.length >= 16) break;
      }
      const saved = db
        .prepare("SELECT model_id, tier, display_name FROM ai_models WHERE provider_code = 'GEMINI' AND is_available = 1")
        .all() as Array<{ model_id: string; tier: string; display_name: string }>;
      return {
        ok: true,
        models: saved,
        message: `Katalog model Gemini tervalidasi (${detectedIds.length > 0 ? detectedIds.join(', ') : saved.map((s) => s.model_id).join(', ')}).`,
      };
    }
  } catch (err) {
    return { ok: false, models: [], message: getSafeErrorMessage(err) };
  }
}

async function callGeminiStructured(params: {
  apiKey: string;
  modelId: string;
  systemInstruction: string;
  prompt: string;
  maxOutputTokens: number;
}): Promise<{ payload: StructuredAiPayload; inputTokens: number; outputTokens: number }> {
  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const response = await ai.models.generateContent({
    model: params.modelId,
    contents: params.prompt,
    config: {
      systemInstruction: params.systemInstruction,
      maxOutputTokens: params.maxOutputTokens,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          summary: { type: Type.STRING },
          facts: { type: Type.ARRAY, items: { type: Type.STRING } },
          allegations: { type: Type.ARRAY, items: { type: Type.STRING } },
          patterns: { type: Type.ARRAY, items: { type: Type.STRING } },
          risks: { type: Type.ARRAY, items: { type: Type.STRING } },
          recommendations: { type: Type.ARRAY, items: { type: Type.STRING } },
          referencedTickets: { type: Type.ARRAY, items: { type: Type.STRING } },
          suggestedCategory: { type: Type.STRING },
          suggestedUrgency: { type: Type.STRING },
          suggestedRecipient: { type: Type.STRING },
          duplicateCandidates: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: ['summary', 'facts', 'allegations', 'patterns', 'risks', 'recommendations', 'referencedTickets'],
      },
    },
  });

  const text = (response.text || '{}').trim();
  const parsed = JSON.parse(text) as StructuredAiPayload;
  const usage = response.usageMetadata;
  const inputTokens = usage?.promptTokenCount ?? Math.ceil(params.prompt.length / 4);
  const outputTokens = usage?.candidatesTokenCount ?? Math.ceil(text.length / 4);

  return {
    payload: {
      summary: parsed.summary || '',
      facts: Array.isArray(parsed.facts) ? parsed.facts : [],
      allegations: Array.isArray(parsed.allegations) ? parsed.allegations : [],
      patterns: Array.isArray(parsed.patterns) ? parsed.patterns : [],
      risks: Array.isArray(parsed.risks) ? parsed.risks : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
      referencedTickets: Array.isArray(parsed.referencedTickets) ? parsed.referencedTickets : [],
      suggestedCategory: parsed.suggestedCategory,
      suggestedUrgency: parsed.suggestedUrgency,
      suggestedRecipient: parsed.suggestedRecipient,
      duplicateCandidates: Array.isArray(parsed.duplicateCandidates) ? parsed.duplicateCandidates : [],
    },
    inputTokens,
    outputTokens,
  };
}

async function callOpenAiStructured(params: {
  apiKey: string;
  modelId: string;
  systemInstruction: string;
  prompt: string;
  maxOutputTokens: number;
}): Promise<{ payload: StructuredAiPayload; inputTokens: number; outputTokens: number }> {
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${params.apiKey}`,
    },
    body: JSON.stringify({
      model: params.modelId,
      response_format: { type: 'json_object' },
      max_completion_tokens: params.maxOutputTokens,
      messages: [
        { role: 'system', content: params.systemInstruction },
        { role: 'user', content: params.prompt },
      ],
    }),
    signal: AbortSignal.timeout(30000),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`OpenAI HTTP ${response.status}: ${getSafeErrorMessage(errText)}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const content = data.choices?.[0]?.message?.content || '{}';
  const parsed = JSON.parse(content) as StructuredAiPayload;

  return {
    payload: {
      summary: parsed.summary || '',
      facts: Array.isArray(parsed.facts) ? parsed.facts : [],
      allegations: Array.isArray(parsed.allegations) ? parsed.allegations : [],
      patterns: Array.isArray(parsed.patterns) ? parsed.patterns : [],
      risks: Array.isArray(parsed.risks) ? parsed.risks : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
      referencedTickets: Array.isArray(parsed.referencedTickets) ? parsed.referencedTickets : [],
      suggestedCategory: parsed.suggestedCategory,
      suggestedUrgency: parsed.suggestedUrgency,
      suggestedRecipient: parsed.suggestedRecipient,
      duplicateCandidates: Array.isArray(parsed.duplicateCandidates) ? parsed.duplicateCandidates : [],
    },
    inputTokens: data.usage?.prompt_tokens ?? Math.ceil(params.prompt.length / 4),
    outputTokens: data.usage?.completion_tokens ?? Math.ceil(content.length / 4),
  };
}

async function callClaudeStructured(params: {
  apiKey: string;
  modelId: string;
  systemInstruction: string;
  prompt: string;
  maxOutputTokens: number;
}): Promise<{ payload: StructuredAiPayload; inputTokens: number; outputTokens: number }> {
  const jsonSchemaInstruction = `${params.systemInstruction}

FORMAT KELUARAN WAJIB (KEMBALIKAN HANYA JSON VALID TANPA TEKS LAIN ATAU MARKDOWN CODE BLOCK):
{
  "summary": "string",
  "facts": ["string"],
  "allegations": ["string"],
  "patterns": ["string"],
  "risks": ["string"],
  "recommendations": ["string"],
  "referencedTickets": ["string"],
  "suggestedCategory": "string (opsional)",
  "suggestedUrgency": "string (opsional)",
  "suggestedRecipient": "string (opsional)",
  "duplicateCandidates": ["string (opsional)"]
}`;

  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': params.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: params.modelId,
      max_tokens: params.maxOutputTokens,
      system: jsonSchemaInstruction,
      messages: [{ role: 'user', content: params.prompt }],
    }),
    signal: AbortSignal.timeout(35000),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Claude API HTTP ${response.status}: ${getSafeErrorMessage(errText)}`);
  }

  const data = (await response.json()) as {
    content?: Array<{ type?: string; text?: string }>;
    usage?: { input_tokens?: number; output_tokens?: number };
  };
  const rawText = (data.content?.find((c) => c.type === 'text')?.text || '{}').trim();
  const cleanJson = rawText
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const parsed = JSON.parse(cleanJson) as StructuredAiPayload;

  return {
    payload: {
      summary: parsed.summary || '',
      facts: Array.isArray(parsed.facts) ? parsed.facts : [],
      allegations: Array.isArray(parsed.allegations) ? parsed.allegations : [],
      patterns: Array.isArray(parsed.patterns) ? parsed.patterns : [],
      risks: Array.isArray(parsed.risks) ? parsed.risks : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
      referencedTickets: Array.isArray(parsed.referencedTickets) ? parsed.referencedTickets : [],
      suggestedCategory: parsed.suggestedCategory,
      suggestedUrgency: parsed.suggestedUrgency,
      suggestedRecipient: parsed.suggestedRecipient,
      duplicateCandidates: Array.isArray(parsed.duplicateCandidates) ? parsed.duplicateCandidates : [],
    },
    inputTokens: data.usage?.input_tokens ?? Math.ceil(params.prompt.length / 4),
    outputTokens: data.usage?.output_tokens ?? Math.ceil(cleanJson.length / 4),
  };
}

const STANDARD_AI_SYSTEM_PROMPT = `Anda adalah Analis Tata Kelola & Manajemen Risiko ALTRATEX VOICE untuk Altratex Group.
ATURAN WAJIB STANDAR ANALISIS AI:
1. Pisahkan secara tegas antara:
   - facts: Fakta objektif yang tercatat di laporan/data.
   - allegations: Dugaan, klaim, atau tuduhan pelapor yang belum terverifikasi investigasi.
   - patterns: Pola masalah yang terlihat.
   - risks: Risiko operasional, keuangan, kepatuhan, atau SDM yang terindikasi.
   - recommendations: Rekomendasi tindak lanjut konstruktif untuk manajemen.
   - referencedTickets: Nomor tiket spesifik (format ATV-...) yang menjadi dasar temuan.
2. DILARANG menyimpulkan seseorang bersalah hanya berdasarkan laporan. Gunakan bahasa objektif seperti "dilaporkan adanya dugaan...".
3. Jaga kerahasiaan mutlak: jangan pernah menyebut atau menebak identitas pelapor anonim.
4. Selalu kembalikan JSON valid dalam Bahasa Indonesia yang profesional, ringkas, dan dapat ditelusuri.`;

export async function executeAiAnalysis(params: {
  analysisType: 'AI1_INTAKE' | 'AI2_RECURRING' | 'AI3_STRATEGIC';
  featureKey?: AiFeatureKey;
  tier: ModelTier;
  prompt: string;
  reportId?: number | null;
  userId?: number | null;
  rawQuestion?: string | null;
  companyFilterJson?: string | null;
  preferredProvider?: ProviderCode;
}): Promise<{
  ok: boolean;
  resultId?: number;
  providerUsed?: ProviderCode;
  modelUsed?: string;
  fallbackUsed?: boolean;
  tokenUsage?: { inputTokens: number; outputTokens: number; totalTokens: number; costUsd: number; costIdr: number };
  payload?: StructuredAiPayload;
  error?: string;
}> {
  const db = getDb();
  const budget = db.prepare('SELECT * FROM ai_budgets WHERE id = 1').get() as unknown as BudgetRow;

  const featureKey: AiFeatureKey = params.featureKey || params.analysisType;
  const maxAllowedChars = Math.min(
    budget.max_input_chars || 24000,
    Math.max(400, (budget.max_input_tokens || 6000) * 4)
  );
  const trimmedPrompt = params.prompt.slice(0, maxAllowedChars);
  const estimatedInputTokens = Math.ceil((trimmedPrompt.length + STANDARD_AI_SYSTEM_PROMPT.length) / 4);

  const limitCheck = checkBudgetAndRateLimits(budget, params.userId, featureKey, estimatedInputTokens);
  if (!limitCheck.allowed) {
    return { ok: false, error: limitCheck.reason };
  }

  const effectiveMaxOutputTokens = limitCheck.effectiveMaxOutputTokens ?? budget.max_output_tokens;

  const providers = db.prepare('SELECT * FROM ai_providers').all() as unknown as ProviderRow[];
  const primaryCode: ProviderCode = params.preferredProvider || budget.primary_provider;
  const primaryRow = providers.find((p) => p.provider_code === primaryCode);
  const otherEnabledRows = providers.filter((p) => p.provider_code !== primaryCode && p.is_enabled);

  const attemptOrder: Array<{ row: ProviderRow; isFallback: boolean }> = [];
  if (primaryRow && primaryRow.is_enabled) {
    attemptOrder.push({ row: primaryRow, isFallback: false });
  }
  if (budget.fallback_enabled && otherEnabledRows.length > 0) {
    const fallbackWithKey = otherEnabledRows.find((r) => Boolean(resolveProviderApiKey(r.provider_code))) || otherEnabledRows[0];
    if (fallbackWithKey) {
      attemptOrder.push({ row: fallbackWithKey, isFallback: attemptOrder.length > 0 });
    }
  }

  if (attemptOrder.length === 0) {
    return {
      ok: false,
      error: 'Tidak ada provider AI yang aktif saat ini. Aktifkan Claude AI, Google Gemini, atau OpenAI di AI Integration Center.',
    };
  }

  let lastError = 'Pemanggilan AI gagal.';

  for (const attempt of attemptOrder) {
    const providerCode = attempt.row.provider_code;
    const apiKey = resolveProviderApiKey(providerCode);
    if (!apiKey) {
      lastError = `API Key ${providerCode} belum tersedia.`;
      continue;
    }

    let modelId =
      params.tier === 'ECONOMY'
        ? attempt.row.default_model_economy
        : params.tier === 'DEEP'
        ? attempt.row.default_model_deep
        : attempt.row.default_model_standard;

    const start = Date.now();
    try {
      let result: { payload: StructuredAiPayload; inputTokens: number; outputTokens: number } | undefined;
      if (providerCode === 'GEMINI') {
        const candidateModels = Array.from(
          new Set(
            [
              modelId,
              attempt.row.default_model_standard,
              attempt.row.default_model_economy,
              'gemini-3.1-flash-lite',
              'gemini-2.5-flash',
            ].filter(Boolean)
          )
        );
        let geminiErr: unknown;
        for (let idx = 0; idx < candidateModels.length; idx++) {
          const candidate = candidateModels[idx];
          try {
            modelId = candidate;
            result = await callGeminiStructured({
              apiKey,
              modelId: candidate,
              systemInstruction: STANDARD_AI_SYSTEM_PROMPT,
              prompt: trimmedPrompt,
              maxOutputTokens: effectiveMaxOutputTokens,
            });
            break;
          } catch (err) {
            geminiErr = err;
            const msg = getSafeErrorMessage(err);
            const isModelUnavailable =
              msg.toLowerCase().includes('not found') || msg.toLowerCase().includes('unsupported');
            if (!isRetryableProviderError(msg) && !isModelUnavailable) {
              throw err;
            }
            if (idx < candidateModels.length - 1) {
              await new Promise((r) => setTimeout(r, 500));
            }
          }
        }
        if (!result) {
          throw geminiErr;
        }
      } else {
        result =
          providerCode === 'CLAUDE'
            ? await callClaudeStructured({
                apiKey,
                modelId,
                systemInstruction: STANDARD_AI_SYSTEM_PROMPT,
                prompt: trimmedPrompt,
                maxOutputTokens: effectiveMaxOutputTokens,
              })
            : await callOpenAiStructured({
                apiKey,
                modelId,
                systemInstruction: STANDARD_AI_SYSTEM_PROMPT,
                prompt: trimmedPrompt,
                maxOutputTokens: effectiveMaxOutputTokens,
              });
      }

      const latencyMs = Date.now() - start;
      const pricing = getModelPricing(providerCode, modelId);
      const costUsd =
        (result.inputTokens / 1_000_000) * pricing.inUsd +
        (result.outputTokens / 1_000_000) * pricing.outUsd;
      const costIdr = costUsd * budget.usd_to_idr_rate;
      const totalTokens = result.inputTokens + result.outputTokens;

      if (budget.stop_on_budget_exceeded && costIdr > budget.max_cost_per_process_idr) {
        // Log high-cost call warning but store result since call completed
        createNotification({
          roleTarget: 'SUPERADMIN',
          type: 'AI_BUDGET_ALERT',
          title: 'Biaya Proses AI Melebihi Batas Per Proses',
          message: `Proses ${params.analysisType} memakan estimasi Rp ${Math.round(costIdr).toLocaleString('id-ID')}.`,
        });
      }

      db.prepare(
        `
        INSERT INTO ai_usage_logs (
          provider_code, model_id, analysis_type, report_id, user_id,
          input_tokens, output_tokens, total_tokens, estimated_cost_usd, estimated_cost_idr,
          latency_ms, status, fallback_used
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SUCCESS', ?)
      `
      ).run(
        providerCode,
        modelId,
        params.analysisType,
        params.reportId ?? null,
        params.userId ?? null,
        result.inputTokens,
        result.outputTokens,
        totalTokens,
        costUsd,
        costIdr,
        latencyMs,
        attempt.isFallback ? 1 : 0
      );

      const ins = db
        .prepare(
          `
          INSERT INTO ai_analysis_results (
            report_id, analysis_type, provider_code, model_id,
            facts_json, allegations_json, patterns_json, risks_json, recommendations_json,
            referenced_tickets_json, suggested_category, suggested_urgency, suggested_recipient,
            duplicate_candidates_json, summary, raw_question, company_filter_json, created_by_user_id
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `
        )
        .run(
          params.reportId ?? null,
          params.analysisType,
          providerCode,
          modelId,
          JSON.stringify(result.payload.facts || []),
          JSON.stringify(result.payload.allegations || []),
          JSON.stringify(result.payload.patterns || []),
          JSON.stringify(result.payload.risks || []),
          JSON.stringify(result.payload.recommendations || []),
          JSON.stringify(result.payload.referencedTickets || []),
          result.payload.suggestedCategory ?? null,
          result.payload.suggestedUrgency ?? null,
          result.payload.suggestedRecipient ?? null,
          JSON.stringify(result.payload.duplicateCandidates || []),
          result.payload.summary || '',
          params.rawQuestion ?? null,
          params.companyFilterJson ?? null,
          params.userId ?? null
        );

      recordAuditLog({
        userId: params.userId ?? null,
        action: 'AI_ANALYSIS_EXECUTED',
        objectType: 'ai_analysis_results',
        objectId: Number(ins.lastInsertRowid),
        metadata: {
          analysisType: params.analysisType,
          providerCode,
          modelId,
          totalTokens,
          fallbackUsed: attempt.isFallback,
        },
      });

      maybeEmitBudgetAlert(budget);

      return {
        ok: true,
        resultId: Number(ins.lastInsertRowid),
        providerUsed: providerCode,
        modelUsed: modelId,
        fallbackUsed: attempt.isFallback,
        tokenUsage: {
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          totalTokens,
          costUsd,
          costIdr,
        },
        payload: result.payload,
      };
    } catch (err) {
      const latencyMs = Date.now() - start;
      lastError = getSafeErrorMessage(err);
      db.prepare(
        `
        INSERT INTO ai_usage_logs (
          provider_code, model_id, analysis_type, report_id, user_id,
          input_tokens, output_tokens, total_tokens, estimated_cost_usd, estimated_cost_idr,
          latency_ms, status, error_message, fallback_used
        ) VALUES (?, ?, ?, ?, ?, 0, 0, 0, 0, 0, ?, 'ERROR', ?, ?)
      `
      ).run(
        providerCode,
        modelId,
        params.analysisType,
        params.reportId ?? null,
        params.userId ?? null,
        latencyMs,
        lastError,
        attempt.isFallback ? 1 : 0
      );
    }
  }

  createNotification({
    roleTarget: 'SUPERADMIN',
    type: 'AI_CONNECTION_ERROR',
    title: 'Proses AI Gagal Setelah Evaluasi Fallback',
    message: lastError,
    reportId: params.reportId ?? null,
  });

  return { ok: false, error: lastError };
}

export async function analyzeIncomingReportAI1(reportId: number): Promise<void> {
  const db = getDb();
  const existing = db
    .prepare("SELECT id FROM ai_analysis_results WHERE report_id = ? AND analysis_type = 'AI1_INTAKE'")
    .get(reportId) as { id: number } | undefined;
  if (existing) return;

  const report = db
    .prepare(
      `
      SELECT r.id, r.ticket_number, r.title, r.description, r.category, r.urgency,
             c.name AS target_company_name, d.name AS department_name
      FROM reports r
      JOIN companies c ON c.id = r.target_company_id
      LEFT JOIN departments d ON d.id = r.department_id
      WHERE r.id = ?
    `
    )
    .get(reportId) as
    | {
        id: number;
        ticket_number: string;
        title: string;
        description: string;
        category: string;
        urgency: string;
        target_company_name: string;
        department_name: string | null;
      }
    | undefined;
  if (!report) return;

  const ownerOnly = isOwnerLevelReport(reportId);
  const recentSimilar = db
    .prepare(
      `
      SELECT r2.ticket_number, r2.title, r2.category, r2.status, r2.created_at
      FROM reports r2
      WHERE r2.id != ?
        AND r2.target_company_id = (SELECT target_company_id FROM reports WHERE id = ?)
        ${ownerOnly ? '' : `AND ${NOT_OWNER_RECIPIENT_SQL('r2')}`}
      ORDER BY r2.created_at DESC LIMIT 12
    `
    )
    .all(reportId, reportId) as Array<{
    ticket_number: string;
    title: string;
    category: string;
    status: string;
    created_at: string;
  }>;

  const prompt = `Lakukan AI 1 (Analisis Otomatis Laporan Masuk) untuk laporan berikut:
Nomor Tiket: ${report.ticket_number}
Perusahaan Terlapor: ${report.target_company_name}
Departemen: ${report.department_name || 'Umum'}
Kategori Dipilih Pelapor: ${report.category} (Kategori valid: ${REPORT_CATEGORIES.join(', ')})
Urgensi Dipilih Pelapor: ${report.urgency} (Urgensi valid: ${REPORT_URGENCIES.join(', ')})
Judul: ${report.title}
Uraian: ${report.description}

Daftar 12 laporan terbaru pada perusahaan yang sama (untuk deteksi indikasi duplikat):
${recentSimilar.map((r) => `- ${r.ticket_number} | ${r.category} | ${r.status} | ${r.title}`).join('\n') || 'Belum ada laporan pembanding.'}

Isi field:
- suggestedCategory (pilih 1 dari kategori valid)
- suggestedUrgency (pilih 1 dari urgensi valid)
- suggestedRecipient (misal: Manager / Admin / Owner / Departemen terkait)
- duplicateCandidates (daftar nomor tiket yang mirip jika ada)
- referencedTickets (sertakan "${report.ticket_number}" dan tiket mirip jika ada).`;

  await executeAiAnalysis({
    analysisType: 'AI1_INTAKE',
    tier: 'ECONOMY',
    prompt,
    reportId,
  });
}

export async function runRecurringAnalysisAI2(params: {
  actor?: AuthUser;
  companyIds?: number[];
  userId?: number | null;
  preferredProvider?: ProviderCode;
}) {
  const db = getDb();
  const conditions: string[] = ['1=1'];
  const queryParams: Array<string | number> = [];

  if (params.actor) {
    const scope = buildRoleReportScope(params.actor, 'r');
    conditions.push(...scope.conditions);
    queryParams.push(...scope.params);
  }

  if (params.companyIds && params.companyIds.length > 0) {
    conditions.push(`r.target_company_id IN (${params.companyIds.map(() => '?').join(',')})`);
    queryParams.push(...params.companyIds);
  }
  const where = conditions.join(' AND ');

  const reports = db
    .prepare(
      `
      SELECT r.ticket_number, r.title, r.category, r.urgency, r.status, r.is_overdue, r.is_recurring,
             c.name AS company_name, d.name AS department_name, r.created_at,
             (SELECT COUNT(*) FROM report_ratings rr WHERE rr.report_id = r.id AND rr.reopen_requested = 1) AS reopen_count
      FROM reports r
      JOIN companies c ON c.id = r.target_company_id
      LEFT JOIN departments d ON d.id = r.department_id
      WHERE ${where}
      ORDER BY r.created_at DESC LIMIT 80
    `
    )
    .all(...queryParams) as Array<{
    ticket_number: string;
    title: string;
    category: string;
    urgency: string;
    status: string;
    is_overdue: number;
    is_recurring: number;
    company_name: string;
    department_name: string | null;
    created_at: string;
    reopen_count: number;
  }>;

  if (reports.length === 0) {
    return { ok: false, error: 'Belum ada data laporan pada cakupan filter untuk dianalisis.' };
  }

  const prompt = `Jalankan AI 2 (Analisis Masalah Berulang & Tren Risiko Lintas Unit).
Data ringkas ${reports.length} laporan terbaru (identitas pelapor dihilangkan):
${reports
  .map(
    (r) =>
      `${r.ticket_number} | ${r.company_name} | ${r.department_name || '-'} | ${r.category} | ${r.urgency} | ${r.status} | Overdue:${r.is_overdue} | Reopen:${r.reopen_count} | ${r.title}`
  )
  .join('\n')}

Identifikasi:
1. Keluhan yang berulang pada satu perusahaan atau departemen.
2. Pola masalah serupa lintas perusahaan.
3. Laporan yang dibuka kembali setelah ditutup.
4. Tren peningkatan atau penurunan risiko.
Sertakan nomor tiket ATV-... pada referencedTickets.`;

  return executeAiAnalysis({
    analysisType: 'AI2_RECURRING',
    tier: 'STANDARD',
    prompt,
    userId: params.userId ?? null,
    companyFilterJson: params.companyIds ? JSON.stringify(params.companyIds) : null,
    preferredProvider: params.preferredProvider,
  });
}

export async function runStrategicOwnerAnalysisAI3(params: {
  actor?: AuthUser;
  question: string;
  companyIds?: number[];
  dateFrom?: string;
  dateTo?: string;
  userId: number;
  preferredProvider?: ProviderCode;
}) {
  const db = getDb();
  const conditions: string[] = ['1=1'];
  const args: Array<string | number> = [];

  if (params.actor) {
    const scope = buildRoleReportScope(params.actor, 'r');
    conditions.push(...scope.conditions);
    args.push(...scope.params);
  }

  if (params.companyIds && params.companyIds.length > 0) {
    conditions.push(`r.target_company_id IN (${params.companyIds.map(() => '?').join(',')})`);
    args.push(...params.companyIds);
  }
  if (params.dateFrom) {
    conditions.push('date(r.created_at) >= date(?)');
    args.push(params.dateFrom);
  }
  if (params.dateTo) {
    conditions.push('date(r.created_at) <= date(?)');
    args.push(params.dateTo);
  }

  const reports = db
    .prepare(
      `
      SELECT r.ticket_number, r.title, substr(r.description, 1, 240) AS excerpt, r.category, r.urgency, r.status,
             r.is_overdue, r.is_recurring, c.name AS company_name, d.name AS department_name, r.created_at,
             inv.findings AS investigation_findings
      FROM reports r
      JOIN companies c ON c.id = r.target_company_id
      LEFT JOIN departments d ON d.id = r.department_id
      LEFT JOIN investigations inv ON inv.report_id = r.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY r.created_at DESC LIMIT 100
    `
    )
    .all(...args) as Array<{
    ticket_number: string;
    title: string;
    excerpt: string;
    category: string;
    urgency: string;
    status: string;
    is_overdue: number;
    is_recurring: number;
    company_name: string;
    department_name: string | null;
    created_at: string;
    investigation_findings: string | null;
  }>;

  if (reports.length === 0) {
    return {
      ok: false,
      error: 'Tidak ada data laporan yang sesuai dengan filter perusahaan/periode yang dipilih.',
    };
  }

  const prompt = `Pertanyaan Strategis Eksekutif (AI 3): "${params.question}"

Data terverifikasi dari ${reports.length} laporan sesuai cakupan filter perusahaan dan periode (tanpa identitas pelapor anonim):
${reports
  .map(
    (r) =>
      `[${r.ticket_number}] ${r.company_name} / ${r.department_name || 'Umum'} | ${r.category} | ${r.urgency} | Status: ${r.status} | Overdue: ${r.is_overdue} | Judul: ${r.title} | Ringkasan: ${r.excerpt}${r.investigation_findings ? ` | Temuan Investigasi: ${r.investigation_findings.slice(0, 140)}` : ''}`
  )
  .join('\n')}

Jawab pertanyaan Owner secara strategis, pisahkan Fakta Laporan vs Dugaan Pelapor vs Pola vs Risiko vs Rekomendasi Manajerial, dan sertakan nomor tiket ATV-... yang relevan pada referencedTickets.`;

  return executeAiAnalysis({
    analysisType: 'AI3_STRATEGIC',
    tier: 'DEEP',
    prompt,
    userId: params.userId,
    rawQuestion: params.question,
    companyFilterJson: params.companyIds ? JSON.stringify(params.companyIds) : null,
    preferredProvider: params.preferredProvider,
  });
}
