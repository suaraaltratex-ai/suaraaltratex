import crypto from 'node:crypto';
import { Router } from 'express';
import { getDb } from '../db.ts';
import {
  type AuthenticatedRequest,
  buildOtpAuthUri,
  createAnonymousTicketToken,
  createSessionToken,
  decryptSensitive,
  encryptSensitive,
  generateTotpCode,
  generateTotpSecret,
  hashSecret,
  loadUserWithPermissions,
  rateLimit,
  recordAuditLog,
  requireAuth,
  revokeSessionToken,
  sanitizeText,
  verifySecret,
  verifyTotpCode,
} from '../security.ts';
import type { RoleCode } from '../types.ts';

const router = Router();

// Temporary in-memory map for pending first-run Superadmin provisioning MFA secrets
const pendingProvisioning = new Map<
  string,
  { secret: string; recoveryCodes: string[]; expiresAt: number }
>();

function hasAnySuperadmin(): boolean {
  const db = getDb();
  const row = db
    .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role_code = 'SUPERADMIN'")
    .get() as { cnt: number };
  return row.cnt > 0;
}

router.get('/bootstrap-status', (_req, res) => {
  const setupSecret = process.env.SUPERADMIN_SETUP_SECRET;
  res.json({
    needsSuperadminProvisioning: !hasAnySuperadmin(),
    setupSecretRequired: Boolean(setupSecret && setupSecret.trim().length > 0),
  });
});

router.post('/provision-superadmin/init', rateLimit('provision-init', 10, 60_000), (req, res) => {
  if (hasAnySuperadmin()) {
    res.status(403).json({
      error: 'Provisioning Superadmin dikunci karena akun Superadmin sudah terdaftar.',
    });
    return;
  }

  const requiredSecret = process.env.SUPERADMIN_SETUP_SECRET?.trim();
  if (requiredSecret) {
    const provided = sanitizeText(req.body?.setupSecret, 200);
    const a = Buffer.from(provided);
    const b = Buffer.from(requiredSecret);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(403).json({ error: 'Setup secret provisioning tidak valid.' });
      return;
    }
  }

  const email = sanitizeText(req.body?.email, 160).toLowerCase();
  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Email Superadmin yang valid wajib diisi.' });
    return;
  }

  const secret = generateTotpSecret();
  const recoveryCodes = Array.from({ length: 4 }, () =>
    crypto.randomBytes(4).toString('hex').toUpperCase()
  );
  const setupToken = crypto.randomBytes(16).toString('hex');
  pendingProvisioning.set(setupToken, {
    secret,
    recoveryCodes,
    expiresAt: Date.now() + 15 * 60 * 1000,
  });

  res.json({
    setupToken,
    totpSecret: secret,
    otpauthUri: buildOtpAuthUri(email, secret),
    currentPreviewCode: generateTotpCode(secret),
    recoveryCodes,
  });
});

router.post('/provision-superadmin/complete', rateLimit('provision-complete', 10, 60_000), (req, res) => {
  if (hasAnySuperadmin()) {
    res.status(403).json({ error: 'Akun Superadmin sudah tersedia.' });
    return;
  }

  const setupToken = sanitizeText(req.body?.setupToken, 100);
  const name = sanitizeText(req.body?.name, 120);
  const email = sanitizeText(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const mfaCode = sanitizeText(req.body?.mfaCode, 12);

  if (!name || !email || password.length < 8) {
    res.status(400).json({ error: 'Nama, email, dan kata sandi (minimal 8 karakter) wajib diisi.' });
    return;
  }

  const requiredSecret = process.env.SUPERADMIN_SETUP_SECRET?.trim();
  if (requiredSecret && !setupToken) {
    const provided = sanitizeText(req.body?.setupSecret, 200);
    const a = Buffer.from(provided);
    const b = Buffer.from(requiredSecret);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(403).json({ error: 'Setup secret provisioning tidak valid.' });
      return;
    }
  }

  let mfaEnabled = 0;
  let mfaSecretEnc: string | null = null;
  let recoveryHashesJson: string | null = null;

  if (setupToken) {
    const pending = pendingProvisioning.get(setupToken);
    if (!pending || pending.expiresAt < Date.now()) {
      res.status(400).json({ error: 'Sesi setup MFA telah kedaluwarsa. Ulangi inisialisasi.' });
      return;
    }
    if (mfaCode && !verifyTotpCode(pending.secret, mfaCode)) {
      res.status(400).json({ error: 'Kode verifikasi MFA 6 digit tidak cocok.' });
      return;
    }
    if (mfaCode) {
      mfaEnabled = 1;
      mfaSecretEnc = encryptSensitive(pending.secret);
      recoveryHashesJson = JSON.stringify(pending.recoveryCodes.map((c) => hashSecret(c)));
    }
    pendingProvisioning.delete(setupToken);
  }

  const db = getDb();
  const mgmt = db.prepare("SELECT id FROM companies WHERE code = 'MGMT'").get() as
    | { id: number }
    | undefined;

  const passwordHash = hashSecret(password);

  const ins = db
    .prepare(
      `
      INSERT INTO users (
        name, email, password_hash, role_code, company_id, job_title,
        is_active, mfa_enabled, mfa_secret_enc, mfa_recovery_hashes_json
      ) VALUES (?, ?, ?, 'SUPERADMIN', ?, 'System Superadmin', 1, ?, ?, ?)
    `
    )
    .run(name, email, passwordHash, mgmt?.id ?? null, mfaEnabled, mfaSecretEnc, recoveryHashesJson);

  const userId = Number(ins.lastInsertRowid);
  const token = createSessionToken(userId, 'SUPERADMIN', true);
  const user = loadUserWithPermissions(userId);

  recordAuditLog({
    userId,
    userEmail: email,
    userRole: 'SUPERADMIN',
    action: 'SUPERADMIN_PROVISIONED',
    objectType: 'users',
    objectId: userId,
    reason: 'Inisialisasi awal akun Superadmin',
    ipAddress: req.ip,
  });

  res.status(201).json({ token, user });
});

router.post('/register', rateLimit('register', 15, 60_000), (req, res) => {
  const name = sanitizeText(req.body?.name || req.body?.username, 120);
  const rawEmail = sanitizeText(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const companyId = req.body?.companyId ? Number(req.body.companyId) : null;
  const departmentId = req.body?.departmentId ? Number(req.body.departmentId) : null;
  const jobTitle = sanitizeText(req.body?.jobTitle, 100) || 'Karyawan';

  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Nama atau username minimal 2 karakter wajib diisi.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }

  const db = getDb();
  if (companyId) {
    const company = db
      .prepare('SELECT id, is_active FROM companies WHERE id = ?')
      .get(companyId) as { id: number; is_active: number } | undefined;
    if (!company || !company.is_active) {
      res.status(400).json({ error: 'Perusahaan tidak ditemukan atau sedang nonaktif.' });
      return;
    }
    if (departmentId) {
      const dept = db
        .prepare('SELECT id FROM departments WHERE id = ? AND company_id = ? AND is_active = 1')
        .get(departmentId, companyId) as { id: number } | undefined;
      if (!dept) {
        res.status(400).json({ error: 'Departemen tidak sesuai dengan perusahaan yang dipilih.' });
        return;
      }
    }
  }

  const existingByName = db
    .prepare('SELECT id FROM users WHERE lower(name) = lower(?)')
    .get(name) as { id: number } | undefined;
  if (existingByName) {
    res.status(409).json({ error: 'Nama / username sudah digunakan. Gunakan nama lain.' });
    return;
  }

  // Protect employee privacy: if no email supplied, generate an internal non-identifying handle
  const email =
    rawEmail && rawEmail.includes('@')
      ? rawEmail
      : `usr-${crypto.randomBytes(6).toString('hex')}@altratex.internal`;

  if (rawEmail) {
    const existingByEmail = db
      .prepare('SELECT id FROM users WHERE lower(email) = lower(?)')
      .get(email) as { id: number } | undefined;
    if (existingByEmail) {
      res.status(409).json({ error: 'Email sudah terdaftar di sistem.' });
      return;
    }
  }

  // Strictly enforce EMPLOYEE role on public registration
  const passwordHash = hashSecret(password);
  const ins = db
    .prepare(
      `
      INSERT INTO users (name, email, password_hash, role_code, company_id, department_id, job_title, is_active)
      VALUES (?, ?, ?, 'EMPLOYEE', ?, ?, ?, 1)
    `
    )
    .run(name, email, passwordHash, companyId, departmentId, jobTitle);

  const userId = Number(ins.lastInsertRowid);
  const token = createSessionToken(userId, 'EMPLOYEE', true);
  const user = loadUserWithPermissions(userId);

  recordAuditLog({
    userId,
    userEmail: email,
    userRole: 'EMPLOYEE',
    action: 'EMPLOYEE_REGISTERED',
    objectType: 'users',
    objectId: userId,
    companyId,
    ipAddress: req.ip,
  });

  res.status(201).json({ token, user });
});

router.post('/login', rateLimit('login', 20, 60_000), (req, res) => {
  const identifier = sanitizeText(
    req.body?.identifier || req.body?.email || req.body?.username || req.body?.name,
    160
  ).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const mfaCode = sanitizeText(req.body?.mfaCode, 20);

  if (!identifier || !password) {
    res.status(400).json({ error: 'Nama/email dan kata sandi wajib diisi.' });
    return;
  }

  const db = getDb();
  const userRow = db
    .prepare(
      `
      SELECT id, email, password_hash, role_code, is_active, mfa_enabled, mfa_secret_enc,
             mfa_recovery_hashes_json, failed_login_attempts, locked_until
      FROM users WHERE lower(email) = ? OR lower(name) = ?
      LIMIT 1
    `
    )
    .get(identifier, identifier) as
    | {
        id: number;
        email: string;
        password_hash: string;
        role_code: RoleCode;
        is_active: number;
        mfa_enabled: number;
        mfa_secret_enc: string | null;
        mfa_recovery_hashes_json: string | null;
        failed_login_attempts: number;
        locked_until: string | null;
      }
    | undefined;

  if (!userRow) {
    res.status(401).json({ error: 'Nama/email atau kata sandi salah.' });
    return;
  }

  if (!userRow.is_active) {
    res.status(403).json({ error: 'Akun Anda dinonaktifkan. Hubungi administrator.' });
    return;
  }

  if (userRow.locked_until && new Date(userRow.locked_until).getTime() > Date.now()) {
    res.status(423).json({
      error: 'Akun terkunci sementara karena terlalu banyak percobaan gagal. Coba lagi nanti.',
    });
    return;
  }

  if (!verifySecret(password, userRow.password_hash)) {
    const attempts = userRow.failed_login_attempts + 1;
    const lockUntil = attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
    db.prepare('UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?').run(
      attempts,
      lockUntil,
      userRow.id
    );
    recordAuditLog({
      userId: userRow.id,
      userEmail: userRow.email,
      userRole: userRow.role_code,
      action: 'LOGIN_FAILED',
      objectType: 'auth',
      reason: 'Kata sandi tidak cocok',
      ipAddress: req.ip,
    });
    res.status(401).json({ error: 'Nama/email atau kata sandi salah.' });
    return;
  }

  db.prepare(
    "UPDATE users SET failed_login_attempts = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?"
  ).run(userRow.id);

  const token = createSessionToken(userRow.id, userRow.role_code, true);
  const user = loadUserWithPermissions(userRow.id);

  recordAuditLog({
    userId: userRow.id,
    userEmail: userRow.email,
    userRole: userRow.role_code,
    action: 'LOGIN_SUCCESS',
    objectType: 'auth',
    ipAddress: req.ip,
  });

  res.json({ token, user });
});

router.post('/logout', requireAuth, (req: AuthenticatedRequest, res) => {
  if (req.authToken) {
    revokeSessionToken(req.authToken);
  }
  if (req.authUser) {
    recordAuditLog({
      userId: req.authUser.id,
      userEmail: req.authUser.email,
      userRole: req.authUser.roleCode,
      action: 'LOGOUT',
      objectType: 'auth',
      ipAddress: req.ip,
    });
  }
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  res.json({ user: req.authUser });
});

router.patch('/profile', requireAuth, (req: AuthenticatedRequest, res) => {
  const user = req.authUser!;
  const name = sanitizeText(req.body?.name, 120);
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  const db = getDb();
  let passwordUpdated = false;

  if (newPassword) {
    if (!currentPassword) {
      res.status(400).json({ error: 'Kata sandi saat ini wajib diisi untuk mengubah kata sandi login.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
      return;
    }
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id) as {
      password_hash: string;
    };
    if (!verifySecret(currentPassword, row.password_hash)) {
      res.status(400).json({ error: 'Kata sandi saat ini tidak sesuai.' });
      return;
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashSecret(newPassword), user.id);
    passwordUpdated = true;
  }

  if (name) {
    db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, user.id);
  }

  if (name || passwordUpdated) {
    recordAuditLog({
      userId: user.id,
      userEmail: user.email,
      userRole: user.roleCode,
      action: passwordUpdated ? 'PASSWORD_CHANGED' : 'PROFILE_UPDATED',
      objectType: 'users',
      objectId: user.id,
      ipAddress: req.ip,
    });
  }

  const updated = loadUserWithPermissions(user.id);
  res.json({ user: updated, passwordUpdated });
});

router.post('/anonymous-ticket', rateLimit('anon-ticket', 15, 60_000), (req, res) => {
  const ticketNumber = sanitizeText(req.body?.ticketNumber, 40).toUpperCase();
  const pin = sanitizeText(req.body?.pin, 20);

  if (!ticketNumber || !pin) {
    res.status(400).json({ error: 'Nomor tiket dan PIN rahasia wajib diisi.' });
    return;
  }

  const db = getDb();
  const report = db
    .prepare(
      `
      SELECT id, ticket_number, pin_hash, is_anonymous
      FROM reports
      WHERE ticket_number = ?
    `
    )
    .get(ticketNumber) as
    | { id: number; ticket_number: string; pin_hash: string | null; is_anonymous: number }
    | undefined;

  if (!report || !report.is_anonymous || !report.pin_hash || !verifySecret(pin, report.pin_hash)) {
    res.status(401).json({ error: 'Kombinasi nomor tiket dan PIN rahasia tidak valid.' });
    return;
  }

  const ticketToken = createAnonymousTicketToken(report.id, report.ticket_number);
  res.json({
    ticketToken,
    reportId: report.id,
    ticketNumber: report.ticket_number,
  });
});

export default router;
