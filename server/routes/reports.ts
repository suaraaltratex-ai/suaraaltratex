import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router, type NextFunction, type Response } from 'express';
import multer from 'multer';
import { getDb, UPLOADS_DIR } from '../db.ts';
import {
  type AuthenticatedRequest,
  decryptSensitive,
  encryptSensitive,
  hashSecret,
  recordAuditLog,
  requireAuth,
  requireAuthOrAnonymousTicket,
  requirePermission,
  requireRole,
  sanitizeText,
} from '../security.ts';
import { computeSlaDeadlines, createNotification } from '../services/slaEngine.ts';
import {
  REPORT_CATEGORIES,
  REPORT_STATUSES,
  REPORT_URGENCIES,
  type AuthUser,
  type ReportStatus,
} from '../types.ts';

const router = Router();

const ALLOWED_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/pjpeg',
  'image/jpg',
  'image/webp',
  'application/pdf',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

const ALLOWED_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.pdf', '.docx', '.xlsx', '.txt']);

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      cb(null, UPLOADS_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mimeOk = ALLOWED_MIMES.has(file.mimetype);
    const fallbackExtOk =
      (!file.mimetype || file.mimetype === 'application/octet-stream') && ALLOWED_EXTENSIONS.has(ext);
    if (!mimeOk && !fallbackExtOk) {
      cb(new Error('Tipe file tidak diizinkan. Gunakan PNG, JPG, WEBP, PDF, DOCX, XLSX, atau TXT.'));
      return;
    }
    cb(null, true);
  },
});

function optionalUploadAttachments(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (req.is('multipart/form-data')) {
    upload.array('attachments', 5)(req, res, next);
    return;
  }
  next();
}

function generateTicketNumber(): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `ATV-${year}-${suffix}`;
}

function generatePin(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

interface ReportRow {
  id: number;
  ticket_number: string;
  title: string;
  description: string;
  category: string;
  urgency: string;
  status: ReportStatus;
  is_anonymous: number;
  is_confidential: number;
  reporter_user_id: number | null;
  reporter_company_id: number | null;
  target_company_id: number;
  department_id: number | null;
  assigned_admin_id: number | null;
  assigned_manager_id: number | null;
  assigned_investigator_id: number | null;
  sla_first_response_due: string | null;
  sla_investigation_due: string | null;
  sla_resolution_due: string | null;
  first_responded_at: string | null;
  resolved_at: string | null;
  is_overdue: number;
  is_recurring: number;
  closed_reason: string | null;
  created_at: string;
  updated_at: string;
  reporter_name?: string | null;
  reporter_email?: string | null;
  reporter_company_name?: string | null;
  target_company_name?: string | null;
  department_name?: string | null;
}

function sanitizeReportForRole(row: ReportRow, actor?: AuthUser): Record<string, unknown> {
  const isAnon = Boolean(row.is_anonymous);
  return {
    id: row.id,
    ticketNumber: row.ticket_number,
    title: row.title,
    description: row.description,
    category: row.category,
    urgency: row.urgency,
    status: row.status,
    isAnonymous: isAnon,
    isConfidential: Boolean(row.is_confidential),
    reporterName: isAnon ? 'Pelapor Anonim' : row.reporter_name || 'Karyawan',
    reporterEmail: isAnon || actor?.roleCode === 'EMPLOYEE' ? null : row.reporter_email || null,
    reporterCompanyId: isAnon ? null : row.reporter_company_id,
    reporterCompanyName: isAnon ? 'Dirahasiakan (Anonim)' : row.reporter_company_name || '-',
    targetCompanyId: row.target_company_id,
    targetCompanyName: row.target_company_name || '-',
    departmentId: row.department_id,
    departmentName: row.department_name || '-',
    assignedAdminId: row.assigned_admin_id,
    assignedManagerId: row.assigned_manager_id,
    assignedInvestigatorId: row.assigned_investigator_id,
    slaFirstResponseDue: row.sla_first_response_due,
    slaInvestigationDue: row.sla_investigation_due,
    slaResolutionDue: row.sla_resolution_due,
    firstRespondedAt: row.first_responded_at,
    resolvedAt: row.resolved_at,
    isOverdue: Boolean(row.is_overdue),
    isRecurring: Boolean(row.is_recurring),
    closedReason: row.closed_reason,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function canUserAccessReport(req: AuthenticatedRequest, report: ReportRow): boolean {
  if (req.anonymousTicket) {
    return req.anonymousTicket.reportId === report.id;
  }
  const user = req.authUser;
  if (!user) return false;

  if (user.roleCode === 'SUPERADMIN' || user.roleCode === 'OWNER') return true;

  if (user.roleCode === 'EMPLOYEE') {
    return !report.is_anonymous && report.reporter_user_id === user.id;
  }

  if (user.roleCode === 'ADMIN') {
    if (report.is_confidential && report.assigned_admin_id !== user.id) return false;
    if (user.companyId && report.target_company_id !== user.companyId && report.assigned_admin_id !== user.id) {
      // Admin without MGMT company scope only sees their company unless in Manajemen
      const db = getDb();
      const comp = db.prepare('SELECT code FROM companies WHERE id = ?').get(user.companyId) as
        | { code: string }
        | undefined;
      if (comp?.code !== 'MGMT') return false;
    }
    return true;
  }

  if (user.roleCode === 'MANAGER') {
    if (report.assigned_manager_id === user.id || report.assigned_investigator_id === user.id) return true;
    if (user.companyId && report.target_company_id === user.companyId) {
      if (user.departmentId && report.department_id && report.department_id !== user.departmentId) {
        return false;
      }
      return true;
    }
    return false;
  }

  return false;
}

// Create report (authenticated users only; employee privacy protected via pseudonymous account option)
router.post(
  '/',
  requireAuth,
  optionalUploadAttachments,
  (req: AuthenticatedRequest, res) => {
    const db = getDb();
    const title = sanitizeText(req.body?.title, 200);
    const description = sanitizeText(req.body?.description, 8000);
    const category = sanitizeText(req.body?.category, 60);
    const urgency = sanitizeText(req.body?.urgency, 20).toUpperCase();
    const isAnonymous = false;
    const isConfidential =
      req.body?.isConfidential === true ||
      req.body?.isConfidential === 'true' ||
      req.body?.isConfidential === '1';

    const targetCompanyId = Number(req.body?.targetCompanyId);
    const parsedReporterCompanyId = req.body?.reporterCompanyId ? Number(req.body.reporterCompanyId) : null;
    const reporterCompanyId =
      parsedReporterCompanyId && Number.isInteger(parsedReporterCompanyId) && parsedReporterCompanyId > 0
        ? parsedReporterCompanyId
        : null;
    const parsedDepartmentId = req.body?.departmentId ? Number(req.body.departmentId) : null;
    let departmentId =
      parsedDepartmentId && Number.isInteger(parsedDepartmentId) && parsedDepartmentId > 0
        ? parsedDepartmentId
        : null;

    let involvedCompanyIds: number[] = [];
    if (req.body?.involvedCompanyIds) {
      try {
        const raw =
          typeof req.body.involvedCompanyIds === 'string'
            ? JSON.parse(req.body.involvedCompanyIds)
            : req.body.involvedCompanyIds;
        if (Array.isArray(raw)) {
          involvedCompanyIds = raw.map(Number).filter((n) => Number.isInteger(n) && n > 0);
        }
      } catch {
        involvedCompanyIds = [];
      }
    }

    let recipients: Array<{
      recipientType: string;
      recipientLabel: string;
      recipientDepartmentId?: number | null;
    }> = [];
    if (req.body?.recipients) {
      try {
        const raw =
          typeof req.body.recipients === 'string' ? JSON.parse(req.body.recipients) : req.body.recipients;
        if (Array.isArray(raw)) {
          recipients = raw
            .filter((r) => r && typeof r.recipientType === 'string')
            .map((r) => ({
              recipientType: sanitizeText(r.recipientType, 30).toUpperCase(),
              recipientLabel: sanitizeText(r.recipientLabel || r.recipientType, 120),
              recipientDepartmentId: r.recipientDepartmentId ? Number(r.recipientDepartmentId) : null,
            }));
        }
      } catch {
        recipients = [];
      }
    }

    if (!title || description.length < 15) {
      res.status(400).json({ error: 'Judul laporan dan uraian masalah (minimal 15 karakter) wajib diisi.' });
      return;
    }
    if (!REPORT_CATEGORIES.includes(category as (typeof REPORT_CATEGORIES)[number])) {
      res.status(400).json({ error: 'Kategori laporan tidak valid.' });
      return;
    }
    if (!REPORT_URGENCIES.includes(urgency as (typeof REPORT_URGENCIES)[number])) {
      res.status(400).json({ error: 'Tingkat urgensi tidak valid.' });
      return;
    }
    if (!Number.isInteger(targetCompanyId) || targetCompanyId <= 0) {
      res.status(400).json({ error: 'Perusahaan tujuan laporan wajib dipilih.' });
      return;
    }

    const targetComp = db
      .prepare('SELECT id, name, is_active FROM companies WHERE id = ?')
      .get(targetCompanyId) as { id: number; name: string; is_active: number } | undefined;
    if (!targetComp || !targetComp.is_active) {
      res.status(400).json({ error: 'Perusahaan terlapor tidak ditemukan atau nonaktif.' });
      return;
    }

    // Validate departmentId & involvedCompanyIds against existing records to avoid FK errors
    if (departmentId) {
      const deptExists = db
        .prepare('SELECT id FROM departments WHERE id = ? AND company_id = ?')
        .get(departmentId, targetCompanyId) as { id: number } | undefined;
      if (!deptExists) {
        departmentId = null;
      }
    }

    if (involvedCompanyIds.length > 0) {
      const validIds = new Set(
        (db.prepare('SELECT id FROM companies WHERE is_active = 1').all() as Array<{ id: number }>).map((c) => c.id)
      );
      involvedCompanyIds = involvedCompanyIds.filter((id) => validIds.has(id));
    }

    // Deduplicate transparent client retries caused by proxy/network socket drops
    if (req.headers['x-retry-after-network-error'] === '1' && req.authUser) {
      const existingRecent = db
        .prepare(
          `
          SELECT r.*, c.name AS target_company_name, rc.name AS reporter_company_name,
                 d.name AS department_name, u.name AS reporter_name
          FROM reports r
          JOIN companies c ON c.id = r.target_company_id
          LEFT JOIN companies rc ON rc.id = r.reporter_company_id
          LEFT JOIN departments d ON d.id = r.department_id
          LEFT JOIN users u ON u.id = r.reporter_user_id
          WHERE r.reporter_user_id = ?
            AND r.target_company_id = ?
            AND r.title = ?
            AND r.description = ?
            AND r.created_at >= datetime('now', '-60 seconds')
          ORDER BY r.id DESC
          LIMIT 1
        `
        )
        .get(req.authUser.id, targetCompanyId, title, description) as unknown as ReportRow | undefined;

      if (existingRecent) {
        res.status(201).json({
          report: sanitizeReportForRole(existingRecent, req.authUser),
          anonymousPin: null,
        });
        return;
      }
    }

    const ticketNumber = generateTicketNumber();
    const rawPin: string | null = null;
    const pinHash: string | null = null;
    const sla = computeSlaDeadlines(category, urgency);

    // Recurring heuristic key
    const recurringGroupKey = `${targetCompanyId}:${category}:${title.toLowerCase().slice(0, 40)}`;
    const priorSimilar = db
      .prepare(
        `
        SELECT id FROM reports
        WHERE target_company_id = ? AND category = ?
          AND (recurring_group_key = ? OR lower(title) = lower(?))
        LIMIT 1
      `
      )
      .get(targetCompanyId, category, recurringGroupKey, title) as { id: number } | undefined;

    const ins = db
      .prepare(
        `
        INSERT INTO reports (
          ticket_number, title, description, category, urgency, status,
          is_anonymous, is_confidential, reporter_user_id, reporter_company_id,
          target_company_id, department_id, pin_hash,
          sla_first_response_due, sla_investigation_due, sla_resolution_due,
          is_recurring, recurring_group_key
        ) VALUES (?, ?, ?, ?, ?, 'BARU', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      )
      .run(
        ticketNumber,
        title,
        description,
        category,
        urgency,
        isAnonymous ? 1 : 0,
        isConfidential ? 1 : 0,
        isAnonymous ? null : req.authUser!.id,
        isAnonymous ? null : reporterCompanyId,
        targetCompanyId,
        departmentId,
        pinHash,
        sla.slaFirstResponseDue,
        sla.slaInvestigationDue,
        sla.slaResolutionDue,
        priorSimilar ? 1 : 0,
        recurringGroupKey
      );

    const reportId = Number(ins.lastInsertRowid);

    // Escrow encrypted identity separately for anonymous reports submitted by logged-in staff
    if (isAnonymous && req.authUser) {
      const escrowPayload = encryptSensitive(
        JSON.stringify({
          userId: req.authUser.id,
          name: req.authUser.name,
          email: req.authUser.email,
          companyId: req.authUser.companyId,
        })
      );
      db.prepare('INSERT INTO anonymous_identity_escrow (report_id, encrypted_payload) VALUES (?, ?)').run(
        reportId,
        escrowPayload
      );
    }

    // Involved companies (primary target + optional extra companies)
    const companyIdsSet = new Set<number>([targetCompanyId, ...involvedCompanyIds]);
    const compStmt = db.prepare(
      'INSERT OR IGNORE INTO report_companies (report_id, company_id, involvement_role) VALUES (?, ?, ?)'
    );
    for (const cid of companyIdsSet) {
      compStmt.run(reportId, cid, cid === targetCompanyId ? 'UTAMA' : 'TERKAIT');
    }

    // Recipients
    if (recipients.length === 0) {
      recipients = [{ recipientType: 'ADMIN', recipientLabel: 'Admin Penerima Laporan' }];
    }
    const recStmt = db.prepare(
      'INSERT INTO report_recipients (report_id, recipient_type, recipient_department_id, recipient_label) VALUES (?, ?, ?, ?)'
    );
    for (const rec of recipients) {
      recStmt.run(reportId, rec.recipientType, rec.recipientDepartmentId ?? null, rec.recipientLabel);
    }

    // Uploaded attachments
    const files = (req.files as Express.Multer.File[]) || [];
    const attStmt = db.prepare(
      `
      INSERT INTO report_attachments (
        report_id, uploaded_by_user_id, uploader_role, attachment_scope,
        original_filename, stored_filename, mime_type, file_size
      ) VALUES (?, ?, ?, 'EVIDENCE', ?, ?, ?, ?)
    `
    );
    for (const f of files) {
      attStmt.run(
        reportId,
        isAnonymous ? null : req.authUser?.id ?? null,
        isAnonymous ? 'ANONYMOUS' : req.authUser?.roleCode ?? 'EMPLOYEE',
        sanitizeText(f.originalname, 200),
        f.filename,
        f.mimetype,
        f.size
      );
    }

    // Status history
    db.prepare(
      `
      INSERT INTO report_status_histories (report_id, from_status, to_status, changed_by_user_id, changed_by_name, reason)
      VALUES (?, NULL, 'BARU', ?, ?, ?)
    `
    ).run(
      reportId,
      isAnonymous ? null : req.authUser?.id ?? null,
      isAnonymous ? 'Pelapor Anonim' : req.authUser?.name ?? 'Pelapor',
      'Laporan baru dikirimkan'
    );

    // Non-leaking notifications
    const notifiedRoles = new Set<string>(['SUPERADMIN', 'ADMIN']);
    for (const rec of recipients) {
      if (['OWNER', 'MANAGER', 'ADMIN'].includes(rec.recipientType)) {
        notifiedRoles.add(rec.recipientType);
      }
    }
    for (const roleTarget of notifiedRoles) {
      createNotification({
        roleTarget,
        companyId: roleTarget === 'MANAGER' ? targetCompanyId : null,
        type: 'NEW_REPORT',
        title: `Laporan Baru ${ticketNumber}`,
        message: `Laporan kategori ${category} (${urgency}) untuk ${targetComp.name} telah masuk.`,
        reportId,
      });
    }

    recordAuditLog({
      userId: isAnonymous ? null : req.authUser?.id ?? null,
      userEmail: isAnonymous ? null : req.authUser?.email ?? null,
      userRole: isAnonymous ? 'ANONYMOUS' : req.authUser?.roleCode ?? null,
      action: 'REPORT_CREATED',
      objectType: 'reports',
      objectId: reportId,
      companyId: targetCompanyId,
      metadata: { ticketNumber, category, urgency, isAnonymous },
      ipAddress: req.ip,
    });

    const created = db
      .prepare(
        `
        SELECT r.*, c.name AS target_company_name, rc.name AS reporter_company_name,
               d.name AS department_name, u.name AS reporter_name
        FROM reports r
        JOIN companies c ON c.id = r.target_company_id
        LEFT JOIN companies rc ON rc.id = r.reporter_company_id
        LEFT JOIN departments d ON d.id = r.department_id
        LEFT JOIN users u ON u.id = r.reporter_user_id
        WHERE r.id = ?
      `
      )
      .get(reportId) as unknown as ReportRow;

    res.status(201).json({
      report: sanitizeReportForRole(created, req.authUser),
      anonymousPin: rawPin, // Shown ONCE upon creation if anonymous
    });
  }
);

router.get('/', requireAuth, (req: AuthenticatedRequest, res) => {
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

  // Filters
  const companyIdsRaw = typeof req.query.companyIds === 'string' ? req.query.companyIds : '';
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

  if (req.query.departmentId) {
    conditions.push('r.department_id = ?');
    params.push(Number(req.query.departmentId));
  }
  if (req.query.category) {
    conditions.push('r.category = ?');
    params.push(String(req.query.category));
  }
  if (req.query.status) {
    conditions.push('r.status = ?');
    params.push(String(req.query.status));
  }
  if (req.query.urgency) {
    conditions.push('r.urgency = ?');
    params.push(String(req.query.urgency));
  }
  if (req.query.recipientType) {
    conditions.push(
      'EXISTS (SELECT 1 FROM report_recipients rr WHERE rr.report_id = r.id AND rr.recipient_type = ?)'
    );
    params.push(String(req.query.recipientType));
  }
  if (req.query.dateFrom) {
    conditions.push('date(r.created_at) >= date(?)');
    params.push(String(req.query.dateFrom));
  }
  if (req.query.dateTo) {
    conditions.push('date(r.created_at) <= date(?)');
    params.push(String(req.query.dateTo));
  }
  if (req.query.search) {
    const q = `%${String(req.query.search).trim()}%`;
    conditions.push('(r.ticket_number LIKE ? OR r.title LIKE ? OR r.description LIKE ?)');
    params.push(q, q, q);
  }

  const rows = db
    .prepare(
      `
      SELECT r.*, tc.name AS target_company_name, rc.name AS reporter_company_name,
             d.name AS department_name, u.name AS reporter_name, u.email AS reporter_email
      FROM reports r
      JOIN companies tc ON tc.id = r.target_company_id
      LEFT JOIN companies rc ON rc.id = r.reporter_company_id
      LEFT JOIN departments d ON d.id = r.department_id
      LEFT JOIN users u ON u.id = r.reporter_user_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY r.created_at DESC
      LIMIT 300
    `
    )
    .all(...params) as unknown as ReportRow[];

  res.json({
    reports: rows.map((row) => sanitizeReportForRole(row, actor)),
  });
});

router.get('/:id', requireAuthOrAnonymousTicket, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const row = db
    .prepare(
      `
      SELECT r.*, tc.name AS target_company_name, rc.name AS reporter_company_name,
             d.name AS department_name, u.name AS reporter_name, u.email AS reporter_email
      FROM reports r
      JOIN companies tc ON tc.id = r.target_company_id
      LEFT JOIN companies rc ON rc.id = r.reporter_company_id
      LEFT JOIN departments d ON d.id = r.department_id
      LEFT JOIN users u ON u.id = r.reporter_user_id
      WHERE r.id = ?
    `
    )
    .get(id) as unknown as ReportRow | undefined;

  if (!row) {
    res.status(404).json({ error: 'Laporan tidak ditemukan.' });
    return;
  }

  if (!canUserAccessReport(req, row)) {
    res.status(403).json({ error: 'Anda tidak memiliki izin melihat detail laporan ini.' });
    return;
  }

  if (req.authUser && row.is_confidential) {
    recordAuditLog({
      userId: req.authUser.id,
      userEmail: req.authUser.email,
      userRole: req.authUser.roleCode,
      action: 'CONFIDENTIAL_REPORT_VIEWED',
      objectType: 'reports',
      objectId: id,
      companyId: row.target_company_id,
      ipAddress: req.ip,
    });
  }

  const isReporterView = Boolean(req.anonymousTicket) || req.authUser?.roleCode === 'EMPLOYEE';

  const involvedCompanies = db
    .prepare(
      `
      SELECT c.id, c.name, c.code, rc.involvement_role
      FROM report_companies rc
      JOIN companies c ON c.id = rc.company_id
      WHERE rc.report_id = ?
    `
    )
    .all(id);

  const recipients = db
    .prepare('SELECT id, recipient_type, recipient_department_id, recipient_label FROM report_recipients WHERE report_id = ?')
    .all(id);

  const attachments = db
    .prepare(
      `
      SELECT id, attachment_scope, original_filename, mime_type, file_size, uploader_role, created_at
      FROM report_attachments
      WHERE report_id = ? ${isReporterView ? "AND attachment_scope != 'INVESTIGATION_INTERNAL'" : ''}
      ORDER BY created_at ASC
    `
    )
    .all(id);

  const messages = db
    .prepare(
      `
      SELECT id, sender_role, sender_display_name, is_internal_note, message, created_at
      FROM report_messages
      WHERE report_id = ? ${isReporterView ? 'AND is_internal_note = 0' : ''}
      ORDER BY created_at ASC
    `
    )
    .all(id);

  const histories = db
    .prepare(
      `
      SELECT id, from_status, to_status, changed_by_name, reason, created_at
      FROM report_status_histories
      WHERE report_id = ?
      ORDER BY created_at ASC
    `
    )
    .all(id);

  const investigation = isReporterView
    ? null
    : db
        .prepare(
          `
          SELECT inv.*, u.name AS investigator_name
          FROM investigations inv
          LEFT JOIN users u ON u.id = inv.investigator_user_id
          WHERE inv.report_id = ?
        `
        )
        .get(id) || null;

  const correctiveActions = db
    .prepare('SELECT * FROM corrective_actions WHERE report_id = ? ORDER BY created_at ASC')
    .all(id);

  const ratings = db
    .prepare('SELECT * FROM report_ratings WHERE report_id = ? ORDER BY created_at DESC')
    .all(id);

  const escalations = isReporterView
    ? []
    : db.prepare('SELECT * FROM escalations WHERE report_id = ? ORDER BY created_at DESC').all(id);

  const aiIntake = isReporterView
    ? null
    : db
        .prepare(
          "SELECT * FROM ai_analysis_results WHERE report_id = ? AND analysis_type = 'AI1_INTAKE' ORDER BY id DESC LIMIT 1"
        )
        .get(id) || null;

  res.json({
    report: sanitizeReportForRole(row, req.authUser),
    involvedCompanies,
    recipients,
    attachments,
    messages,
    histories,
    investigation,
    correctiveActions,
    ratings,
    escalations,
    aiIntake,
  });
});

router.post('/:id/messages', requireAuthOrAnonymousTicket, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const message = sanitizeText(req.body?.message, 4000);
  const requestedInternal = Boolean(req.body?.isInternalNote);

  if (!message) {
    res.status(400).json({ error: 'Isi pesan tidak boleh kosong.' });
    return;
  }

  const db = getDb();
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as unknown as ReportRow | undefined;
  if (!report) {
    res.status(404).json({ error: 'Laporan tidak ditemukan.' });
    return;
  }
  if (!canUserAccessReport(req, report)) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }

  const isReporter = Boolean(req.anonymousTicket) || req.authUser?.roleCode === 'EMPLOYEE';
  const isInternalNote = !isReporter && requestedInternal;

  const senderRole = req.anonymousTicket ? 'ANONYMOUS' : req.authUser!.roleCode;
  const senderDisplayName = req.anonymousTicket
    ? 'Pelapor Anonim'
    : req.authUser!.roleCode === 'EMPLOYEE' && report.is_anonymous
    ? 'Pelapor Anonim'
    : req.authUser!.name;

  const ins = db
    .prepare(
      `
      INSERT INTO report_messages (report_id, sender_user_id, sender_role, sender_display_name, is_internal_note, message)
      VALUES (?, ?, ?, ?, ?, ?)
    `
    )
    .run(
      id,
      req.anonymousTicket ? null : req.authUser!.id,
      senderRole,
      senderDisplayName,
      isInternalNote ? 1 : 0,
      message
    );

  // Set first_responded_at when staff replies publicly
  if (!isReporter && !isInternalNote && !report.first_responded_at) {
    db.prepare("UPDATE reports SET first_responded_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(
      id
    );
  } else {
    db.prepare("UPDATE reports SET updated_at = datetime('now') WHERE id = ?").run(id);
  }

  if (!isInternalNote) {
    if (isReporter) {
      createNotification({
        roleTarget: 'MANAGER',
        companyId: report.target_company_id,
        type: 'NEW_MESSAGE',
        title: `Pesan Baru pada ${report.ticket_number}`,
        message: 'Pelapor mengirimkan pesan tindak lanjut pada tiket.',
        reportId: id,
      });
    } else if (!report.is_anonymous && report.reporter_user_id) {
      createNotification({
        userId: report.reporter_user_id,
        type: 'NEW_REPLY',
        title: `Tanggapan Baru pada ${report.ticket_number}`,
        message: `${senderDisplayName} membalas laporan Anda.`,
        reportId: id,
      });
    }
  }

  recordAuditLog({
    userId: req.anonymousTicket ? null : req.authUser?.id ?? null,
    userEmail: req.anonymousTicket ? null : req.authUser?.email ?? null,
    userRole: senderRole,
    action: isInternalNote ? 'INTERNAL_NOTE_ADDED' : 'REPORT_MESSAGE_SENT',
    objectType: 'report_messages',
    objectId: Number(ins.lastInsertRowid),
    companyId: report.target_company_id,
    ipAddress: req.ip,
  });

  const created = db.prepare('SELECT * FROM report_messages WHERE id = ?').get(Number(ins.lastInsertRowid));
  res.status(201).json({ message: created });
});

router.post(
  '/:id/attachments',
  requireAuthOrAnonymousTicket,
  upload.array('attachments', 5),
  (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as unknown as ReportRow | undefined;
    if (!report) {
      res.status(404).json({ error: 'Laporan tidak ditemukan.' });
      return;
    }
    if (!canUserAccessReport(req, report)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const isReporter = Boolean(req.anonymousTicket) || req.authUser?.roleCode === 'EMPLOYEE';
    const rawScope = sanitizeText(req.body?.scope, 40).toUpperCase();
    const scope =
      !isReporter && ['INVESTIGATION', 'INVESTIGATION_INTERNAL', 'RESOLUTION'].includes(rawScope)
        ? rawScope
        : 'EVIDENCE';

    const files = (req.files as Express.Multer.File[]) || [];
    if (files.length === 0) {
      res.status(400).json({ error: 'Pilih minimal 1 file untuk diunggah.' });
      return;
    }

    const stmt = db.prepare(
      `
      INSERT INTO report_attachments (
        report_id, uploaded_by_user_id, uploader_role, attachment_scope,
        original_filename, stored_filename, mime_type, file_size
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `
    );
    const inserted: unknown[] = [];
    for (const f of files) {
      const info = stmt.run(
        id,
        req.anonymousTicket ? null : req.authUser?.id ?? null,
        req.anonymousTicket ? 'ANONYMOUS' : req.authUser!.roleCode,
        scope,
        sanitizeText(f.originalname, 200),
        f.filename,
        f.mimetype,
        f.size
      );
      inserted.push(
        db
          .prepare(
            'SELECT id, attachment_scope, original_filename, mime_type, file_size, uploader_role, created_at FROM report_attachments WHERE id = ?'
          )
          .get(Number(info.lastInsertRowid))
      );
    }
    res.status(201).json({ attachments: inserted });
  }
);

router.get('/:id/attachments/:attId/download', requireAuthOrAnonymousTicket, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const attId = Number(req.params.attId);
  const db = getDb();
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as unknown as ReportRow | undefined;
  if (!report || !canUserAccessReport(req, report)) {
    res.status(403).json({ error: 'Akses file ditolak.' });
    return;
  }

  const att = db
    .prepare('SELECT * FROM report_attachments WHERE id = ? AND report_id = ?')
    .get(attId, id) as
    | { id: number; original_filename: string; stored_filename: string; mime_type: string; attachment_scope: string }
    | undefined;
  if (!att) {
    res.status(404).json({ error: 'Lampiran tidak ditemukan.' });
    return;
  }

  const isReporter = Boolean(req.anonymousTicket) || req.authUser?.roleCode === 'EMPLOYEE';
  if (isReporter && att.attachment_scope === 'INVESTIGATION_INTERNAL') {
    res.status(403).json({ error: 'Dokumen internal investigasi tidak dapat diakses pelapor.' });
    return;
  }

  const resolvedPath = path.resolve(UPLOADS_DIR, att.stored_filename);
  if (!resolvedPath.startsWith(UPLOADS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
    res.status(404).json({ error: 'Berkas fisik tidak ditemukan.' });
    return;
  }

  res.download(resolvedPath, att.original_filename);
});

router.patch(
  '/:id/status',
  requireAuth,
  requireRole('SUPERADMIN', 'OWNER', 'MANAGER', 'ADMIN'),
  (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const actor = req.authUser!;
    const db = getDb();
    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as unknown as ReportRow | undefined;
    if (!report) {
      res.status(404).json({ error: 'Laporan tidak ditemukan.' });
      return;
    }
    if (!canUserAccessReport(req, report)) {
      res.status(403).json({ error: 'Akses laporan ditolak.' });
      return;
    }

    const nextStatus = sanitizeText(req.body?.status, 40).toUpperCase() as ReportStatus;
    const reason = sanitizeText(req.body?.reason, 500);
    const assignedManagerId =
      req.body?.assignedManagerId !== undefined
        ? req.body.assignedManagerId
          ? Number(req.body.assignedManagerId)
          : null
        : undefined;
    const assignedAdminId =
      req.body?.assignedAdminId !== undefined
        ? req.body.assignedAdminId
          ? Number(req.body.assignedAdminId)
          : null
        : undefined;
    const category = sanitizeText(req.body?.category, 60);
    const isConfidential =
      typeof req.body?.isConfidential === 'boolean' ? (req.body.isConfidential ? 1 : 0) : undefined;

    if (nextStatus) {
      if (!REPORT_STATUSES.includes(nextStatus)) {
        res.status(400).json({ error: 'Status tidak valid.' });
        return;
      }
      if ((nextStatus === 'DITOLAK' || nextStatus === 'SELESAI') && !reason) {
        res.status(400).json({ error: 'Alasan penyelesaian atau penolakan wajib diisi.' });
        return;
      }
      if (actor.roleCode === 'ADMIN' && ['SELESAI', 'DITOLAK'].includes(nextStatus)) {
        res.status(403).json({ error: 'Hanya Manager, Owner, atau Superadmin yang berwenang menutup/menolak laporan.' });
        return;
      }

      const isClosed = nextStatus === 'SELESAI' || nextStatus === 'DITOLAK';
      db.prepare(
        `
        UPDATE reports
        SET status = ?,
            first_responded_at = COALESCE(first_responded_at, datetime('now')),
            resolved_at = CASE WHEN ? = 1 THEN datetime('now') ELSE resolved_at END,
            closed_reason = CASE WHEN ? = 1 THEN ? ELSE closed_reason END,
            is_overdue = CASE WHEN ? = 1 THEN 0 ELSE is_overdue END,
            updated_at = datetime('now')
        WHERE id = ?
      `
      ).run(nextStatus, isClosed ? 1 : 0, isClosed ? 1 : 0, reason, isClosed ? 1 : 0, id);

      db.prepare(
        `
        INSERT INTO report_status_histories (report_id, from_status, to_status, changed_by_user_id, changed_by_name, reason)
        VALUES (?, ?, ?, ?, ?, ?)
      `
      ).run(id, report.status, nextStatus, actor.id, actor.name, reason || `Perubahan status ke ${nextStatus}`);

      if (!report.is_anonymous && report.reporter_user_id) {
        createNotification({
          userId: report.reporter_user_id,
          type: nextStatus === 'SELESAI' ? 'REPORT_COMPLETED' : 'STATUS_CHANGED',
          title: `Status Tiket ${report.ticket_number}: ${nextStatus}`,
          message: `Status laporan Anda diperbarui menjadi ${nextStatus}.`,
          reportId: id,
        });
      }

      recordAuditLog({
        userId: actor.id,
        userEmail: actor.email,
        userRole: actor.roleCode,
        action: 'REPORT_STATUS_CHANGED',
        objectType: 'reports',
        objectId: id,
        companyId: report.target_company_id,
        reason,
        metadata: { from: report.status, to: nextStatus },
        ipAddress: req.ip,
      });
    }

    if (assignedManagerId !== undefined) {
      db.prepare('UPDATE reports SET assigned_manager_id = ?, updated_at = datetime(\'now\') WHERE id = ?').run(
        assignedManagerId,
        id
      );
      if (assignedManagerId) {
        createNotification({
          userId: assignedManagerId,
          type: 'REPORT_ASSIGNED',
          title: `Penugasan Tiket ${report.ticket_number}`,
          message: `Anda ditugaskan menangani laporan ${report.ticket_number}.`,
          reportId: id,
        });
      }
      recordAuditLog({
        userId: actor.id,
        userEmail: actor.email,
        userRole: actor.roleCode,
        action: 'REPORT_ASSIGNED',
        objectType: 'reports',
        objectId: id,
        metadata: { assignedManagerId },
        ipAddress: req.ip,
      });
    }

    if (assignedAdminId !== undefined) {
      db.prepare('UPDATE reports SET assigned_admin_id = ? WHERE id = ?').run(assignedAdminId, id);
    }
    if (category && REPORT_CATEGORIES.includes(category as (typeof REPORT_CATEGORIES)[number])) {
      db.prepare('UPDATE reports SET category = ? WHERE id = ?').run(category, id);
    }
    if (isConfidential !== undefined) {
      db.prepare('UPDATE reports SET is_confidential = ? WHERE id = ?').run(isConfidential, id);
    }

    const updated = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as unknown as ReportRow;
    res.json({ report: sanitizeReportForRole(updated, actor) });
  }
);

router.post(
  '/:id/investigation',
  requireAuth,
  requireRole('SUPERADMIN', 'OWNER', 'MANAGER'),
  (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const actor = req.authUser!;
    const db = getDb();
    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as unknown as ReportRow | undefined;
    if (!report || !canUserAccessReport(req, report)) {
      res.status(403).json({ error: 'Akses investigasi ditolak.' });
      return;
    }

    const investigatorUserId = req.body?.investigatorUserId ? Number(req.body.investigatorUserId) : actor.id;
    const summary = sanitizeText(req.body?.summary, 4000);
    const findings = sanitizeText(req.body?.findings, 6000);
    const evidenceRequestNote = sanitizeText(req.body?.evidenceRequestNote, 2000);
    const invStatus = sanitizeText(req.body?.status, 40) || 'BERJALAN';

    db.prepare('UPDATE reports SET assigned_investigator_id = ? WHERE id = ?').run(investigatorUserId, id);

    db.prepare(
      `
      INSERT INTO investigations (report_id, investigator_user_id, summary, findings, evidence_request_note, status, started_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
      ON CONFLICT(report_id) DO UPDATE SET
        investigator_user_id = excluded.investigator_user_id,
        summary = excluded.summary,
        findings = excluded.findings,
        evidence_request_note = excluded.evidence_request_note,
        status = excluded.status,
        completed_at = CASE WHEN excluded.status = 'SELESAI' THEN datetime('now') ELSE completed_at END,
        updated_at = datetime('now')
    `
    ).run(id, investigatorUserId, summary, findings, evidenceRequestNote, invStatus);

    recordAuditLog({
      userId: actor.id,
      userEmail: actor.email,
      userRole: actor.roleCode,
      action: 'INVESTIGATION_UPDATED',
      objectType: 'investigations',
      objectId: id,
      companyId: report.target_company_id,
      ipAddress: req.ip,
    });

    const investigation = db.prepare('SELECT * FROM investigations WHERE report_id = ?').get(id);
    res.json({ investigation });
  }
);

router.post(
  '/:id/corrective-actions',
  requireAuth,
  requireRole('SUPERADMIN', 'OWNER', 'MANAGER'),
  (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const actor = req.authUser!;
    const db = getDb();
    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as unknown as ReportRow | undefined;
    if (!report || !canUserAccessReport(req, report)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const actionPlan = sanitizeText(req.body?.actionPlan, 2000);
    const picName = sanitizeText(req.body?.picName, 120);
    const targetDate = sanitizeText(req.body?.targetDate, 30);

    if (!actionPlan || !picName || !targetDate) {
      res.status(400).json({ error: 'Rencana tindakan korektif, penanggung jawab, dan target selesai wajib diisi.' });
      return;
    }

    const inv = db.prepare('SELECT id FROM investigations WHERE report_id = ?').get(id) as
      | { id: number }
      | undefined;

    const ins = db
      .prepare(
        `
        INSERT INTO corrective_actions (report_id, investigation_id, action_plan, pic_name, target_date, status)
        VALUES (?, ?, ?, ?, ?, 'TERJADWAL')
      `
      )
      .run(id, inv?.id ?? null, actionPlan, picName, targetDate);

    const created = db
      .prepare('SELECT * FROM corrective_actions WHERE id = ?')
      .get(Number(ins.lastInsertRowid));
    res.status(201).json({ correctiveAction: created });
  }
);

router.patch(
  '/:id/corrective-actions/:caId',
  requireAuth,
  requireRole('SUPERADMIN', 'OWNER', 'MANAGER'),
  (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const caId = Number(req.params.caId);
    const db = getDb();
    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as unknown as ReportRow | undefined;
    if (!report || !canUserAccessReport(req, report)) {
      res.status(403).json({ error: 'Akses ditolak.' });
      return;
    }

    const status = sanitizeText(req.body?.status, 30) || 'SELESAI';
    const completionEvidence = sanitizeText(req.body?.completionEvidence, 2000);

    db.prepare(
      `
      UPDATE corrective_actions
      SET status = ?,
          completion_evidence = ?,
          completed_at = CASE WHEN ? = 'SELESAI' THEN datetime('now') ELSE completed_at END
      WHERE id = ? AND report_id = ?
    `
    ).run(status, completionEvidence, status, caId, id);

    const updated = db.prepare('SELECT * FROM corrective_actions WHERE id = ?').get(caId);
    res.json({ correctiveAction: updated });
  }
);

router.post('/:id/rating', requireAuthOrAnonymousTicket, (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(id) as unknown as ReportRow | undefined;
  if (!report || !canUserAccessReport(req, report)) {
    res.status(403).json({ error: 'Akses penilaian ditolak.' });
    return;
  }
  if (!['SELESAI', 'DITOLAK'].includes(report.status)) {
    res.status(400).json({ error: 'Penilaian hanya dapat diberikan setelah laporan ditutup.' });
    return;
  }

  const rating = sanitizeText(req.body?.rating, 20).toUpperCase();
  const feedback = sanitizeText(req.body?.feedback, 2000);
  const reopenRequested = Boolean(req.body?.reopenRequested);
  const reopenReason = sanitizeText(req.body?.reopenReason, 1000);

  if (!['PUAS', 'NETRAL', 'TIDAK_PUAS'].includes(rating)) {
    res.status(400).json({ error: 'Nilai kepuasan harus PUAS, NETRAL, atau TIDAK_PUAS.' });
    return;
  }
  if (reopenRequested && !reopenReason) {
    res.status(400).json({ error: 'Alasan pengajuan pembukaan kembali laporan wajib diisi.' });
    return;
  }

  const ins = db
    .prepare(
      `
      INSERT INTO report_ratings (report_id, rating, feedback, reopen_requested, reopen_reason)
      VALUES (?, ?, ?, ?, ?)
    `
    )
    .run(id, rating, feedback, reopenRequested ? 1 : 0, reopenReason || null);

  if (reopenRequested) {
    db.prepare(
      "UPDATE reports SET status = 'DIBUKA_KEMBALI', is_recurring = 1, updated_at = datetime('now') WHERE id = ?"
    ).run(id);
    db.prepare(
      `
      INSERT INTO report_status_histories (report_id, from_status, to_status, changed_by_user_id, changed_by_name, reason)
      VALUES (?, ?, 'DIBUKA_KEMBALI', ?, ?, ?)
    `
    ).run(
      id,
      report.status,
      req.anonymousTicket ? null : req.authUser?.id ?? null,
      req.anonymousTicket ? 'Pelapor Anonim' : req.authUser?.name ?? 'Pelapor',
      `Permintaan buka kembali: ${reopenReason}`
    );

    createNotification({
      roleTarget: 'OWNER',
      type: 'REOPEN_REQUEST',
      title: `Laporan Dibuka Kembali: ${report.ticket_number}`,
      message: `Pelapor mengajukan pembukaan kembali tiket ${report.ticket_number} karena ketidakpuasan penyelesaian.`,
      reportId: id,
    });
  }

  const saved = db.prepare('SELECT * FROM report_ratings WHERE id = ?').get(Number(ins.lastInsertRowid));
  res.status(201).json({ rating: saved });
});

// Extraordinary Break-Glass Anonymous Identity Access (logged immutably)
router.post(
  '/:id/break-glass',
  requireAuth,
  requirePermission('anonymous.break_glass'),
  (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const reason = sanitizeText(req.body?.reason, 1000);
    if (reason.length < 20) {
      res.status(400).json({ error: 'Alasan tertulis minimal 20 karakter wajib dicantumkan untuk prosedur khusus.' });
      return;
    }

    const db = getDb();
    const report = db.prepare('SELECT id, is_anonymous FROM reports WHERE id = ?').get(id) as
      | { id: number; is_anonymous: number }
      | undefined;
    if (!report || !report.is_anonymous) {
      res.status(400).json({ error: 'Laporan ini bukan laporan anonim.' });
      return;
    }

    const ins = db
      .prepare(
        `
        INSERT INTO anonymous_break_glass_requests (report_id, requested_by_user_id, reason)
        VALUES (?, ?, ?)
      `
      )
      .run(id, req.authUser!.id, reason);

    recordAuditLog({
      userId: req.authUser!.id,
      userEmail: req.authUser!.email,
      userRole: req.authUser!.roleCode,
      action: 'ANONYMOUS_BREAK_GLASS_REQUESTED',
      objectType: 'reports',
      objectId: id,
      reason,
      ipAddress: req.ip,
    });

    res.status(201).json({ requestId: Number(ins.lastInsertRowid), status: 'MENUNGGU_PERSETUJUAN' });
  }
);

router.post(
  '/:id/break-glass/:reqId/approve',
  requireAuth,
  requireRole('SUPERADMIN', 'OWNER'),
  (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const reqId = Number(req.params.reqId);
    const db = getDb();

    const bgReq = db
      .prepare('SELECT * FROM anonymous_break_glass_requests WHERE id = ? AND report_id = ?')
      .get(reqId, id) as
      | { id: number; requested_by_user_id: number; reason: string; status: string }
      | undefined;
    if (!bgReq || bgReq.status !== 'MENUNGGU_PERSETUJUAN') {
      res.status(404).json({ error: 'Permintaan akses luar biasa tidak ditemukan atau sudah diproses.' });
      return;
    }
    if (bgReq.requested_by_user_id === req.authUser!.id) {
      res.status(403).json({ error: 'Persetujuan harus diberikan oleh pejabat berwenang lain (dual-control).' });
      return;
    }

    db.prepare(
      "UPDATE anonymous_break_glass_requests SET status = 'DISETUJUI', approved_by_user_id = ?, resolved_at = datetime('now') WHERE id = ?"
    ).run(req.authUser!.id, reqId);

    recordAuditLog({
      userId: req.authUser!.id,
      userEmail: req.authUser!.email,
      userRole: req.authUser!.roleCode,
      action: 'ANONYMOUS_IDENTITY_BREAK_GLASS',
      objectType: 'reports',
      objectId: id,
      reason: bgReq.reason,
      metadata: { requestId: reqId },
      ipAddress: req.ip,
    });

    const escrow = db
      .prepare('SELECT encrypted_payload FROM anonymous_identity_escrow WHERE report_id = ?')
      .get(id) as { encrypted_payload: string } | undefined;
    if (!escrow) {
      res.json({ identity: null, message: 'Pelapor mengirim tanpa akun login (anonim murni).' });
      return;
    }
    try {
      const identity = JSON.parse(decryptSensitive(escrow.encrypted_payload));
      res.json({ identity });
    } catch {
      res.status(500).json({ error: 'Kunci dekripsi escrow tidak tersedia pada sesi server ini.' });
    }
  }
);

// Permanent Report Deletion (Superadmin Only)
router.delete('/:id', requireAuth, requireRole('SUPERADMIN'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID laporan tidak valid.' });
    return;
  }

  const db = getDb();
  const report = db
    .prepare('SELECT id, ticket_number, title, target_company_id FROM reports WHERE id = ?')
    .get(id) as
    | { id: number; ticket_number: string; title: string; target_company_id: number }
    | undefined;

  if (!report) {
    res.status(404).json({ error: 'Laporan tidak ditemukan.' });
    return;
  }

  const reason = sanitizeText(req.body?.reason, 300) || 'Dihapus permanen oleh Superadmin';
  const attachments = db
    .prepare('SELECT stored_filename FROM report_attachments WHERE report_id = ?')
    .all(id) as Array<{ stored_filename: string }>;

  db.prepare('DELETE FROM reports WHERE id = ?').run(id);

  // Safely clean up attachment files within UPLOADS_DIR
  const uploadsRoot = path.resolve(UPLOADS_DIR);
  for (const att of attachments) {
    if (!att.stored_filename) continue;
    const resolved = path.resolve(uploadsRoot, path.basename(att.stored_filename));
    if (resolved.startsWith(uploadsRoot + path.sep) && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
      } catch {
        // ignore filesystem cleanup failure
      }
    }
  }

  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: 'REPORT_DELETED',
    objectType: 'reports',
    objectId: id,
    companyId: report.target_company_id,
    reason,
    metadata: {
      ticketNumber: report.ticket_number,
      title: report.title,
      attachmentsRemoved: attachments.length,
    },
    ipAddress: req.ip,
  });

  res.json({
    ok: true,
    deletedId: id,
    ticketNumber: report.ticket_number,
  });
});

export default router;
