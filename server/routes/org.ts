import { Router } from 'express';
import { getUiAppearanceFromDb } from '../appearance.ts';
import { getDb } from '../db.ts';
import {
  type AuthenticatedRequest,
  hashSecret,
  recordAuditLog,
  requireAuth,
  requirePermission,
  requireRole,
  sanitizeText,
} from '../security.ts';
import { ROLES, type RoleCode } from '../types.ts';

const router = Router();

// Public company & department directory for registration and report forms
router.get('/public-directory', (_req, res) => {
  const db = getDb();
  const companies = db
    .prepare(
      `
      SELECT id, code, name, unit_type, is_active, show_on_frontend,
             frontend_badge, frontend_description, contact_info
      FROM companies
      WHERE is_active = 1
      ORDER BY id ASC
    `
    )
    .all();
  const departments = db
    .prepare(
      `
      SELECT d.id, d.company_id, d.code, d.name
      FROM departments d
      JOIN companies c ON c.id = d.company_id
      WHERE d.is_active = 1 AND c.is_active = 1
      ORDER BY d.company_id ASC, d.name ASC
    `
    )
    .all();
  const specialSetting = db
    .prepare("SELECT value_json FROM system_settings WHERE key = 'special_recipients'")
    .get() as { value_json: string } | undefined;

  res.json({
    companies,
    departments,
    specialRecipients: specialSetting ? JSON.parse(specialSetting.value_json) : [],
  });
});

// Public frontend appearance configuration (safe display settings only)
router.get('/public-appearance', (_req, res) => {
  res.json({ appearance: getUiAppearanceFromDb() });
});

router.get('/companies', requireAuth, (_req, res) => {
  const db = getDb();
  const rows = db
    .prepare(
      `
      SELECT c.id, c.code, c.name, c.unit_type, c.is_active,
             c.show_on_frontend, c.frontend_badge, c.frontend_description, c.contact_info,
             c.created_at, c.deactivated_at,
             (SELECT COUNT(*) FROM departments d WHERE d.company_id = c.id AND d.is_active = 1) AS department_count,
             (SELECT COUNT(*) FROM users u WHERE u.company_id = c.id AND u.is_active = 1) AS user_count,
             (SELECT COUNT(*) FROM reports r WHERE r.target_company_id = c.id) AS report_count
      FROM companies c
      ORDER BY c.id ASC
    `
    )
    .all();
  res.json({ companies: rows });
});

router.post('/companies', requireAuth, requirePermission('org.manage'), (req: AuthenticatedRequest, res) => {
  const code = sanitizeText(req.body?.code, 20).toUpperCase();
  const name = sanitizeText(req.body?.name, 120);
  const unitType = req.body?.unit_type === 'UNIT_GRUP' ? 'UNIT_GRUP' : 'PERUSAHAAN';
  const showOnFrontend = req.body?.show_on_frontend === false ? 0 : 1;
  const frontendBadge = sanitizeText(req.body?.frontend_badge, 60);
  const frontendDescription = sanitizeText(req.body?.frontend_description, 300);
  const contactInfo = sanitizeText(req.body?.contact_info, 160);

  if (!code || !name) {
    res.status(400).json({ error: 'Kode dan nama perusahaan wajib diisi.' });
    return;
  }

  const db = getDb();
  const dup = db
    .prepare('SELECT id FROM companies WHERE code = ? OR name = ?')
    .get(code, name) as { id: number } | undefined;
  if (dup) {
    res.status(409).json({ error: 'Kode atau nama perusahaan sudah terdaftar.' });
    return;
  }

  const ins = db
    .prepare(
      `
      INSERT INTO companies (
        code, name, unit_type, is_active, show_on_frontend,
        frontend_badge, frontend_description, contact_info
      ) VALUES (?, ?, ?, 1, ?, ?, ?, ?)
    `
    )
    .run(code, name, unitType, showOnFrontend, frontendBadge, frontendDescription, contactInfo);
  const companyId = Number(ins.lastInsertRowid);

  // Provision baseline departments automatically for new company
  const defaultDepts = [
    ['OPS', 'Operasional'],
    ['HRD', 'HRD'],
    ['FIN', 'Keuangan'],
    ['ADM', 'Administrasi'],
  ];
  const deptStmt = db.prepare(
    'INSERT OR IGNORE INTO departments (company_id, code, name, is_active) VALUES (?, ?, ?, 1)'
  );
  for (const [dCode, dName] of defaultDepts) {
    deptStmt.run(companyId, dCode, dName);
  }

  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: 'COMPANY_CREATED',
    objectType: 'companies',
    objectId: companyId,
    companyId,
    metadata: { code, name, unitType, showOnFrontend, frontendBadge },
    ipAddress: req.ip,
  });

  const created = db.prepare('SELECT * FROM companies WHERE id = ?').get(companyId);
  res.status(201).json({ company: created });
});

router.patch('/companies/:id', requireAuth, requirePermission('org.manage'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM companies WHERE id = ?').get(id) as
    | { id: number; code: string; name: string; is_active: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Perusahaan tidak ditemukan.' });
    return;
  }

  const code = req.body?.code !== undefined ? sanitizeText(req.body.code, 20).toUpperCase() : undefined;
  const name = req.body?.name !== undefined ? sanitizeText(req.body.name, 120) : undefined;
  const unitType =
    req.body?.unit_type === 'UNIT_GRUP'
      ? 'UNIT_GRUP'
      : req.body?.unit_type === 'PERUSAHAAN'
      ? 'PERUSAHAAN'
      : undefined;
  const hasShowOnFrontend = typeof req.body?.show_on_frontend === 'boolean';
  const hasBadge = typeof req.body?.frontend_badge === 'string';
  const hasDesc = typeof req.body?.frontend_description === 'string';
  const hasContact = typeof req.body?.contact_info === 'string';
  const hasIsActive = typeof req.body?.is_active === 'boolean';

  if (code && code !== existing.code) {
    const dupCode = db.prepare('SELECT id FROM companies WHERE code = ? AND id != ?').get(code, id);
    if (dupCode) {
      res.status(409).json({ error: 'Kode perusahaan sudah digunakan unit lain.' });
      return;
    }
    db.prepare('UPDATE companies SET code = ? WHERE id = ?').run(code, id);
  }

  if (name && name !== existing.name) {
    const dupName = db.prepare('SELECT id FROM companies WHERE name = ? AND id != ?').get(name, id);
    if (dupName) {
      res.status(409).json({ error: 'Nama perusahaan sudah digunakan unit lain.' });
      return;
    }
    db.prepare('UPDATE companies SET name = ? WHERE id = ?').run(name, id);
  }

  if (unitType) {
    db.prepare('UPDATE companies SET unit_type = ? WHERE id = ?').run(unitType, id);
  }
  if (hasShowOnFrontend) {
    db.prepare('UPDATE companies SET show_on_frontend = ? WHERE id = ?').run(req.body.show_on_frontend ? 1 : 0, id);
  }
  if (hasBadge) {
    db.prepare('UPDATE companies SET frontend_badge = ? WHERE id = ?').run(sanitizeText(req.body.frontend_badge, 60), id);
  }
  if (hasDesc) {
    db.prepare('UPDATE companies SET frontend_description = ? WHERE id = ?').run(
      sanitizeText(req.body.frontend_description, 300),
      id
    );
  }
  if (hasContact) {
    db.prepare('UPDATE companies SET contact_info = ? WHERE id = ?').run(sanitizeText(req.body.contact_info, 160), id);
  }

  if (hasIsActive) {
    const nextActive = req.body.is_active ? 1 : 0;
    db.prepare(
      "UPDATE companies SET is_active = ?, deactivated_at = CASE WHEN ? = 0 THEN datetime('now') ELSE NULL END WHERE id = ?"
    ).run(nextActive, nextActive, id);

    recordAuditLog({
      userId: req.authUser!.id,
      userEmail: req.authUser!.email,
      userRole: req.authUser!.roleCode,
      action: nextActive ? 'COMPANY_ACTIVATED' : 'COMPANY_DEACTIVATED',
      objectType: 'companies',
      objectId: id,
      companyId: id,
      reason: sanitizeText(req.body?.reason, 300) || (nextActive ? 'Aktivasi ulang perusahaan' : 'Soft delete perusahaan'),
      ipAddress: req.ip,
    });
  } else {
    recordAuditLog({
      userId: req.authUser!.id,
      userEmail: req.authUser!.email,
      userRole: req.authUser!.roleCode,
      action: 'COMPANY_UPDATED',
      objectType: 'companies',
      objectId: id,
      companyId: id,
      metadata: {
        name: name || existing.name,
        showOnFrontend: hasShowOnFrontend ? req.body.show_on_frontend : undefined,
      },
      ipAddress: req.ip,
    });
  }

  const updated = db.prepare('SELECT * FROM companies WHERE id = ?').get(id);
  res.json({ company: updated });
});

router.get('/departments', requireAuth, (req, res) => {
  const companyId = req.query.companyId ? Number(req.query.companyId) : null;
  const db = getDb();
  const rows = companyId
    ? db
        .prepare(
          `
          SELECT d.*, c.name AS company_name
          FROM departments d
          JOIN companies c ON c.id = d.company_id
          WHERE d.company_id = ?
          ORDER BY d.name ASC
        `
        )
        .all(companyId)
    : db
        .prepare(
          `
          SELECT d.*, c.name AS company_name
          FROM departments d
          JOIN companies c ON c.id = d.company_id
          ORDER BY c.id ASC, d.name ASC
        `
        )
        .all();
  res.json({ departments: rows });
});

router.post('/departments', requireAuth, requirePermission('org.manage'), (req: AuthenticatedRequest, res) => {
  const companyId = Number(req.body?.companyId);
  const code = sanitizeText(req.body?.code, 20).toUpperCase();
  const name = sanitizeText(req.body?.name, 100);

  if (!companyId || !code || !name) {
    res.status(400).json({ error: 'Perusahaan, kode, dan nama departemen wajib diisi.' });
    return;
  }

  const db = getDb();
  const ins = db
    .prepare('INSERT INTO departments (company_id, code, name, is_active) VALUES (?, ?, ?, 1)')
    .run(companyId, code, name);

  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: 'DEPARTMENT_CREATED',
    objectType: 'departments',
    objectId: Number(ins.lastInsertRowid),
    companyId,
    metadata: { code, name },
    ipAddress: req.ip,
  });

  const dept = db.prepare('SELECT * FROM departments WHERE id = ?').get(Number(ins.lastInsertRowid));
  res.status(201).json({ department: dept });
});

router.patch('/departments/:id', requireAuth, requirePermission('org.manage'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM departments WHERE id = ?').get(id) as
    | { id: number; company_id: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Departemen tidak ditemukan.' });
    return;
  }
  const name = sanitizeText(req.body?.name, 100);
  if (name) {
    db.prepare('UPDATE departments SET name = ? WHERE id = ?').run(name, id);
  }
  if (typeof req.body?.is_active === 'boolean') {
    db.prepare('UPDATE departments SET is_active = ? WHERE id = ?').run(req.body.is_active ? 1 : 0, id);
  }
  const updated = db.prepare('SELECT * FROM departments WHERE id = ?').get(id);
  res.json({ department: updated });
});

router.get('/users', requireAuth, (req: AuthenticatedRequest, res) => {
  const actor = req.authUser!;
  if (!['SUPERADMIN', 'OWNER', 'ADMIN', 'MANAGER'].includes(actor.roleCode)) {
    res.status(403).json({ error: 'Akses daftar pengguna ditolak.' });
    return;
  }

  const db = getDb();
  let query = `
    SELECT u.id, u.name, u.email, u.role_code, u.company_id, c.name AS company_name,
           u.department_id, d.name AS department_name, u.job_title, u.is_active,
           u.mfa_enabled, u.created_at, u.last_login_at
    FROM users u
    LEFT JOIN companies c ON c.id = u.company_id
    LEFT JOIN departments d ON d.id = u.department_id
  `;
  const params: Array<string | number> = [];

  if (actor.roleCode === 'MANAGER') {
    if (actor.companyId) {
      query += ' WHERE u.company_id = ? AND u.role_code IN (\'EMPLOYEE\', \'MANAGER\', \'ADMIN\')';
      params.push(actor.companyId);
    } else {
      query += ' WHERE u.id = ?';
      params.push(actor.id);
    }
  } else if (actor.roleCode === 'ADMIN') {
    query += " WHERE u.role_code != 'SUPERADMIN'";
  }
  query += ' ORDER BY u.id DESC';

  const users = db.prepare(query).all(...params);
  res.json({ users });
});

router.post('/users', requireAuth, requireRole('SUPERADMIN', 'ADMIN'), (req: AuthenticatedRequest, res) => {
  const actor = req.authUser!;
  const name = sanitizeText(req.body?.name, 120);
  const email = sanitizeText(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const roleCode = sanitizeText(req.body?.roleCode, 20).toUpperCase() as RoleCode;
  const companyId = req.body?.companyId ? Number(req.body.companyId) : null;
  const departmentId = req.body?.departmentId ? Number(req.body.departmentId) : null;
  const jobTitle = sanitizeText(req.body?.jobTitle, 100) || null;

  if (!name || !email || !email.includes('@') || password.length < 8) {
    res.status(400).json({ error: 'Nama, email valid, dan kata sandi minimal 8 karakter wajib diisi.' });
    return;
  }
  if (!ROLES.includes(roleCode)) {
    res.status(400).json({ error: 'Role tidak valid.' });
    return;
  }
  if (roleCode === 'SUPERADMIN') {
    res.status(403).json({ error: 'Akun Superadmin tidak dapat dibuat melalui manajemen user biasa.' });
    return;
  }
  if (actor.roleCode === 'ADMIN' && (roleCode === 'OWNER' || roleCode === 'ADMIN')) {
    res.status(403).json({ error: 'Admin hanya berwenang membuat akun Karyawan atau Manager.' });
    return;
  }

  const db = getDb();
  const dup = db.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined;
  if (dup) {
    res.status(409).json({ error: 'Email sudah digunakan.' });
    return;
  }

  const ins = db
    .prepare(
      `
      INSERT INTO users (name, email, password_hash, role_code, company_id, department_id, job_title, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1)
    `
    )
    .run(name, email, hashSecret(password), roleCode, companyId, departmentId, jobTitle);

  const newId = Number(ins.lastInsertRowid);
  recordAuditLog({
    userId: actor.id,
    userEmail: actor.email,
    userRole: actor.roleCode,
    action: 'USER_CREATED',
    objectType: 'users',
    objectId: newId,
    companyId,
    metadata: { email, roleCode },
    ipAddress: req.ip,
  });

  const created = db
    .prepare(
      `
      SELECT u.id, u.name, u.email, u.role_code, u.company_id, c.name AS company_name,
             u.department_id, d.name AS department_name, u.job_title, u.is_active, u.created_at
      FROM users u
      LEFT JOIN companies c ON c.id = u.company_id
      LEFT JOIN departments d ON d.id = u.department_id
      WHERE u.id = ?
    `
    )
    .get(newId);
  res.status(201).json({ user: created });
});

router.patch('/users/:id', requireAuth, requireRole('SUPERADMIN', 'ADMIN'), (req: AuthenticatedRequest, res) => {
  const actor = req.authUser!;
  const targetId = Number(req.params.id);
  const db = getDb();

  const target = db
    .prepare('SELECT id, name, email, role_code, company_id, department_id, job_title, is_active FROM users WHERE id = ?')
    .get(targetId) as
    | {
        id: number;
        name: string;
        email: string;
        role_code: RoleCode;
        company_id: number | null;
        department_id: number | null;
        job_title: string | null;
        is_active: number;
      }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  if (target.role_code === 'SUPERADMIN' && actor.roleCode !== 'SUPERADMIN') {
    res.status(403).json({ error: 'Akun Superadmin dilindungi dan tidak dapat diubah oleh role lain.' });
    return;
  }

  const name = req.body?.name !== undefined ? sanitizeText(req.body.name, 120) : undefined;
  const email = req.body?.email !== undefined ? sanitizeText(req.body.email, 160).toLowerCase() : undefined;
  const jobTitle = req.body?.jobTitle !== undefined ? sanitizeText(req.body.jobTitle, 100) || null : undefined;
  const roleCode = req.body?.roleCode ? (sanitizeText(req.body.roleCode, 20).toUpperCase() as RoleCode) : null;
  const companyId = req.body?.companyId !== undefined ? (req.body.companyId ? Number(req.body.companyId) : null) : undefined;
  const departmentId =
    req.body?.departmentId !== undefined ? (req.body.departmentId ? Number(req.body.departmentId) : null) : undefined;
  const isActive = typeof req.body?.is_active === 'boolean' ? (req.body.is_active ? 1 : 0) : undefined;
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (name !== undefined && !name) {
    res.status(400).json({ error: 'Nama pengguna tidak boleh kosong.' });
    return;
  }

  if (email !== undefined) {
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Format email pengguna tidak valid.' });
      return;
    }
    if (email !== target.email) {
      const dupEmail = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(email, targetId);
      if (dupEmail) {
        res.status(409).json({ error: 'Email tersebut sudah digunakan oleh akun lain.' });
        return;
      }
    }
  }

  if (newPassword && newPassword.length < 8) {
    res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
    return;
  }

  if (roleCode) {
    if (!ROLES.includes(roleCode)) {
      res.status(400).json({ error: 'Role tidak valid.' });
      return;
    }
    if (roleCode === 'SUPERADMIN' && target.role_code !== 'SUPERADMIN') {
      res.status(403).json({ error: 'Perubahan role menjadi Superadmin tidak diizinkan melalui manajemen user.' });
      return;
    }
    if (target.role_code === 'SUPERADMIN' && roleCode !== 'SUPERADMIN') {
      res.status(403).json({ error: 'Role akun Superadmin tidak dapat diturunkan.' });
      return;
    }
    if (actor.roleCode !== 'SUPERADMIN' && (roleCode === 'OWNER' || target.role_code === 'OWNER' || roleCode === 'ADMIN')) {
      res.status(403).json({ error: 'Hanya Superadmin yang dapat mengelola role Owner atau Admin.' });
      return;
    }
  }

  if (targetId === actor.id && isActive === 0) {
    res.status(400).json({ error: 'Anda tidak dapat menonaktifkan akun sendiri.' });
    return;
  }

  if (companyId !== undefined && companyId !== null) {
    const validComp = db.prepare('SELECT id FROM companies WHERE id = ?').get(companyId);
    if (!validComp) {
      res.status(400).json({ error: 'Perusahaan yang dipilih tidak ditemukan.' });
      return;
    }
  }

  if (departmentId !== undefined && departmentId !== null) {
    const validDept = db.prepare('SELECT id FROM departments WHERE id = ?').get(departmentId);
    if (!validDept) {
      res.status(400).json({ error: 'Departemen yang dipilih tidak ditemukan.' });
      return;
    }
  }

  if (name) db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, targetId);
  if (email && email !== target.email) db.prepare('UPDATE users SET email = ? WHERE id = ?').run(email, targetId);
  if (jobTitle !== undefined) db.prepare('UPDATE users SET job_title = ? WHERE id = ?').run(jobTitle, targetId);
  if (roleCode && roleCode !== target.role_code) db.prepare('UPDATE users SET role_code = ? WHERE id = ?').run(roleCode, targetId);
  if (companyId !== undefined) db.prepare('UPDATE users SET company_id = ? WHERE id = ?').run(companyId, targetId);
  if (departmentId !== undefined) db.prepare('UPDATE users SET department_id = ? WHERE id = ?').run(departmentId, targetId);
  if (isActive !== undefined) db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(isActive, targetId);
  if (newPassword) {
    db.prepare('UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL WHERE id = ?').run(
      hashSecret(newPassword),
      targetId
    );
  }

  // Revoke active sessions if user was deactivated, password reset, or role changed (for non-self)
  if ((isActive === 0 || Boolean(newPassword) || (roleCode && roleCode !== target.role_code)) && targetId !== actor.id) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
  }

  recordAuditLog({
    userId: actor.id,
    userEmail: actor.email,
    userRole: actor.roleCode,
    action: 'USER_UPDATED',
    objectType: 'users',
    objectId: targetId,
    metadata: {
      name: name || target.name,
      email: email || target.email,
      roleCode: roleCode || target.role_code,
      isActive,
      companyId,
      departmentId,
      passwordReset: Boolean(newPassword),
    },
    ipAddress: req.ip,
  });

  const updated = db
    .prepare(
      `
      SELECT u.id, u.name, u.email, u.role_code, u.company_id, c.name AS company_name,
             u.department_id, d.name AS department_name, u.job_title, u.is_active,
             u.mfa_enabled, u.created_at, u.last_login_at
      FROM users u
      LEFT JOIN companies c ON c.id = u.company_id
      LEFT JOIN departments d ON d.id = u.department_id
      WHERE u.id = ?
    `
    )
    .get(targetId);
  res.json({ user: updated });
});

router.get('/roles', requireAuth, requireRole('SUPERADMIN'), (_req, res) => {
  const db = getDb();
  const roles = db.prepare('SELECT * FROM roles ORDER BY id ASC').all() as Array<{
    id: number;
    code: string;
    name: string;
    description: string;
  }>;
  const permissions = db.prepare('SELECT * FROM permissions ORDER BY module ASC, id ASC').all();
  const links = db
    .prepare(
      `
      SELECT r.code AS role_code, p.code AS permission_code
      FROM role_permissions rp
      JOIN roles r ON r.id = rp.role_id
      JOIN permissions p ON p.id = rp.permission_id
    `
    )
    .all() as Array<{ role_code: string; permission_code: string }>;

  res.json({ roles, permissions, links });
});

router.put('/roles/:code/permissions', requireAuth, requireRole('SUPERADMIN'), (req: AuthenticatedRequest, res) => {
  const roleCode = sanitizeText(req.params.code, 20).toUpperCase();
  const permissionCodes = Array.isArray(req.body?.permissionCodes)
    ? (req.body.permissionCodes as unknown[]).filter((p): p is string => typeof p === 'string')
    : [];

  if (roleCode === 'SUPERADMIN') {
    res.status(400).json({ error: 'Hak akses dasar Superadmin tidak dapat dikurangi.' });
    return;
  }

  const db = getDb();
  const roleRow = db.prepare('SELECT id FROM roles WHERE code = ?').get(roleCode) as { id: number } | undefined;
  if (!roleRow) {
    res.status(404).json({ error: 'Role tidak ditemukan.' });
    return;
  }

  db.prepare('DELETE FROM role_permissions WHERE role_id = ?').run(roleRow.id);
  const getPerm = db.prepare('SELECT id FROM permissions WHERE code = ?');
  const insertLink = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');
  for (const code of permissionCodes) {
    const p = getPerm.get(code) as { id: number } | undefined;
    if (p) insertLink.run(roleRow.id, p.id);
  }

  recordAuditLog({
    userId: req.authUser!.id,
    userEmail: req.authUser!.email,
    userRole: req.authUser!.roleCode,
    action: 'ROLE_PERMISSIONS_UPDATED',
    objectType: 'roles',
    objectId: roleCode,
    metadata: { permissionCodes },
    ipAddress: req.ip,
  });

  res.json({ ok: true });
});

export default router;
