import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getDb } from './db.ts';
import type { AuthUser, RoleCode } from './types.ts';

let cachedFallbackKey: Buffer | null = null;

function getEncryptionKey(): Buffer {
  const envKey = process.env.APP_ENCRYPTION_KEY;
  if (envKey && envKey.trim().length >= 16) {
    return crypto.createHash('sha256').update(envKey.trim()).digest();
  }
  if (cachedFallbackKey) {
    return cachedFallbackKey;
  }
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM internal_keystore WHERE key = 'app_cipher_seed'")
    .get() as { value: string } | undefined;
  let hexSeed = row?.value;
  if (!hexSeed) {
    hexSeed = crypto.randomBytes(32).toString('hex');
    db.prepare("INSERT OR IGNORE INTO internal_keystore (key, value) VALUES ('app_cipher_seed', ?)").run(
      hexSeed
    );
    const persisted = db
      .prepare("SELECT value FROM internal_keystore WHERE key = 'app_cipher_seed'")
      .get() as { value: string } | undefined;
    hexSeed = persisted?.value || hexSeed;
  }
  cachedFallbackKey = crypto.createHash('sha256').update(hexSeed).digest();
  return cachedFallbackKey;
}

export function encryptSensitive(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitive(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Format data terenkripsi tidak valid.');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 8) return '••••••••';
  return `${trimmed.slice(0, 4)}••••••••${trimmed.slice(-4)}`;
}

// Scrypt password / PIN hashing
export function hashSecret(value: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(value, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(value: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(value, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

// RFC 6238 TOTP MFA (Base32)
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(): string {
  const bytes = crypto.randomBytes(20);
  let bits = 0;
  let value = 0;
  let output = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(secretBase32: string, stepOffset = 0): string {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigInt64BE(BigInt(counter), 0);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}

export function verifyTotpCode(secretBase32: string, submittedCode: string): boolean {
  const normalized = submittedCode.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(normalized)) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = generateTotpCode(secretBase32, offset);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(normalized))) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(email: string, secret: string): string {
  const issuer = encodeURIComponent('ALTRATEX VOICE');
  const account = encodeURIComponent(email);
  return `otpauth://totp/${issuer}:${account}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

// Session Token Utilities
export function createSessionToken(userId: number, roleCode: RoleCode, mfaVerified: boolean): string {
  const db = getDb();
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const expiresAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
  db.prepare(`
    INSERT INTO sessions (token_hash, user_id, role_code, mfa_verified, expires_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(tokenHash, userId, roleCode, mfaVerified ? 1 : 0, expiresAt);
  return rawToken;
}

export function revokeSessionToken(rawToken: string): void {
  const db = getDb();
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

// Anonymous Ticket Scoped Token (in-memory HMAC signed, 6-hour lifetime)
const TICKET_SIGNING_SECRET = crypto.randomBytes(32);

export function createAnonymousTicketToken(reportId: number, ticketNumber: string): string {
  const exp = Date.now() + 6 * 60 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ reportId, ticketNumber, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', TICKET_SIGNING_SECRET).update(payload).digest('base64url');
  return `anon.${payload}.${sig}`;
}

export function verifyAnonymousTicketToken(token: string): { reportId: number; ticketNumber: string } | null {
  if (!token.startsWith('anon.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, payload, sig] = parts;
  const expectedSig = crypto.createHmac('sha256', TICKET_SIGNING_SECRET).update(payload).digest('base64url');
  if (sig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expectedSig))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      reportId: number;
      ticketNumber: string;
      exp: number;
    };
    if (Date.now() > parsed.exp) return null;
    return { reportId: parsed.reportId, ticketNumber: parsed.ticketNumber };
  } catch {
    return null;
  }
}

export function sanitizeText(value: unknown, maxLength = 5000): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLength);
}

// Simple Sliding-Window Rate Limiter
const rateBuckets = new Map<string, number[]>();

export function rateLimit(keyPrefix: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const entries = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (entries.length >= maxRequests) {
      res.status(429).json({
        error: 'Terlalu banyak permintaan dalam waktu singkat. Silakan coba beberapa saat lagi.',
      });
      return;
    }
    entries.push(now);
    rateBuckets.set(key, entries);
    next();
  };
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
  authToken?: string;
  anonymousTicket?: { reportId: number; ticketNumber: string };
}

export function loadUserWithPermissions(userId: number): AuthUser | null {
  const db = getDb();
  const row = db
    .prepare(
      `
      SELECT u.id, u.name, u.email, u.role_code, u.company_id, c.name AS company_name,
             u.department_id, d.name AS department_name, u.is_active, u.mfa_enabled
      FROM users u
      LEFT JOIN companies c ON c.id = u.company_id
      LEFT JOIN departments d ON d.id = u.department_id
      WHERE u.id = ?
    `
    )
    .get(userId) as
    | {
        id: number;
        name: string;
        email: string;
        role_code: RoleCode;
        company_id: number | null;
        company_name: string | null;
        department_id: number | null;
        department_name: string | null;
        is_active: number;
        mfa_enabled: number;
      }
    | undefined;

  if (!row || !row.is_active) return null;

  const permRows = db
    .prepare(
      `
      SELECT p.code
      FROM permissions p
      JOIN role_permissions rp ON rp.permission_id = p.id
      JOIN roles r ON r.id = rp.role_id
      WHERE r.code = ?
    `
    )
    .all(row.role_code) as Array<{ code: string }>;

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    roleCode: row.role_code,
    companyId: row.company_id,
    companyName: row.company_name,
    departmentId: row.department_id,
    departmentName: row.department_name,
    isActive: Boolean(row.is_active),
    mfaEnabled: Boolean(row.mfa_enabled),
    permissions: permRows.map((p) => p.code),
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Sesi autentikasi diperlukan.' });
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Token tidak valid.' });
    return;
  }

  const db = getDb();
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const session = db
    .prepare('SELECT user_id, role_code, mfa_verified, expires_at FROM sessions WHERE token_hash = ?')
    .get(tokenHash) as
    | { user_id: number; role_code: RoleCode; mfa_verified: number; expires_at: string }
    | undefined;

  if (!session || new Date(session.expires_at).getTime() < Date.now()) {
    res.status(401).json({ error: 'Sesi Anda telah berakhir. Silakan login kembali.' });
    return;
  }

  const user = loadUserWithPermissions(session.user_id);
  if (!user) {
    res.status(401).json({ error: 'Akun tidak aktif atau tidak ditemukan.' });
    return;
  }

  if (user.roleCode === 'SUPERADMIN' && !session.mfa_verified) {
    res.status(403).json({ error: 'Verifikasi MFA Superadmin diperlukan.' });
    return;
  }

  req.authUser = user;
  req.authToken = token;
  next();
}

export function requireAuthOrAnonymousTicket(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token.startsWith('anon.')) {
      const ticketInfo = verifyAnonymousTicketToken(token);
      if (!ticketInfo) {
        res.status(401).json({ error: 'Sesi tiket anonim tidak valid atau telah berakhir.' });
        return;
      }
      req.anonymousTicket = ticketInfo;
      next();
      return;
    }
  }
  requireAuth(req, res, next);
}

export function requireRole(...allowedRoles: RoleCode[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!allowedRoles.includes(req.authUser.roleCode)) {
      res.status(403).json({ error: 'Anda tidak memiliki hak akses untuk fitur ini.' });
      return;
    }
    next();
  };
}

export function requirePermission(permissionCode: string) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (!req.authUser.permissions.includes(permissionCode)) {
      res.status(403).json({ error: `Izin '${permissionCode}' diperlukan.` });
      return;
    }
    next();
  };
}

export function recordAuditLog(params: {
  userId?: number | null;
  userEmail?: string | null;
  userRole?: string | null;
  action: string;
  objectType: string;
  objectId?: string | number | null;
  companyId?: number | null;
  reason?: string | null;
  metadata?: Record<string, unknown> | null;
  ipAddress?: string | null;
}): void {
  try {
    const db = getDb();
    db.prepare(
      `
      INSERT INTO audit_logs (
        user_id, user_email, user_role, action, object_type, object_id,
        company_id, reason, metadata_json, ip_address
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
    ).run(
      params.userId ?? null,
      params.userEmail ?? null,
      params.userRole ?? null,
      params.action,
      params.objectType,
      params.objectId !== undefined && params.objectId !== null ? String(params.objectId) : null,
      params.companyId ?? null,
      params.reason ?? null,
      params.metadata ? JSON.stringify(params.metadata) : null,
      params.ipAddress ?? null
    );
  } catch (err) {
    console.error('Failed to record audit log:', err);
  }
}
