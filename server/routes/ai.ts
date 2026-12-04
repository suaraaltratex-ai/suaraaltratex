import { Router } from 'express';
import { getDb } from '../db.ts';
import { type AccessibleReportShape, buildRoleReportScope, canActorAccessReport } from '../reportAccess.ts';
import {
  type AuthenticatedRequest,
  encryptSensitive,
  maskSecret,
  recordAuditLog,
  requireAuth,
  requirePermission,
  requireRole,
  sanitizeText,
} from '../security.ts';
import {
  autoDetectProviderModels,
  executeAiAnalysis,
  getAiUsageSummary,
  type ProviderCode,
  runRecurringAnalysisAI2,
  runStrategicOwnerAnalysisAI3,
  testProviderConnection,
} from '../services/aiGateway.ts';

const router = Router();

// AI Integration Center (Superadmin Only)
router.get('/center', requireAuth, requireRole('SUPERADMIN'), (_req, res) => {
  const db = getDb();
  const providersRaw = db.prepare('SELECT * FROM ai_providers ORDER BY id ASC').all() as Array<{
    id: number;
    provider_code: string;
    display_name: string;
    is_enabled: number;
    is_primary: number;
    api_key_enc: string | null;
    api_key_mask: string | null;
    default_model_economy: string;
    default_model_standard: string;
    default_model_deep: string;
    last_test_status: string;
    last_test_message: string | null;
    last_latency_ms: number | null;
    last_tested_at: string | null;
    updated_at: string;
  }>;

  // Never send api_key_enc or raw key to frontend
  const providers = providersRaw.map((p) => ({
    id: p.id,
    provider_code: p.provider_code,
    display_name: p.display_name,
    is_enabled: Boolean(p.is_enabled),
    is_primary: Boolean(p.is_primary),
    hasApiKey:
      Boolean(p.api_key_enc) ||
      (p.provider_code === 'GEMINI' &&
        Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY')) ||
      (p.provider_code === 'CLAUDE' &&
        Boolean(
          (process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY !== 'MY_ANTHROPIC_API_KEY') ||
            (process.env.CLAUDE_API_KEY && process.env.CLAUDE_API_KEY !== 'MY_CLAUDE_API_KEY')
        )) ||
      (p.provider_code === 'OPENAI' &&
        Boolean(process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY !== 'MY_OPENAI_API_KEY')),
    api_key_mask: p.api_key_mask,
    default_model_economy: p.default_model_economy,
    default_model_standard: p.default_model_standard,
    default_model_deep: p.default_model_deep,
    last_test_status: p.last_test_status,
    last_test_message: p.last_test_message,
    last_latency_ms: p.last_latency_ms,
    last_tested_at: p.last_tested_at,
    updated_at: p.updated_at,
  }));

  const models = db.prepare('SELECT * FROM ai_models ORDER BY provider_code ASC, tier ASC').all();
  const usageSummary = getAiUsageSummary();
  const usageLogs = db
    .prepare(
      `
      SELECT l.*, u.name AS user_name
      FROM ai_usage_logs l
      LEFT JOIN users u ON u.id = l.user_id
      ORDER BY l.created_at DESC LIMIT 80
    `
    )
    .all();

  res.json({ providers, models, usageSummary, usageLogs });
});

router.put('/center/master', requireAuth, requireRole('SUPERADMIN'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const b = req.body || {};

  const rawPrimary = sanitizeText(b.primary_provider, 20).toUpperCase();
  const primaryProvider: ProviderCode =
    rawPrimary === 'OPENAI' ? 'OPENAI' : rawPrimary === 'CLAUDE' ? 'CLAUDE' : 'GEMINI';
  db.prepare(
    `
    UPDATE ai_budgets SET
      master_ai_enabled = COALESCE(?, master_ai_enabled),
      primary_provider = ?,
      fallback_enabled = COALESCE(?, fallback_enabled),
      daily_token_limit = COALESCE(?, daily_token_limit),
      monthly_token_limit = COALESCE(?, monthly_token_limit),
      monthly_budget_idr = COALESCE(?, monthly_budget_idr),
      max_cost_per_process_idr = COALESCE(?, max_cost_per_process_idr),
      max_input_chars = COALESCE(?, max_input_chars),
      max_input_tokens = COALESCE(?, max_input_tokens),
      max_output_tokens = COALESCE(?, max_output_tokens),
      max_total_tokens_per_process = COALESCE(?, max_total_tokens_per_process),
      per_user_daily_token_limit = COALESCE(?, per_user_daily_token_limit),
      rate_limit_per_minute = COALESCE(?, rate_limit_per_minute),
      usd_to_idr_rate = COALESCE(?, usd_to_idr_rate),
      alert_threshold_pct = COALESCE(?, alert_threshold_pct),
      stop_on_budget_exceeded = COALESCE(?, stop_on_budget_exceeded),
      enforce_token_limits = COALESCE(?, enforce_token_limits),
      allow_ai1_intake = COALESCE(?, allow_ai1_intake),
      allow_ai2_recurring = COALESCE(?, allow_ai2_recurring),
      allow_ai3_strategic = COALESCE(?, allow_ai3_strategic),
      allow_export_ai = COALESCE(?, allow_export_ai),
      updated_at = datetime('now')
    WHERE id = 1
  `
  ).run(
    typeof b.master_ai_enabled === 'boolean' ? (b.master_ai_enabled ? 1 : 0) : null,
    primaryProvider,
    typeof b.fallback_enabled === 'boolean' ? (b.fallback_enabled ? 1 : 0) : null,
    Number.isFinite(Number(b.daily_token_limit)) ? Math.max(0, Number(b.daily_token_limit)) : null,
    Number.isFinite(Number(b.monthly_token_limit)) ? Math.max(0, Number(b.monthly_token_limit)) : null,
    Number.isFinite(Number(b.monthly_budget_idr)) ? Math.max(0, Number(b.monthly_budget_idr)) : null,
    Number.isFinite(Number(b.max_cost_per_process_idr)) ? Math.max(0, Number(b.max_cost_per_process_idr)) : null,
    Number.isFinite(Number(b.max_input_chars)) ? Math.max(500, Number(b.max_input_chars)) : null,
    Number.isFinite(Number(b.max_input_tokens)) ? Math.max(200, Number(b.max_input_tokens)) : null,
    Number.isFinite(Number(b.max_output_tokens)) ? Math.max(128, Number(b.max_output_tokens)) : null,
    Number.isFinite(Number(b.max_total_tokens_per_process)) ? Math.max(300, Number(b.max_total_tokens_per_process)) : null,
    Number.isFinite(Number(b.per_user_daily_token_limit)) ? Math.max(0, Number(b.per_user_daily_token_limit)) : null,
    Number.isFinite(Number(b.rate_limit_per_minute)) ? Math.max(1, Number(b.rate_limit_per_minute)) : null,
    Number.isFinite(Number(b.usd_to_idr_rate)) ? Math.max(1, Number(b.usd_to_idr_rate)) : null,
    Number.isFinite(Number(b.alert_threshold_pct)) ? Math.min(100, Math.max(10, Number(b.alert_threshold_pct))) : null,
    typeof b.stop_on_budget_exceeded === 'boolean' ? (b.stop_on_budget_exceeded ? 1 : 0) : null,
    typeof b.enforce_token_limits === 'boolean' ? (b.enforce_token_limits ? 1 : 0) : null,
    typeof b.allow_ai1_intake === 'boolean' ? (b.allow_ai1_intake ? 1 : 0) : null,
    typeof b.allow_ai2_recurring === 'boolean' ? (b.allow_ai2_recurring ? 1 : 0) : null,
    typeof b.allow_ai3_strategic === 'boolean' ? (b.allow_ai3_strategic ? 1 : 0) : null,
    typeof b.allow_export_ai === 'boolean' ? (b.allow_export_ai ? 1 : 0) : null
  );

  db.prepare("UPDATE ai_providers SET is_primary = CASE WHEN provider_code = ? THEN 1 ELSE 0 END").run(
    primaryProvider
  );

  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: 'AI_MASTER_CONFIG_UPDATED',
    objectType: 'ai_budgets',
    objectId: 1,
    metadata: {
      masterAiEnabled: b.master_ai_enabled,
      primaryProvider,
      fallbackEnabled: b.fallback_enabled,
      enforceTokenLimits: b.enforce_token_limits,
      dailyTokenLimit: b.daily_token_limit,
      monthlyTokenLimit: b.monthly_token_limit,
      perUserDailyTokenLimit: b.per_user_daily_token_limit,
    },
    ipAddress: req.ip,
  });

  res.json({ usageSummary: getAiUsageSummary(req.authUser!.id) });
});

router.put('/center/providers/:code', requireAuth, requireRole('SUPERADMIN'), (req: AuthenticatedRequest, res) => {
  const code = sanitizeText(req.params.code, 20).toUpperCase() as ProviderCode;
  if (code !== 'GEMINI' && code !== 'OPENAI' && code !== 'CLAUDE') {
    res.status(400).json({ error: 'Provider AI tidak dikenal.' });
    return;
  }

  const db = getDb();
  const isEnabled = typeof req.body?.is_enabled === 'boolean' ? (req.body.is_enabled ? 1 : 0) : undefined;
  const apiKeyRaw = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
  const clearKey = Boolean(req.body?.clearApiKey);
  const modelEconomy = sanitizeText(req.body?.default_model_economy, 100);
  const modelStandard = sanitizeText(req.body?.default_model_standard, 100);
  const modelDeep = sanitizeText(req.body?.default_model_deep, 100);

  if (isEnabled !== undefined) {
    db.prepare("UPDATE ai_providers SET is_enabled = ?, updated_at = datetime('now') WHERE provider_code = ?").run(
      isEnabled,
      code
    );
  }
  if (clearKey) {
    db.prepare(
      "UPDATE ai_providers SET api_key_enc = NULL, api_key_mask = NULL, last_test_status = 'UNCONFIGURED', updated_at = datetime('now') WHERE provider_code = ?"
    ).run(code);
  } else if (apiKeyRaw) {
    const enc = encryptSensitive(apiKeyRaw);
    const mask = maskSecret(apiKeyRaw);
    db.prepare(
      "UPDATE ai_providers SET api_key_enc = ?, api_key_mask = ?, updated_at = datetime('now') WHERE provider_code = ?"
    ).run(enc, mask, code);
  }

  if (modelEconomy) {
    db.prepare('UPDATE ai_providers SET default_model_economy = ? WHERE provider_code = ?').run(modelEconomy, code);
  }
  if (modelStandard) {
    db.prepare('UPDATE ai_providers SET default_model_standard = ? WHERE provider_code = ?').run(modelStandard, code);
  }
  if (modelDeep) {
    db.prepare('UPDATE ai_providers SET default_model_deep = ? WHERE provider_code = ?').run(modelDeep, code);
  }

  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: apiKeyRaw ? 'AI_API_KEY_UPDATED' : 'AI_PROVIDER_UPDATED',
    objectType: 'ai_providers',
    objectId: code,
    metadata: { isEnabled, keyUpdated: Boolean(apiKeyRaw), keyCleared: clearKey },
    ipAddress: req.ip,
  });

  res.json({ ok: true });
});

router.post('/center/providers/:code/test', requireAuth, requireRole('SUPERADMIN'), async (req: AuthenticatedRequest, res) => {
  const code = sanitizeText(req.params.code, 20).toUpperCase() as ProviderCode;
  if (code !== 'GEMINI' && code !== 'OPENAI' && code !== 'CLAUDE') {
    res.status(400).json({ error: 'Provider tidak valid.' });
    return;
  }

  const result = await testProviderConnection(code);
  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: 'AI_CONNECTION_TESTED',
    objectType: 'ai_providers',
    objectId: code,
    metadata: { ok: result.ok, latencyMs: result.latencyMs },
    ipAddress: req.ip,
  });

  res.json(result);
});

router.post('/center/providers/:code/detect-models', requireAuth, requireRole('SUPERADMIN'), async (req, res) => {
  const code = sanitizeText(req.params.code, 20).toUpperCase() as ProviderCode;
  if (code !== 'GEMINI' && code !== 'OPENAI' && code !== 'CLAUDE') {
    res.status(400).json({ error: 'Provider tidak valid.' });
    return;
  }
  const result = await autoDetectProviderModels(code);
  res.json(result);
});

// Safe provider status list for AI analysis page (no keys or secrets)
router.get('/analysis/providers', requireAuth, requirePermission('ai.view'), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare('SELECT provider_code, display_name, is_enabled, is_primary FROM ai_providers ORDER BY id ASC')
    .all();
  res.json({ providers: rows });
});

// Safe live token quota & Rupiah cost status for authorized AI users before manual click
router.get('/analysis/quota', requireAuth, requirePermission('ai.view'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const summary = getAiUsageSummary(req.authUser!.id);
  const b = summary.budget;
  const activeModels = db
    .prepare(
      `
      SELECT m.provider_code, m.model_id, m.tier, m.display_name,
             m.input_price_per_1m_usd, m.output_price_per_1m_usd
      FROM ai_models m
      JOIN ai_providers p ON p.provider_code = m.provider_code
      WHERE m.is_available = 1
      ORDER BY p.is_primary DESC, m.provider_code ASC, m.tier ASC
    `
    )
    .all();

  res.json({
    masterAiEnabled: Boolean(b.master_ai_enabled),
    enforceTokenLimits: Boolean(b.enforce_token_limits),
    dailyTokenLimit: b.daily_token_limit,
    dailyTokensUsed: summary.today.totalTokens,
    remainingDailyTokens: summary.remainingDailyTokens,
    monthlyTokenLimit: b.monthly_token_limit,
    monthlyTokensUsed: summary.month.totalTokens,
    remainingMonthlyTokens: summary.remainingMonthlyTokens,
    perUserDailyTokenLimit: b.per_user_daily_token_limit,
    userTodayTokens: summary.userToday.totalTokens,
    remainingUserDailyTokens: summary.remainingUserDailyTokens,
    maxInputTokens: b.max_input_tokens,
    maxOutputTokens: b.max_output_tokens,
    maxTotalTokensPerProcess: b.max_total_tokens_per_process,
    rateLimitPerMinute: b.rate_limit_per_minute,
    usdToIdrRate: b.usd_to_idr_rate,
    todayCostIdr: summary.today.costIdr,
    monthCostIdr: summary.month.costIdr,
    userTodayCostIdr: summary.userToday.costIdr,
    monthlyBudgetIdr: b.monthly_budget_idr,
    remainingBudgetIdr: summary.remainingBudgetIdr,
    activeModels,
    features: {
      ai1Intake: Boolean(b.allow_ai1_intake),
      ai2Recurring: Boolean(b.allow_ai2_recurring),
      ai3Strategic: Boolean(b.allow_ai3_strategic),
      exportAi: Boolean(b.allow_export_ai),
    },
  });
});

// AI Analysis Endpoints
router.get('/analysis/history', requireAuth, requirePermission('ai.view'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const actor = req.authUser!;
  let query = `
    SELECT a.*, r.ticket_number, u.name AS created_by_name
    FROM ai_analysis_results a
    LEFT JOIN reports r ON r.id = a.report_id
    LEFT JOIN users u ON u.id = a.created_by_user_id
    WHERE 1=1
  `;
  const params: Array<string | number> = [];

  if (actor.roleCode !== 'SUPERADMIN' && actor.roleCode !== 'OWNER') {
    const scope = buildRoleReportScope(actor, 'r');
    const reportScopeSql = scope.conditions.length > 0 ? scope.conditions.join(' AND ') : '1=1';
    query += ` AND a.analysis_type != 'AI3_STRATEGIC' AND (
      (a.report_id IS NOT NULL AND r.id IS NOT NULL AND ${reportScopeSql})
      OR (a.report_id IS NULL AND a.created_by_user_id = ?)
    )`;
    params.push(...scope.params, actor.id);
  }

  query += ' ORDER BY a.created_at DESC LIMIT 50';
  const results = db.prepare(query).all(...params);
  res.json({ results });
});

router.post('/analysis/intake/:reportId', requireAuth, requirePermission('ai.view'), async (req: AuthenticatedRequest, res) => {
  const reportId = Number(req.params.reportId);
  const actor = req.authUser!;
  const db = getDb();
  const report = db
    .prepare(
      `
      SELECT r.id, r.ticket_number, r.title, r.description, r.category, r.urgency,
             r.is_anonymous, r.is_confidential, r.reporter_user_id,
             r.target_company_id, r.department_id,
             r.assigned_admin_id, r.assigned_manager_id, r.assigned_investigator_id,
             c.name AS target_company_name, d.name AS department_name
      FROM reports r
      JOIN companies c ON c.id = r.target_company_id
      LEFT JOIN departments d ON d.id = r.department_id
      WHERE r.id = ?
    `
    )
    .get(reportId) as
    | (AccessibleReportShape & {
        ticket_number: string;
        title: string;
        description: string;
        category: string;
        urgency: string;
        target_company_name: string;
        department_name: string | null;
      })
    | undefined;

  if (!report) {
    res.status(404).json({ error: 'Laporan tidak ditemukan.' });
    return;
  }
  if (!canActorAccessReport(actor, report)) {
    res.status(403).json({ error: 'Anda tidak memiliki akses analisis untuk laporan ini (khusus level berwenang).' });
    return;
  }

  const scope = buildRoleReportScope(actor, 'r2');
  const recentConditions = ['r2.id != ?', 'r2.target_company_id = ?', ...scope.conditions];
  const recentSimilar = db
    .prepare(
      `
      SELECT r2.ticket_number, r2.title, r2.category, r2.status
      FROM reports r2
      WHERE ${recentConditions.join(' AND ')}
      ORDER BY r2.created_at DESC LIMIT 8
    `
    )
    .all(reportId, report.target_company_id, ...scope.params) as Array<{
    ticket_number: string;
    title: string;
    category: string;
    status: string;
  }>;

  const rawPref = sanitizeText(req.body?.preferredProvider, 20).toUpperCase();
  const preferredProvider: ProviderCode | undefined =
    rawPref === 'GEMINI' || rawPref === 'OPENAI' || rawPref === 'CLAUDE' ? rawPref : undefined;

  const prompt = `Lakukan Analisis Manual AI 1 untuk laporan masuk berikut:
Nomor Tiket: ${report.ticket_number}
Perusahaan: ${report.target_company_name}
Departemen: ${report.department_name || 'Umum'}
Kategori: ${report.category}
Urgensi: ${report.urgency}
Judul: ${report.title}
Uraian: ${report.description}

8 laporan terbaru di perusahaan sama (deteksi indikasi duplikat):
${recentSimilar.map((r) => `- ${r.ticket_number} | ${r.category} | ${r.status} | ${r.title}`).join('\n') || 'Belum ada pembanding.'}`;

  const result = await executeAiAnalysis({
    analysisType: 'AI1_INTAKE',
    featureKey: 'AI1_INTAKE',
    tier: 'ECONOMY',
    prompt,
    reportId,
    userId: req.authUser!.id,
    preferredProvider,
  });

  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json(result);
});

router.post('/analysis/recurring', requireAuth, requirePermission('ai.view'), async (req: AuthenticatedRequest, res) => {
  const actor = req.authUser!;
  let companyIds: number[] = Array.isArray(req.body?.companyIds)
    ? req.body.companyIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
    : [];

  if (actor.roleCode === 'MANAGER' && actor.companyId) {
    companyIds = [actor.companyId];
  }

  const rawPref = sanitizeText(req.body?.preferredProvider, 20).toUpperCase();
  const preferredProvider: ProviderCode | undefined =
    rawPref === 'GEMINI' || rawPref === 'OPENAI' || rawPref === 'CLAUDE' ? rawPref : undefined;

  const result = await runRecurringAnalysisAI2({ actor, companyIds, userId: actor.id, preferredProvider });
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json(result);
});

router.post(
  '/analysis/strategic',
  requireAuth,
  requireRole('SUPERADMIN', 'OWNER'),
  requirePermission('ai.strategic'),
  async (req: AuthenticatedRequest, res) => {
    const question = sanitizeText(req.body?.question, 1000);
    if (question.length < 5) {
      res.status(400).json({ error: 'Pertanyaan strategis minimal 5 karakter.' });
      return;
    }

    const companyIds = Array.isArray(req.body?.companyIds)
      ? req.body.companyIds.map(Number).filter((n: number) => Number.isInteger(n) && n > 0)
      : [];
    const dateFrom = sanitizeText(req.body?.dateFrom, 20) || undefined;
    const dateTo = sanitizeText(req.body?.dateTo, 20) || undefined;
    const rawPref = sanitizeText(req.body?.preferredProvider, 20).toUpperCase();
    const preferredProvider: ProviderCode | undefined =
      rawPref === 'GEMINI' || rawPref === 'OPENAI' || rawPref === 'CLAUDE' ? rawPref : undefined;

    const result = await runStrategicOwnerAnalysisAI3({
      actor: req.authUser!,
      question,
      companyIds,
      dateFrom,
      dateTo,
      userId: req.authUser!.id,
      preferredProvider,
    });

    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  }
);

export default router;
