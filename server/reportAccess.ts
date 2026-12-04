import { getDb } from './db.ts';
import type { AuthUser } from './types.ts';

export const OWNER_RECIPIENT_EXISTS_SQL = (alias = 'r'): string =>
  `EXISTS (SELECT 1 FROM report_recipients rr_owner WHERE rr_owner.report_id = ${alias}.id AND rr_owner.recipient_type = 'OWNER')`;

export const NOT_OWNER_RECIPIENT_SQL = (alias = 'r'): string =>
  `NOT ${OWNER_RECIPIENT_EXISTS_SQL(alias)}`;

export function isOwnerLevelReport(reportId: number): boolean {
  const db = getDb();
  const row = db
    .prepare("SELECT 1 AS found FROM report_recipients WHERE report_id = ? AND recipient_type = 'OWNER' LIMIT 1")
    .get(reportId) as { found: number } | undefined;
  return Boolean(row);
}

export interface AccessibleReportShape {
  id: number;
  is_anonymous: number;
  is_confidential: number;
  reporter_user_id: number | null;
  target_company_id: number;
  department_id: number | null;
  assigned_admin_id: number | null;
  assigned_manager_id: number | null;
  assigned_investigator_id: number | null;
}

/**
 * Role-based visibility rules:
 * - SUPERADMIN & OWNER: full access to Owner-level, Manager-level, and all unit reports + AI analyses.
 * - MANAGER: ONLY non-Owner reports in their company/department (or assigned), excluding non-assigned confidential reports.
 * - ADMIN: ONLY non-Owner reports in their company (or all companies if MGMT), excluding non-assigned confidential reports.
 * - EMPLOYEE: ONLY their own non-anonymous reports.
 */
export function buildRoleReportScope(
  actor: AuthUser,
  alias = 'r'
): { conditions: string[]; params: Array<string | number> } {
  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (actor.roleCode === 'SUPERADMIN' || actor.roleCode === 'OWNER') {
    return { conditions, params };
  }

  if (actor.roleCode === 'EMPLOYEE') {
    conditions.push(`${alias}.is_anonymous = 0 AND ${alias}.reporter_user_id = ?`);
    params.push(actor.id);
    return { conditions, params };
  }

  // Strictly isolate Owner-level reports so ONLY OWNER and SUPERADMIN can access them
  conditions.push(NOT_OWNER_RECIPIENT_SQL(alias));

  if (actor.roleCode === 'ADMIN') {
    conditions.push(`(${alias}.is_confidential = 0 OR ${alias}.assigned_admin_id = ?)`);
    params.push(actor.id);
    if (actor.companyId) {
      const db = getDb();
      const comp = db.prepare('SELECT code FROM companies WHERE id = ?').get(actor.companyId) as
        | { code: string }
        | undefined;
      if (comp?.code !== 'MGMT') {
        conditions.push(`(${alias}.target_company_id = ? OR ${alias}.assigned_admin_id = ?)`);
        params.push(actor.companyId, actor.id);
      }
    }
    return { conditions, params };
  }

  if (actor.roleCode === 'MANAGER') {
    conditions.push(
      `(${alias}.is_confidential = 0 OR ${alias}.assigned_manager_id = ? OR ${alias}.assigned_investigator_id = ?)`
    );
    params.push(actor.id, actor.id);

    if (actor.companyId && actor.departmentId) {
      conditions.push(
        `((${alias}.target_company_id = ? AND (${alias}.department_id IS NULL OR ${alias}.department_id = ?)) OR ${alias}.assigned_manager_id = ? OR ${alias}.assigned_investigator_id = ?)`
      );
      params.push(actor.companyId, actor.departmentId, actor.id, actor.id);
    } else if (actor.companyId) {
      conditions.push(
        `(${alias}.target_company_id = ? OR ${alias}.assigned_manager_id = ? OR ${alias}.assigned_investigator_id = ?)`
      );
      params.push(actor.companyId, actor.id, actor.id);
    } else {
      conditions.push(`(${alias}.assigned_manager_id = ? OR ${alias}.assigned_investigator_id = ?)`);
      params.push(actor.id, actor.id);
    }
    return { conditions, params };
  }

  conditions.push('1 = 0');
  return { conditions, params };
}

export function canActorAccessReport(actor: AuthUser, report: AccessibleReportShape): boolean {
  if (actor.roleCode === 'SUPERADMIN' || actor.roleCode === 'OWNER') return true;

  if (actor.roleCode === 'EMPLOYEE') {
    return !report.is_anonymous && report.reporter_user_id === actor.id;
  }

  // Strictly block Owner-level reports for ADMIN and MANAGER
  if (isOwnerLevelReport(report.id)) {
    return false;
  }

  if (actor.roleCode === 'ADMIN') {
    if (report.is_confidential && report.assigned_admin_id !== actor.id) return false;
    if (actor.companyId && report.target_company_id !== actor.companyId && report.assigned_admin_id !== actor.id) {
      const db = getDb();
      const comp = db.prepare('SELECT code FROM companies WHERE id = ?').get(actor.companyId) as
        | { code: string }
        | undefined;
      if (comp?.code !== 'MGMT') return false;
    }
    return true;
  }

  if (actor.roleCode === 'MANAGER') {
    if (
      report.is_confidential &&
      report.assigned_manager_id !== actor.id &&
      report.assigned_investigator_id !== actor.id
    ) {
      return false;
    }
    if (report.assigned_manager_id === actor.id || report.assigned_investigator_id === actor.id) return true;
    if (actor.companyId && report.target_company_id === actor.companyId) {
      if (actor.departmentId && report.department_id && report.department_id !== actor.departmentId) {
        return false;
      }
      return true;
    }
    return false;
  }

  return false;
}
