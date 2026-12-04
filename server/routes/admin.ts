import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { DEFAULT_MENU_LABELS, DEFAULT_UI_APPEARANCE, getUiAppearanceFromDb, sanitizeUiAppearance } from '../appearance.ts';
import { getDb, UPLOADS_DIR } from '../db.ts';
import { buildRoleReportScope } from '../reportAccess.ts';
import {
  type AuthenticatedRequest,
  recordAuditLog,
  requireAuth,
  requireRole,
  sanitizeText,
  verifySecret,
} from '../security.ts';
import { evaluateSlaAndEscalations } from '../services/slaEngine.ts';
import { REPORT_CATEGORIES, REPORT_URGENCIES } from '../types.ts';

const router = Router();

// SLA Rules
router.get('/sla-rules', requireAuth, (_req, res) => {
  const db = getDb();
  const rules = db.prepare('SELECT * FROM sla_rules ORDER BY category ASC, urgency ASC').all();
  res.json({ rules });
});

router.post('/sla-rules', requireAuth, requireRole('SUPERADMIN'), (req: AuthenticatedRequest, res) => {
  const category = sanitizeText(req.body?.category, 60) || 'ALL';
  const urgency = sanitizeText(req.body?.urgency, 20).toUpperCase();
  const firstResponseHours = Number(req.body?.first_response_hours);
  const investigationHours = Number(req.body?.investigation_hours);
  const resolutionHours = Number(req.body?.resolution_hours);
  const reminderBeforeHours = Number(req.body?.reminder_before_hours || 4);
  const autoEscalateToOwner = req.body?.auto_escalate_to_owner === false ? 0 : 1;

  if (category !== 'ALL' && !REPORT_CATEGORIES.includes(category as (typeof REPORT_CATEGORIES)[number])) {
    res.status(400).json({ error: 'Kategori SLA tidak valid.' });
    return;
  }
  if (!REPORT_URGENCIES.includes(urgency as (typeof REPORT_URGENCIES)[number])) {
    res.status(400).json({ error: 'Urgensi SLA tidak valid.' });
    return;
  }
  if (firstResponseHours <= 0 || investigationHours <= 0 || resolutionHours <= 0) {
    res.status(400).json({ error: 'Durasi SLA harus lebih besar dari 0 jam.' });
    return;
  }

  const db = getDb();
  db.prepare(
    `
    INSERT INTO sla_rules (category, urgency, first_response_hours, investigation_hours, resolution_hours, reminder_before_hours, auto_escalate_to_owner)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(category, urgency) DO UPDATE SET
      first_response_hours = excluded.first_response_hours,
      investigation_hours = excluded.investigation_hours,
      resolution_hours = excluded.resolution_hours,
      reminder_before_hours = excluded.reminder_before_hours,
      auto_escalate_to_owner = excluded.auto_escalate_to_owner,
      updated_at = datetime('now')
  `
  ).run(category, urgency, firstResponseHours, investigationHours, resolutionHours, reminderBeforeHours, autoEscalateToOwner);

  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: 'SLA_RULE_SAVED',
    objectType: 'sla_rules',
    metadata: { category, urgency, firstResponseHours, investigationHours, resolutionHours },
    ipAddress: req.ip,
  });

  const rules = db.prepare('SELECT * FROM sla_rules ORDER BY category ASC, urgency ASC').all();
  res.json({ rules });
});

// Escalations
router.get('/escalations', requireAuth, requireRole('SUPERADMIN', 'OWNER', 'MANAGER'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const actor = req.authUser!;
  const scope = buildRoleReportScope(actor, 'r');
  const whereClause = scope.conditions.length > 0 ? `WHERE ${scope.conditions.join(' AND ')}` : '';
  const query = `
    SELECT e.*, r.ticket_number, r.title, r.urgency, r.status, c.name AS company_name
    FROM escalations e
    JOIN reports r ON r.id = e.report_id
    JOIN companies c ON c.id = r.target_company_id
    ${whereClause}
    ORDER BY e.created_at DESC LIMIT 100
  `;
  const escalations = db.prepare(query).all(...scope.params);
  res.json({ escalations });
});

router.post('/escalations/evaluate', requireAuth, requireRole('SUPERADMIN', 'OWNER', 'MANAGER'), (_req, res) => {
  const summary = evaluateSlaAndEscalations();
  res.json(summary);
});

// Notifications
router.get('/notifications', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const actor = req.authUser!;
  const scope = buildRoleReportScope(actor, 'r');
  const scopeClause =
    scope.conditions.length > 0
      ? `AND (n.report_id IS NULL OR (r.id IS NOT NULL AND ${scope.conditions.join(' AND ')}))`
      : '';
  const rows = db
    .prepare(
      `
      SELECT n.*
      FROM notifications n
      LEFT JOIN reports r ON r.id = n.report_id
      WHERE ((n.user_id = ?) OR (n.user_id IS NULL AND n.role_target = ? AND (n.company_id IS NULL OR n.company_id = ?)))
        ${scopeClause}
      ORDER BY n.created_at DESC
      LIMIT 40
    `
    )
    .all(actor.id, actor.roleCode, actor.companyId ?? -1, ...scope.params);
  res.json({ notifications: rows });
});

router.patch('/notifications/:id/read', requireAuth, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const actor = req.authUser!;
  const db = getDb();
  db.prepare(
    `
    UPDATE notifications SET is_read = 1
    WHERE id = ?
      AND ((user_id = ?) OR (user_id IS NULL AND role_target = ? AND (company_id IS NULL OR company_id = ?)))
  `
  ).run(id, actor.id, actor.roleCode, actor.companyId ?? -1);
  res.json({ ok: true });
});

router.post('/notifications/read-all', requireAuth, (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const actor = req.authUser!;
  db.prepare(
    `
    UPDATE notifications SET is_read = 1
    WHERE (user_id = ?)
       OR (user_id IS NULL AND role_target = ? AND (company_id IS NULL OR company_id = ?))
  `
  ).run(actor.id, actor.roleCode, actor.companyId ?? -1);
  res.json({ ok: true });
});

// Audit Logs (Superadmin Only, Append-Only Read)
router.get('/audit-logs', requireAuth, requireRole('SUPERADMIN'), (req, res) => {
  const db = getDb();
  const actionFilter = sanitizeText(req.query.action, 60);
  const roleFilter = sanitizeText(req.query.role, 30);

  const conditions: string[] = ['1=1'];
  const params: Array<string> = [];
  if (actionFilter) {
    conditions.push('action LIKE ?');
    params.push(`%${actionFilter}%`);
  }
  if (roleFilter) {
    conditions.push('user_role = ?');
    params.push(roleFilter);
  }

  const logs = db
    .prepare(
      `
      SELECT * FROM audit_logs
      WHERE ${conditions.join(' AND ')}
      ORDER BY id DESC
      LIMIT 250
    `
    )
    .all(...params);
  res.json({ logs });
});

// System Settings (Superadmin Only)
router.get('/settings', requireAuth, requireRole('SUPERADMIN'), (_req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT key, value_json, updated_at FROM system_settings').all() as Array<{
    key: string;
    value_json: string;
    updated_at: string;
  }>;
  const settings: Record<string, unknown> = {};
  for (const r of rows) {
    try {
      settings[r.key] = JSON.parse(r.value_json);
    } catch {
      settings[r.key] = r.value_json;
    }
  }
  res.json({ settings });
});

router.put('/settings', requireAuth, requireRole('SUPERADMIN'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const updates = req.body?.settings;
  if (!updates || typeof updates !== 'object') {
    res.status(400).json({ error: 'Payload pengaturan tidak valid.' });
    return;
  }

  const upsert = db.prepare(
    `
    INSERT INTO system_settings (key, value_json, updated_by, updated_at)
    VALUES (?, ?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_by = excluded.updated_by,
      updated_at = datetime('now')
  `
  );
  for (const [k, v] of Object.entries(updates)) {
    const cleanKey = sanitizeText(k, 80);
    if (!cleanKey || cleanKey === 'ui_appearance') continue;
    upsert.run(cleanKey, JSON.stringify(v), req.authUser!.id);
  }

  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: 'SYSTEM_SETTINGS_UPDATED',
    objectType: 'system_settings',
    metadata: { keys: Object.keys(updates).filter((k) => k !== 'ui_appearance') },
    ipAddress: req.ip,
  });

  res.json({ ok: true });
});

// Frontend Website Appearance Editor (Superadmin Only)
router.get('/appearance', requireAuth, requireRole('SUPERADMIN'), (_req, res) => {
  res.json({ appearance: getUiAppearanceFromDb() });
});

router.put('/appearance', requireAuth, requireRole('SUPERADMIN'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const sanitized = sanitizeUiAppearance(req.body?.appearance ?? req.body);

  db.prepare(
    `
    INSERT INTO system_settings (key, value_json, updated_by, updated_at)
    VALUES ('ui_appearance', ?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_by = excluded.updated_by,
      updated_at = datetime('now')
  `
  ).run(JSON.stringify(sanitized), req.authUser!.id);

  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: 'UI_APPEARANCE_UPDATED',
    objectType: 'system_settings',
    objectId: 'ui_appearance',
    metadata: {
      appName: sanitized.appName,
      primaryColor: sanitized.primaryColor,
      accentColor: sanitized.accentColor,
      logoType: sanitized.logoType,
    },
    ipAddress: req.ip,
  });

  res.json({ appearance: sanitized });
});

router.post('/appearance/reset', requireAuth, requireRole('SUPERADMIN'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const resetValue = {
    ...DEFAULT_UI_APPEARANCE,
    menuLabels: { ...DEFAULT_MENU_LABELS },
  };
  db.prepare(
    `
    INSERT INTO system_settings (key, value_json, updated_by, updated_at)
    VALUES ('ui_appearance', ?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_by = excluded.updated_by,
      updated_at = datetime('now')
  `
  ).run(JSON.stringify(resetValue), req.authUser!.id);

  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: 'UI_APPEARANCE_RESET',
    objectType: 'system_settings',
    objectId: 'ui_appearance',
    ipAddress: req.ip,
  });

  res.json({ appearance: resetValue });
});

// Break-glass queue for Superadmin & Owner
router.get('/break-glass-requests', requireAuth, requireRole('SUPERADMIN', 'OWNER'), (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `
      SELECT b.*, r.ticket_number, r.title, u.name AS requester_name, u.role_code AS requester_role
      FROM anonymous_break_glass_requests b
      JOIN reports r ON r.id = b.report_id
      JOIN users u ON u.id = b.requested_by_user_id
      ORDER BY b.created_at DESC
    `
    )
    .all();
  res.json({ requests: rows });
});

// Safe Database Backup Snapshot (Superadmin Only, excludes secrets & hashes)
router.get('/backup/export', requireAuth, requireRole('SUPERADMIN'), (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const snapshot = {
    exportedAt: new Date().toISOString(),
    companies: db.prepare('SELECT * FROM companies').all(),
    departments: db.prepare('SELECT * FROM departments').all(),
    reports: db
      .prepare(
        'SELECT id, ticket_number, title, category, urgency, status, is_anonymous, target_company_id, department_id, created_at, resolved_at FROM reports'
      )
      .all(),
    slaRules: db.prepare('SELECT * FROM sla_rules').all(),
    escalations: db.prepare('SELECT * FROM escalations').all(),
    aiBudgets: db.prepare('SELECT * FROM ai_budgets').all(),
    aiModels: db.prepare('SELECT * FROM ai_models').all(),
    aiUsageLogs: db.prepare('SELECT * FROM ai_usage_logs ORDER BY id DESC LIMIT 500').all(),
    systemSettings: db.prepare('SELECT key, value_json, updated_at FROM system_settings').all(),
    auditLogCount: (db.prepare('SELECT COUNT(*) AS cnt FROM audit_logs').get() as { cnt: number }).cnt,
  };

  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: 'DATABASE_BACKUP_EXPORTED',
    objectType: 'database',
    ipAddress: req.ip,
  });

  res.json(snapshot);
});

// Reset Trial Operational Data (Superadmin Only, requires confirmation phrase + password)
router.post('/reset-trial-data', requireAuth, requireRole('SUPERADMIN'), (req: AuthenticatedRequest, res) => {
  const confirmText = sanitizeText(req.body?.confirmText, 40).toUpperCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const includeNonSuperadminUsers = Boolean(req.body?.includeNonSuperadminUsers);

  if (confirmText !== 'RESET DATA') {
    res.status(400).json({ error: 'Ketik persis "RESET DATA" pada kolom konfirmasi.' });
    return;
  }

  if (!password) {
    res.status(400).json({ error: 'Kata sandi Superadmin wajib diisi untuk konfirmasi.' });
    return;
  }

  const db = getDb();
  const actor = req.authUser!;
  const userRow = db
    .prepare('SELECT id, password_hash FROM users WHERE id = ?')
    .get(actor.id) as { id: number; password_hash: string } | undefined;

  if (!userRow || !verifySecret(password, userRow.password_hash)) {
    res.status(403).json({ error: 'Kata sandi Superadmin tidak valid.' });
    return;
  }

  const attachmentRows = db
    .prepare('SELECT stored_filename FROM report_attachments')
    .all() as Array<{ stored_filename: string }>;

  const countTable = (tableName: string): number => {
    const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${tableName}`).get() as { cnt: number };
    return row?.cnt || 0;
  };

  const deletedCounts = {
    reports: countTable('reports'),
    messages: countTable('report_messages'),
    attachments: attachmentRows.length,
    aiResults: countTable('ai_analysis_results'),
    aiLogs: countTable('ai_usage_logs'),
    usersDeleted: 0,
  };

  db.exec('BEGIN');
  try {
    db.exec(`
      DELETE FROM anonymous_break_glass_requests;
      DELETE FROM anonymous_identity_escrow;
      DELETE FROM report_ratings;
      DELETE FROM report_status_histories;
      DELETE FROM corrective_actions;
      DELETE FROM investigations;
      DELETE FROM report_messages;
      DELETE FROM report_attachments;
      DELETE FROM report_recipients;
      DELETE FROM report_companies;
      DELETE FROM escalations;
      DELETE FROM notifications;
      DELETE FROM ai_analysis_results;
      DELETE FROM ai_usage_logs;
      DELETE FROM reports;
      DELETE FROM audit_logs;
    `);

    if (includeNonSuperadminUsers) {
      db.prepare("DELETE FROM sessions WHERE user_id IN (SELECT id FROM users WHERE role_code != 'SUPERADMIN' AND id != ?)").run(
        actor.id
      );
      const userDel = db
        .prepare("DELETE FROM users WHERE role_code != 'SUPERADMIN' AND id != ?")
        .run(actor.id);
      deletedCounts.usersDeleted = Number(userDel.changes || 0);
    }

    db.exec(`
      DELETE FROM sqlite_sequence WHERE name IN (
        'reports', 'report_companies', 'report_recipients', 'report_attachments',
        'report_messages', 'investigations', 'corrective_actions',
        'report_status_histories', 'report_ratings', 'escalations',
        'notifications', 'ai_analysis_results', 'ai_usage_logs',
        'audit_logs', 'anonymous_break_glass_requests'
      );
    `);

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback error
    }
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal mereset data uji coba.',
    });
    return;
  }

  // Clean up physical attachment files safely inside UPLOADS_DIR
  const resolvedUploadsDir = path.resolve(UPLOADS_DIR);
  for (const att of attachmentRows) {
    const safeName = path.basename(att.stored_filename || '');
    if (!safeName) continue;
    const fullPath = path.resolve(resolvedUploadsDir, safeName);
    if (fullPath.startsWith(resolvedUploadsDir + path.sep) && fs.existsSync(fullPath)) {
      try {
        fs.unlinkSync(fullPath);
      } catch {
        // ignore file unlink failure
      }
    }
  }

  recordAuditLog({
    userId: actor.id,
    userEmail: actor.email,
    userRole: actor.roleCode,
    action: 'TRIAL_DATA_RESET',
    objectType: 'database',
    metadata: {
      ...deletedCounts,
      includeNonSuperadminUsers,
    },
    ipAddress: req.ip,
  });

  res.json({
    ok: true,
    deleted: deletedCounts,
    message: 'Seluruh data uji coba berhasil dihapus.',
  });
});

export default router;
