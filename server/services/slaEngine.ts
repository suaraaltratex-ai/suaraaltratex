import { getDb } from '../db.ts';
import { isOwnerLevelReport } from '../reportAccess.ts';

export function createNotification(params: {
  userId?: number | null;
  roleTarget?: string | null;
  companyId?: number | null;
  type: string;
  title: string;
  message: string;
  reportId?: number | null;
}): void {
  try {
    const db = getDb();
    db.prepare(
      `
      INSERT INTO notifications (user_id, role_target, company_id, type, title, message, report_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `
    ).run(
      params.userId ?? null,
      params.roleTarget ?? null,
      params.companyId ?? null,
      params.type,
      params.title,
      params.message,
      params.reportId ?? null
    );
  } catch (err) {
    console.error('Failed to create notification:', err);
  }
}

export function computeSlaDeadlines(category: string, urgency: string, baseDate = new Date()) {
  const db = getDb();
  const specific = db
    .prepare('SELECT * FROM sla_rules WHERE category = ? AND urgency = ? AND is_active = 1')
    .get(category, urgency) as
    | {
        first_response_hours: number;
        investigation_hours: number;
        resolution_hours: number;
      }
    | undefined;

  const fallback =
    specific ||
    (db
      .prepare("SELECT * FROM sla_rules WHERE category = 'ALL' AND urgency = ? AND is_active = 1")
      .get(urgency) as
      | {
          first_response_hours: number;
          investigation_hours: number;
          resolution_hours: number;
        }
      | undefined);

  const firstHours = fallback?.first_response_hours ?? 24;
  const invHours = fallback?.investigation_hours ?? 72;
  const resHours = fallback?.resolution_hours ?? 168;

  const addHours = (h: number) => new Date(baseDate.getTime() + h * 3600 * 1000).toISOString();

  return {
    slaFirstResponseDue: addHours(firstHours),
    slaInvestigationDue: addHours(invHours),
    slaResolutionDue: addHours(resHours),
  };
}

export function evaluateSlaAndEscalations(): { evaluated: number; escalated: number; reminded: number } {
  const db = getDb();
  const now = new Date();
  const nowIso = now.toISOString();

  const openReports = db
    .prepare(
      `
      SELECT id, ticket_number, title, category, urgency, status, target_company_id,
             sla_first_response_due, sla_resolution_due, first_responded_at, is_overdue
      FROM reports
      WHERE status NOT IN ('SELESAI', 'DITOLAK')
    `
    )
    .all() as Array<{
    id: number;
    ticket_number: string;
    title: string;
    category: string;
    urgency: string;
    status: string;
    target_company_id: number;
    sla_first_response_due: string | null;
    sla_resolution_due: string | null;
    first_responded_at: string | null;
    is_overdue: number;
  }>;

  let escalated = 0;
  let reminded = 0;

  for (const rep of openReports) {
    const ownerOnly = isOwnerLevelReport(rep.id);
    const rule =
      (db
        .prepare('SELECT * FROM sla_rules WHERE category = ? AND urgency = ? AND is_active = 1')
        .get(rep.category, rep.urgency) as { reminder_before_hours: number; auto_escalate_to_owner: number } | undefined) ||
      (db
        .prepare("SELECT * FROM sla_rules WHERE category = 'ALL' AND urgency = ? AND is_active = 1")
        .get(rep.urgency) as { reminder_before_hours: number; auto_escalate_to_owner: number } | undefined);

    const reminderHours = rule?.reminder_before_hours ?? 4;
    const autoEscalateToOwner = Boolean(rule?.auto_escalate_to_owner ?? 1);

    // 1. Check overdue first response or resolution
    const firstBreached =
      !rep.first_responded_at &&
      rep.sla_first_response_due &&
      rep.sla_first_response_due < nowIso;

    const resolutionBreached =
      rep.sla_resolution_due && rep.sla_resolution_due < nowIso;

    if (firstBreached || resolutionBreached) {
      if (!rep.is_overdue) {
        db.prepare('UPDATE reports SET is_overdue = 1, updated_at = ? WHERE id = ?').run(nowIso, rep.id);
      }

      const existingEscalation = db
        .prepare('SELECT id FROM escalations WHERE report_id = ?')
        .get(rep.id) as { id: number } | undefined;

      if (!existingEscalation) {
        const reason = firstBreached
          ? 'Batas waktu tanggapan pertama terlewati tanpa respons unit kerja.'
          : 'Batas waktu penyelesaian laporan terlewati (SLA Overdue).';

        const targetRole = ownerOnly || autoEscalateToOwner ? 'OWNER' : 'MANAGER';
        const escalatedFromRole = ownerOnly ? 'OWNER' : 'MANAGER';

        db.prepare(
          `
          INSERT INTO escalations (report_id, escalation_level, escalated_from_role, escalated_to_role, reason, triggered_by)
          VALUES (?, 1, ?, ?, ?, 'SLA_ENGINE')
        `
        ).run(rep.id, escalatedFromRole, targetRole, reason);

        createNotification({
          roleTarget: targetRole,
          companyId: targetRole === 'MANAGER' ? rep.target_company_id : null,
          type: 'ESCALATION',
          title: `Eskalasi SLA: ${rep.ticket_number}`,
          message: `Tiket ${rep.ticket_number} (${rep.category}) melewati tenggat SLA dan dieskalasikan ke ${targetRole}.`,
          reportId: rep.id,
        });

        createNotification({
          roleTarget: 'SUPERADMIN',
          type: 'SLA_OVERDUE',
          title: `Keterlambatan SLA: ${rep.ticket_number}`,
          message: `Tiket ${rep.ticket_number} melewati batas waktu SLA (${reason}).`,
          reportId: rep.id,
        });

        escalated++;
      }
    } else if (rep.sla_resolution_due) {
      // 2. Check reminder window
      const dueMs = new Date(rep.sla_resolution_due).getTime();
      const diffHours = (dueMs - now.getTime()) / (3600 * 1000);
      if (diffHours > 0 && diffHours <= reminderHours) {
        const alreadyReminded = db
          .prepare("SELECT id FROM notifications WHERE report_id = ? AND type = 'SLA_REMINDER'")
          .get(rep.id) as { id: number } | undefined;
        if (!alreadyReminded) {
          createNotification({
            roleTarget: ownerOnly ? 'OWNER' : 'MANAGER',
            companyId: ownerOnly ? null : rep.target_company_id,
            type: 'SLA_REMINDER',
            title: `Pengingat Tenggat SLA: ${rep.ticket_number}`,
            message: `Tiket ${rep.ticket_number} mendekati tenggat penyelesaian dalam ${Math.ceil(diffHours)} jam.`,
            reportId: rep.id,
          });
          reminded++;
        }
      }
    }
  }

  return { evaluated: openReports.length, escalated, reminded };
}
