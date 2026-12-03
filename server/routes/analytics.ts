import { Router } from 'express';
import { getDb } from '../db.ts';
import { type AuthenticatedRequest, recordAuditLog, requireAuth, requirePermission, sanitizeText } from '../security.ts';
import { executeAiAnalysis, type ProviderCode } from '../services/aiGateway.ts';

const router = Router();

function buildAnalyticsScope(
  req: AuthenticatedRequest,
  overrideFilters?: Record<string, unknown>
): { whereSql: string; params: Array<string | number> } {
  const actor = req.authUser!;
  const db = getDb();
  const conditions: string[] = ['1=1'];
  const params: Array<string | number> = [];

  if (actor.roleCode === 'EMPLOYEE') {
    conditions.push('r.is_anonymous = 0 AND r.reporter_user_id = ?');
    params.push(actor.id);
  } else if (actor.roleCode === 'ADMIN') {
    conditions.push('(r.is_confidential = 0 OR r.assigned_admin_id = ?)');
    params.push(actor.id);
    if (actor.companyId) {
      const comp = db.prepare('SELECT code FROM companies WHERE id = ?').get(actor.companyId) as
        | { code: string }
        | undefined;
      if (comp?.code !== 'MGMT') {
        conditions.push('(r.target_company_id = ? OR r.assigned_admin_id = ?)');
        params.push(actor.companyId, actor.id);
      }
    }
  } else if (actor.roleCode === 'MANAGER') {
    if (actor.companyId && actor.departmentId) {
      conditions.push(
        '((r.target_company_id = ? AND (r.department_id IS NULL OR r.department_id = ?)) OR r.assigned_manager_id = ? OR r.assigned_investigator_id = ?)'
      );
      params.push(actor.companyId, actor.departmentId, actor.id, actor.id);
    } else if (actor.companyId) {
      conditions.push(
        '(r.target_company_id = ? OR r.assigned_manager_id = ? OR r.assigned_investigator_id = ?)'
      );
      params.push(actor.companyId, actor.id, actor.id);
    } else {
      conditions.push('(r.assigned_manager_id = ? OR r.assigned_investigator_id = ?)');
      params.push(actor.id, actor.id);
    }
  }

  const src = overrideFilters ?? (req.query as Record<string, unknown>);
  const companyIdsRaw = Array.isArray(src.companyIds)
    ? src.companyIds.join(',')
    : typeof src.companyIds === 'string'
    ? src.companyIds
    : '';
  if (companyIdsRaw) {
    const ids = companyIdsRaw
      .split(',')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0);
    if (ids.length > 0) {
      conditions.push(
        `(r.target_company_id IN (${ids.map(() => '?').join(',')}) OR EXISTS (SELECT 1 FROM report_companies rc2 WHERE rc2.report_id = r.id AND rc2.company_id IN (${ids.map(() => '?').join(',')})))`
      );
      params.push(...ids, ...ids);
    }
  }

  if (src.departmentId) {
    conditions.push('r.department_id = ?');
    params.push(Number(src.departmentId));
  }
  if (src.category) {
    conditions.push('r.category = ?');
    params.push(String(src.category));
  }
  if (src.status) {
    conditions.push('r.status = ?');
    params.push(String(src.status));
  }
  if (src.urgency) {
    conditions.push('r.urgency = ?');
    params.push(String(src.urgency));
  }
  if (src.recipientType) {
    conditions.push(
      'EXISTS (SELECT 1 FROM report_recipients rr WHERE rr.report_id = r.id AND rr.recipient_type = ?)'
    );
    params.push(String(src.recipientType));
  }
  if (src.month && /^\d{4}-\d{2}$/.test(String(src.month))) {
    conditions.push("strftime('%Y-%m', r.created_at) = ?");
    params.push(String(src.month));
  }
  if (src.dateFrom) {
    conditions.push('date(r.created_at) >= date(?)');
    params.push(String(src.dateFrom));
  }
  if (src.dateTo) {
    conditions.push('date(r.created_at) <= date(?)');
    params.push(String(src.dateTo));
  }
  if (src.search && String(src.search).trim()) {
    const q = `%${String(src.search).trim()}%`;
    conditions.push('(r.ticket_number LIKE ? OR r.title LIKE ? OR r.description LIKE ?)');
    params.push(q, q, q);
  }

  return { whereSql: conditions.join(' AND '), params };
}

router.get('/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const { whereSql, params } = buildAnalyticsScope(req);
  const granularity = String(req.query.granularity || 'daily');

  const kpi = db
    .prepare(
      `
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN r.status = 'BARU' THEN 1 ELSE 0 END) AS baru,
        SUM(CASE WHEN r.status IN ('DITERIMA', 'DALAM_REVIEW', 'MENUNGGU_TANGGAPAN', 'DALAM_PERBAIKAN', 'DIBUKA_KEMBALI') THEN 1 ELSE 0 END) AS dalamProses,
        SUM(CASE WHEN r.status = 'INVESTIGASI' THEN 1 ELSE 0 END) AS investigasi,
        SUM(CASE WHEN r.status = 'SELESAI' THEN 1 ELSE 0 END) AS selesai,
        SUM(CASE WHEN r.is_overdue = 1 AND r.status NOT IN ('SELESAI', 'DITOLAK') THEN 1 ELSE 0 END) AS terlambat,
        SUM(CASE WHEN r.is_recurring = 1 THEN 1 ELSE 0 END) AS berulang,
        AVG(CASE WHEN r.first_responded_at IS NOT NULL THEN (julianday(r.first_responded_at) - julianday(r.created_at)) * 24.0 END) AS avgFirstResponseHours,
        AVG(CASE WHEN r.resolved_at IS NOT NULL THEN (julianday(r.resolved_at) - julianday(r.created_at)) * 24.0 END) AS avgResolutionHours
      FROM reports r
      WHERE ${whereSql}
    `
    )
    .get(...params) as {
    total: number;
    baru: number | null;
    dalamProses: number | null;
    investigasi: number | null;
    selesai: number | null;
    terlambat: number | null;
    berulang: number | null;
    avgFirstResponseHours: number | null;
    avgResolutionHours: number | null;
  };

  const total = kpi.total || 0;
  const selesai = kpi.selesai || 0;
  const completionRate = total > 0 ? Number(((selesai / total) * 100).toFixed(1)) : 0;

  const topCompany = db
    .prepare(
      `
      SELECT c.name, COUNT(*) AS count
      FROM reports r
      JOIN companies c ON c.id = r.target_company_id
      WHERE ${whereSql}
      GROUP BY c.id
      ORDER BY count DESC
      LIMIT 1
    `
    )
    .get(...params) as { name: string; count: number } | undefined;

  const topDepartment = db
    .prepare(
      `
      SELECT d.name, COUNT(*) AS count
      FROM reports r
      JOIN departments d ON d.id = r.department_id
      WHERE ${whereSql} AND r.department_id IS NOT NULL
      GROUP BY d.id
      ORDER BY count DESC
      LIMIT 1
    `
    )
    .get(...params) as { name: string; count: number } | undefined;

  const periodExpr =
    granularity === 'yearly'
      ? "strftime('%Y', r.created_at)"
      : granularity === 'monthly'
      ? "strftime('%Y-%m', r.created_at)"
      : granularity === 'weekly'
      ? "strftime('%Y-W%W', r.created_at)"
      : 'date(r.created_at)';

  const trend = db
    .prepare(
      `
      SELECT ${periodExpr} AS period,
             COUNT(*) AS total,
             SUM(CASE WHEN r.status = 'SELESAI' THEN 1 ELSE 0 END) AS selesai,
             SUM(CASE WHEN r.is_overdue = 1 THEN 1 ELSE 0 END) AS terlambat
      FROM reports r
      WHERE ${whereSql}
      GROUP BY period
      ORDER BY period ASC
      LIMIT 30
    `
    )
    .all(...params);

  const byCompany = db
    .prepare(
      `
      SELECT c.id AS companyId, c.name AS name,
             COUNT(*) AS total,
             SUM(CASE WHEN r.status = 'SELESAI' THEN 1 ELSE 0 END) AS selesai,
             SUM(CASE WHEN r.is_overdue = 1 AND r.status NOT IN ('SELESAI', 'DITOLAK') THEN 1 ELSE 0 END) AS terlambat,
             AVG(CASE WHEN r.resolved_at IS NOT NULL THEN (julianday(r.resolved_at) - julianday(r.created_at)) * 24.0 END) AS avgResolutionHours
      FROM reports r
      JOIN companies c ON c.id = r.target_company_id
      WHERE ${whereSql}
      GROUP BY c.id
      ORDER BY total DESC
    `
    )
    .all(...params);

  const byDepartment = db
    .prepare(
      `
      SELECT COALESCE(d.name, 'Umum / Lintas Unit') AS name, COUNT(*) AS total
      FROM reports r
      LEFT JOIN departments d ON d.id = r.department_id
      WHERE ${whereSql}
      GROUP BY name
      ORDER BY total DESC
      LIMIT 10
    `
    )
    .all(...params);

  const byCategory = db
    .prepare(
      `
      SELECT r.category AS name, COUNT(*) AS total
      FROM reports r
      WHERE ${whereSql}
      GROUP BY r.category
      ORDER BY total DESC
    `
    )
    .all(...params);

  const byUrgency = db
    .prepare(
      `
      SELECT r.urgency AS name, COUNT(*) AS total
      FROM reports r
      WHERE ${whereSql}
      GROUP BY r.urgency
      ORDER BY total DESC
    `
    )
    .all(...params);

  const byStatus = db
    .prepare(
      `
      SELECT r.status AS name, COUNT(*) AS total
      FROM reports r
      WHERE ${whereSql}
      GROUP BY r.status
      ORDER BY total DESC
    `
    )
    .all(...params);

  const managerPerformance = db
    .prepare(
      `
      SELECT u.id, u.name, c.name AS companyName,
             COUNT(r.id) AS assignedCount,
             SUM(CASE WHEN r.status = 'SELESAI' THEN 1 ELSE 0 END) AS resolvedCount,
             SUM(CASE WHEN r.is_overdue = 1 AND r.status NOT IN ('SELESAI', 'DITOLAK') THEN 1 ELSE 0 END) AS overdueCount,
             AVG(CASE WHEN r.resolved_at IS NOT NULL THEN (julianday(r.resolved_at) - julianday(r.created_at)) * 24.0 END) AS avgResolutionHours
      FROM users u
      LEFT JOIN companies c ON c.id = u.company_id
      LEFT JOIN reports r ON (r.assigned_manager_id = u.id OR r.assigned_investigator_id = u.id) AND (${whereSql})
      WHERE u.role_code = 'MANAGER' AND u.is_active = 1
      GROUP BY u.id
      ORDER BY assignedCount DESC
    `
    )
    .all(...params);

  res.json({
    kpi: {
      total,
      baru: kpi.baru || 0,
      dalamProses: kpi.dalamProses || 0,
      investigasi: kpi.investigasi || 0,
      selesai,
      terlambat: kpi.terlambat || 0,
      berulang: kpi.berulang || 0,
      completionRate,
      avgFirstResponseHours: kpi.avgFirstResponseHours ? Number(kpi.avgFirstResponseHours.toFixed(1)) : 0,
      avgResolutionHours: kpi.avgResolutionHours ? Number(kpi.avgResolutionHours.toFixed(1)) : 0,
      topCompany: topCompany?.name || '-',
      topDepartment: topDepartment?.name || '-',
    },
    charts: {
      trend,
      byCompany,
      byDepartment,
      byCategory,
      byUrgency,
      byStatus,
      managerPerformance,
    },
  });
});

router.get('/export', requireAuth, requirePermission('analytics.export'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const { whereSql, params } = buildAnalyticsScope(req);
  const format = String(req.query.format || 'JSON').toUpperCase();
  const includeAi = req.query.includeAi === '1' || req.query.includeAi === 'true';
  const canViewAi = req.authUser!.permissions.includes('ai.view');

  const rawRows = db
    .prepare(
      `
      SELECT r.id,
             r.ticket_number AS ticketNumber,
             r.title AS title,
             r.description AS description,
             r.category AS category,
             r.urgency AS urgency,
             r.status AS status,
             COALESCE(u.name, 'Karyawan') AS reporterDisplay,
             tc.name AS targetCompany,
             COALESCE(d.name, 'Umum') AS department,
             (
               SELECT GROUP_CONCAT(rr.recipient_label, ', ')
               FROM report_recipients rr
               WHERE rr.report_id = r.id
             ) AS recipients,
             CASE WHEN r.is_overdue = 1 THEN 'Terlambat' ELSE 'Dalam SLA' END AS slaStatus,
             CASE WHEN r.is_recurring = 1 THEN 'Berulang' ELSE 'Tunggal' END AS recurrence,
             r.created_at AS createdAt,
             r.resolved_at AS resolvedAt,
             r.closed_reason AS closedReason
      FROM reports r
      JOIN companies tc ON tc.id = r.target_company_id
      LEFT JOIN departments d ON d.id = r.department_id
      LEFT JOIN users u ON u.id = r.reporter_user_id
      WHERE ${whereSql}
      ORDER BY r.created_at DESC
    `
    )
    .all(...params) as Array<{
    id: number;
    ticketNumber: string;
    title: string;
    description: string;
    category: string;
    urgency: string;
    status: string;
    reporterDisplay: string;
    targetCompany: string;
    department: string;
    recipients: string | null;
    slaStatus: string;
    recurrence: string;
    createdAt: string;
    resolvedAt: string | null;
    closedReason: string | null;
  }>;

  const aiByReportId = new Map<
    number,
    { summary: string; risksJson: string; recommendationsJson: string; providerCode: string }
  >();
  if (includeAi && canViewAi && rawRows.length > 0) {
    const ids = rawRows.map((r) => r.id);
    const aiRows = db
      .prepare(
        `
        SELECT report_id, summary, risks_json, recommendations_json, provider_code
        FROM ai_analysis_results
        WHERE report_id IN (${ids.map(() => '?').join(',')})
        ORDER BY created_at DESC
      `
      )
      .all(...ids) as Array<{
      report_id: number;
      summary: string;
      risks_json: string;
      recommendations_json: string;
      provider_code: string;
    }>;
    for (const row of aiRows) {
      if (!aiByReportId.has(row.report_id)) {
        aiByReportId.set(row.report_id, {
          summary: row.summary,
          risksJson: row.risks_json,
          recommendationsJson: row.recommendations_json,
          providerCode: row.provider_code,
        });
      }
    }
  }

  const rows = rawRows.map((r) => {
    const ai = aiByReportId.get(r.id);
    let aiRisk: string | null = null;
    let aiRecommendation: string | null = null;
    if (ai) {
      try {
        const risks = JSON.parse(ai.risksJson) as string[];
        aiRisk = risks.join('; ');
      } catch {
        aiRisk = null;
      }
      try {
        const recs = JSON.parse(ai.recommendationsJson) as string[];
        aiRecommendation = recs.join('; ');
      } catch {
        aiRecommendation = null;
      }
    }
    return {
      ticketNumber: r.ticketNumber,
      title: r.title,
      description: r.description,
      category: r.category,
      urgency: r.urgency,
      status: r.status,
      reporterDisplay: r.reporterDisplay,
      reporterCompany: '-',
      targetCompany: r.targetCompany,
      department: r.department,
      recipients: r.recipients || '-',
      slaStatus: r.slaStatus,
      recurrence: r.recurrence,
      createdAt: r.createdAt,
      resolvedAt: r.resolvedAt,
      closedReason: r.closedReason,
      aiSummary: ai?.summary || null,
      aiRisk,
      aiRecommendation,
      aiProvider: ai?.providerCode || null,
    };
  });

  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: 'DATA_EXPORTED',
    objectType: 'analytics_export',
    metadata: { format, includeAi: includeAi && canViewAi, rowCount: rows.length },
    ipAddress: req.ip,
  });

  res.json({ rows, exportedAt: new Date().toISOString() });
});

router.post(
  '/export/ai-summary',
  requireAuth,
  requirePermission('analytics.export'),
  requirePermission('ai.view'),
  async (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const b = (req.body || {}) as Record<string, unknown>;
    const { whereSql, params } = buildAnalyticsScope(req, b);

    const reports = db
      .prepare(
        `
        SELECT r.ticket_number, r.title, substr(r.description, 1, 240) AS excerpt,
               r.category, r.urgency, r.status, r.is_overdue, r.is_recurring,
               tc.name AS company_name, COALESCE(d.name, 'Umum') AS department_name,
               r.created_at
        FROM reports r
        JOIN companies tc ON tc.id = r.target_company_id
        LEFT JOIN departments d ON d.id = r.department_id
        WHERE ${whereSql}
        ORDER BY r.created_at DESC
        LIMIT 80
      `
      )
      .all(...params) as Array<{
      ticket_number: string;
      title: string;
      excerpt: string;
      category: string;
      urgency: string;
      status: string;
      is_overdue: number;
      is_recurring: number;
      company_name: string;
      department_name: string;
      created_at: string;
    }>;

    if (reports.length === 0) {
      res.status(400).json({ error: 'Tidak ada laporan masuk yang sesuai dengan filter ekspor untuk dianalisis AI.' });
      return;
    }

    const rawPref = sanitizeText(b.preferredProvider, 20).toUpperCase();
    const preferredProvider: ProviderCode | undefined =
      rawPref === 'GEMINI' || rawPref === 'OPENAI' || rawPref === 'CLAUDE' ? rawPref : undefined;

    const prompt = `Buat ringkasan analisis AI eksekutif untuk lampiran ekspor ${reports.length} laporan masuk berikut:
${reports
  .map(
    (r) =>
      `[${r.ticket_number}] ${r.created_at.slice(0, 10)} | ${r.company_name} / ${r.department_name} | ${r.category} | ${r.urgency} | ${r.status} | Judul: ${r.title} | Ringkas: ${r.excerpt}`
  )
  .join('\n')}

Buat ringkasan terstruktur (summary, facts, patterns, risks, recommendations, referencedTickets) yang siap dicetak pada laporan PDF/Excel manajemen.`;

    const result = await executeAiAnalysis({
      analysisType: 'AI2_RECURRING',
      featureKey: 'EXPORT_AI',
      tier: 'STANDARD',
      prompt,
      userId: req.authUser!.id,
      companyFilterJson: Array.isArray(b.companyIds) ? JSON.stringify(b.companyIds) : null,
      preferredProvider,
    });

    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }

    res.json({
      ok: true,
      reportCount: reports.length,
      provider: result.providerUsed,
      modelId: result.modelUsed,
      tokenUsage: result.tokenUsage,
      analysis: result.payload,
    });
  }
);

export default router;
