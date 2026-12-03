import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export const DB_PATH = path.join(DATA_DIR, 'altratex_voice.db');

let _db: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (!_db) {
    _db = new DatabaseSync(DB_PATH);
    _db.exec('PRAGMA foreign_keys = ON;');
    _db.exec('PRAGMA journal_mode = WAL;');
    initSchema(_db);
    seedMasterData(_db);
  }
  return _db;
}

export function closeDb(): void {
  if (_db) {
    try {
      _db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      // ignore checkpoint error on shutdown
    }
    try {
      _db.close();
    } catch {
      // ignore close error on shutdown
    }
    _db = null;
  }
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      module TEXT NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
      permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
      PRIMARY KEY (role_id, permission_id)
    );

    CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE,
      unit_type TEXT NOT NULL DEFAULT 'PERUSAHAAN',
      is_active INTEGER NOT NULL DEFAULT 1,
      show_on_frontend INTEGER NOT NULL DEFAULT 1,
      frontend_badge TEXT NOT NULL DEFAULT '',
      frontend_description TEXT NOT NULL DEFAULT '',
      contact_info TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      deactivated_at TEXT
    );

    CREATE TABLE IF NOT EXISTS departments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE RESTRICT,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(company_id, name)
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role_code TEXT NOT NULL REFERENCES roles(code),
      company_id INTEGER REFERENCES companies(id),
      department_id INTEGER REFERENCES departments(id),
      job_title TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      mfa_secret_enc TEXT,
      mfa_recovery_hashes_json TEXT,
      failed_login_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role_code TEXT NOT NULL,
      mfa_verified INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_number TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      urgency TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'BARU',
      is_anonymous INTEGER NOT NULL DEFAULT 0,
      is_confidential INTEGER NOT NULL DEFAULT 0,
      reporter_user_id INTEGER REFERENCES users(id),
      reporter_company_id INTEGER REFERENCES companies(id),
      target_company_id INTEGER NOT NULL REFERENCES companies(id),
      department_id INTEGER REFERENCES departments(id),
      assigned_admin_id INTEGER REFERENCES users(id),
      assigned_manager_id INTEGER REFERENCES users(id),
      assigned_investigator_id INTEGER REFERENCES users(id),
      pin_hash TEXT,
      sla_first_response_due TEXT,
      sla_investigation_due TEXT,
      sla_resolution_due TEXT,
      first_responded_at TEXT,
      resolved_at TEXT,
      is_overdue INTEGER NOT NULL DEFAULT 0,
      is_recurring INTEGER NOT NULL DEFAULT 0,
      recurring_group_key TEXT,
      closed_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);
    CREATE INDEX IF NOT EXISTS idx_reports_target_company ON reports(target_company_id);
    CREATE INDEX IF NOT EXISTS idx_reports_created_at ON reports(created_at);
    CREATE INDEX IF NOT EXISTS idx_reports_category ON reports(category);

    CREATE TABLE IF NOT EXISTS report_companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
      company_id INTEGER NOT NULL REFERENCES companies(id),
      involvement_role TEXT NOT NULL DEFAULT 'TERLAPOR',
      UNIQUE(report_id, company_id, involvement_role)
    );

    CREATE TABLE IF NOT EXISTS report_recipients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
      recipient_type TEXT NOT NULL,
      recipient_user_id INTEGER REFERENCES users(id),
      recipient_department_id INTEGER REFERENCES departments(id),
      recipient_label TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS report_attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
      uploaded_by_user_id INTEGER REFERENCES users(id),
      uploader_role TEXT NOT NULL,
      attachment_scope TEXT NOT NULL DEFAULT 'EVIDENCE',
      original_filename TEXT NOT NULL,
      stored_filename TEXT NOT NULL UNIQUE,
      mime_type TEXT NOT NULL,
      file_size INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS report_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
      sender_user_id INTEGER REFERENCES users(id),
      sender_role TEXT NOT NULL,
      sender_display_name TEXT NOT NULL,
      is_internal_note INTEGER NOT NULL DEFAULT 0,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS investigations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL UNIQUE REFERENCES reports(id) ON DELETE CASCADE,
      investigator_user_id INTEGER REFERENCES users(id),
      summary TEXT NOT NULL DEFAULT '',
      findings TEXT NOT NULL DEFAULT '',
      evidence_request_note TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'BELUM_DIMULAI',
      started_at TEXT,
      completed_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS corrective_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
      investigation_id INTEGER REFERENCES investigations(id) ON DELETE SET NULL,
      action_plan TEXT NOT NULL,
      pic_user_id INTEGER REFERENCES users(id),
      pic_name TEXT NOT NULL,
      target_date TEXT NOT NULL,
      completion_evidence TEXT,
      status TEXT NOT NULL DEFAULT 'TERJADWAL',
      completed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS report_status_histories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
      from_status TEXT,
      to_status TEXT NOT NULL,
      changed_by_user_id INTEGER REFERENCES users(id),
      changed_by_name TEXT NOT NULL,
      reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS report_ratings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
      rating TEXT NOT NULL,
      feedback TEXT,
      reopen_requested INTEGER NOT NULL DEFAULT 0,
      reopen_reason TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sla_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category TEXT NOT NULL,
      urgency TEXT NOT NULL,
      first_response_hours INTEGER NOT NULL,
      investigation_hours INTEGER NOT NULL,
      resolution_hours INTEGER NOT NULL,
      reminder_before_hours INTEGER NOT NULL DEFAULT 4,
      auto_escalate_to_owner INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(category, urgency)
    );

    CREATE TABLE IF NOT EXISTS escalations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
      escalation_level INTEGER NOT NULL DEFAULT 1,
      escalated_from_role TEXT NOT NULL,
      escalated_to_role TEXT NOT NULL,
      reason TEXT NOT NULL,
      triggered_by TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      role_target TEXT,
      company_id INTEGER REFERENCES companies(id),
      type TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      report_id INTEGER REFERENCES reports(id) ON DELETE CASCADE,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_providers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_code TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      is_enabled INTEGER NOT NULL DEFAULT 0,
      is_primary INTEGER NOT NULL DEFAULT 0,
      api_key_enc TEXT,
      api_key_mask TEXT,
      default_model_economy TEXT NOT NULL,
      default_model_standard TEXT NOT NULL,
      default_model_deep TEXT NOT NULL,
      last_test_status TEXT DEFAULT 'UNTESTED',
      last_test_message TEXT,
      last_latency_ms INTEGER,
      last_tested_at TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_models (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_code TEXT NOT NULL REFERENCES ai_providers(provider_code) ON DELETE CASCADE,
      model_id TEXT NOT NULL,
      tier TEXT NOT NULL,
      display_name TEXT NOT NULL,
      input_price_per_1m_usd REAL NOT NULL DEFAULT 0,
      output_price_per_1m_usd REAL NOT NULL DEFAULT 0,
      is_available INTEGER NOT NULL DEFAULT 1,
      is_verified INTEGER NOT NULL DEFAULT 1,
      UNIQUE(provider_code, model_id)
    );

    CREATE TABLE IF NOT EXISTS ai_budgets (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      master_ai_enabled INTEGER NOT NULL DEFAULT 1,
      primary_provider TEXT NOT NULL DEFAULT 'GEMINI',
      fallback_enabled INTEGER NOT NULL DEFAULT 1,
      daily_token_limit INTEGER NOT NULL DEFAULT 250000,
      monthly_token_limit INTEGER NOT NULL DEFAULT 5000000,
      monthly_budget_idr REAL NOT NULL DEFAULT 2500000,
      max_cost_per_process_idr REAL NOT NULL DEFAULT 50000,
      max_input_chars INTEGER NOT NULL DEFAULT 24000,
      max_input_tokens INTEGER NOT NULL DEFAULT 6000,
      max_output_tokens INTEGER NOT NULL DEFAULT 4096,
      max_total_tokens_per_process INTEGER NOT NULL DEFAULT 10000,
      per_user_daily_token_limit INTEGER NOT NULL DEFAULT 60000,
      rate_limit_per_minute INTEGER NOT NULL DEFAULT 20,
      usd_to_idr_rate REAL NOT NULL DEFAULT 16200,
      alert_threshold_pct INTEGER NOT NULL DEFAULT 80,
      stop_on_budget_exceeded INTEGER NOT NULL DEFAULT 1,
      enforce_token_limits INTEGER NOT NULL DEFAULT 1,
      allow_ai1_intake INTEGER NOT NULL DEFAULT 1,
      allow_ai2_recurring INTEGER NOT NULL DEFAULT 1,
      allow_ai3_strategic INTEGER NOT NULL DEFAULT 1,
      allow_export_ai INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_usage_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider_code TEXT NOT NULL,
      model_id TEXT NOT NULL,
      analysis_type TEXT NOT NULL,
      report_id INTEGER REFERENCES reports(id) ON DELETE SET NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      total_tokens INTEGER NOT NULL DEFAULT 0,
      estimated_cost_usd REAL NOT NULL DEFAULT 0,
      estimated_cost_idr REAL NOT NULL DEFAULT 0,
      latency_ms INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      error_message TEXT,
      fallback_used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_analysis_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER REFERENCES reports(id) ON DELETE CASCADE,
      analysis_type TEXT NOT NULL,
      provider_code TEXT NOT NULL,
      model_id TEXT NOT NULL,
      facts_json TEXT NOT NULL,
      allegations_json TEXT NOT NULL,
      patterns_json TEXT NOT NULL,
      risks_json TEXT NOT NULL,
      recommendations_json TEXT NOT NULL,
      referenced_tickets_json TEXT NOT NULL,
      suggested_category TEXT,
      suggested_urgency TEXT,
      suggested_recipient TEXT,
      duplicate_candidates_json TEXT,
      summary TEXT NOT NULL,
      raw_question TEXT,
      company_filter_json TEXT,
      created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_by INTEGER REFERENCES users(id),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_email TEXT,
      user_role TEXT,
      action TEXT NOT NULL,
      object_type TEXT NOT NULL,
      object_id TEXT,
      company_id INTEGER,
      reason TEXT,
      metadata_json TEXT,
      ip_address TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS anonymous_identity_escrow (
      report_id INTEGER PRIMARY KEY REFERENCES reports(id) ON DELETE CASCADE,
      encrypted_payload TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS anonymous_break_glass_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_id INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
      requested_by_user_id INTEGER NOT NULL REFERENCES users(id),
      reason TEXT NOT NULL,
      approved_by_user_id INTEGER REFERENCES users(id),
      status TEXT NOT NULL DEFAULT 'MENUNGGU_PERSETUJUAN',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS internal_keystore (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Safe idempotent migrations for existing databases
  const budgetCols = new Set(
    (db.prepare('PRAGMA table_info(ai_budgets)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  const budgetMigrations: Array<[string, string]> = [
    ['max_input_tokens', 'INTEGER NOT NULL DEFAULT 6000'],
    ['max_total_tokens_per_process', 'INTEGER NOT NULL DEFAULT 10000'],
    ['per_user_daily_token_limit', 'INTEGER NOT NULL DEFAULT 60000'],
    ['enforce_token_limits', 'INTEGER NOT NULL DEFAULT 1'],
    ['allow_ai1_intake', 'INTEGER NOT NULL DEFAULT 1'],
    ['allow_ai2_recurring', 'INTEGER NOT NULL DEFAULT 1'],
    ['allow_ai3_strategic', 'INTEGER NOT NULL DEFAULT 1'],
    ['allow_export_ai', 'INTEGER NOT NULL DEFAULT 1'],
  ];
  for (const [col, def] of budgetMigrations) {
    if (!budgetCols.has(col)) {
      db.exec(`ALTER TABLE ai_budgets ADD COLUMN ${col} ${def}`);
    }
  }

  const companyCols = new Set(
    (db.prepare('PRAGMA table_info(companies)').all() as Array<{ name: string }>).map((c) => c.name)
  );
  const companyMigrations: Array<[string, string]> = [
    ['show_on_frontend', 'INTEGER NOT NULL DEFAULT 1'],
    ['frontend_badge', "TEXT NOT NULL DEFAULT ''"],
    ['frontend_description', "TEXT NOT NULL DEFAULT ''"],
    ['contact_info', "TEXT NOT NULL DEFAULT ''"],
  ];
  for (const [col, def] of companyMigrations) {
    if (!companyCols.has(col)) {
      db.exec(`ALTER TABLE companies ADD COLUMN ${col} ${def}`);
    }
  }
}

function seedMasterData(db: DatabaseSync): void {
  const roleStmt = db.prepare(`
    INSERT OR IGNORE INTO roles (code, name, description) VALUES (?, ?, ?)
  `);
  const rolesData: Array<[string, string, string]> = [
    ['SUPERADMIN', 'Superadmin', 'Pengendali penuh konfigurasi sistem, keamanan, AI Integration Center, dan struktur organisasi'],
    ['OWNER', 'Owner', 'Eksekutif grup dengan akses penuh lintas perusahaan, analisis strategis AI, dan instruksi penyelesaian'],
    ['MANAGER', 'Manager', 'Pengelola unit perusahaan/departemen untuk investigasi, SLA, dan tindakan korektif'],
    ['ADMIN', 'Admin', 'Petugas verifikasi, klasifikasi kategori, distribusi laporan, dan master data sesuai izin'],
    ['EMPLOYEE', 'Karyawan', 'Pelapor internal dengan akses pembuatan laporan terbuka/anonim, pelacakan, percakapan, dan penilaian'],
  ];
  for (const r of rolesData) {
    roleStmt.run(...r);
  }

  const permStmt = db.prepare(`
    INSERT OR IGNORE INTO permissions (code, module, description) VALUES (?, ?, ?)
  `);
  const permissionsData: Array<[string, string, string]> = [
    ['reports.create', 'Pelaporan', 'Membuat laporan baru'],
    ['reports.view.own', 'Pelaporan', 'Melihat riwayat laporan sendiri'],
    ['reports.view.company', 'Pelaporan', 'Melihat laporan perusahaan/departemen sendiri'],
    ['reports.view.all', 'Pelaporan', 'Melihat seluruh laporan lintas perusahaan'],
    ['reports.triage', 'Administrasi', 'Memverifikasi, mengklasifikasikan, dan mendistribusikan laporan'],
    ['investigations.manage', 'Investigasi', 'Mengelola investigasi dan tindakan korektif'],
    ['reports.instruct', 'Eksekutif', 'Memberikan instruksi Owner dan menetapkan kebijakan'],
    ['analytics.view', 'Analitik', 'Melihat dashboard KPI dan grafik'],
    ['analytics.export', 'Analitik', 'Mengekspor rekap PDF dan Excel'],
    ['ai.view', 'AI', 'Melihat ringkasan analisis AI'],
    ['ai.strategic', 'AI', 'Menjalankan analisis strategis AI 3'],
    ['ai.configure', 'AI Integration Center', 'Mengelola API Key, provider, model, dan batas anggaran AI'],
    ['org.manage', 'Organisasi', 'Mengelola perusahaan dan departemen'],
    ['users.manage', 'Pengguna', 'Mengelola akun pengguna dan role'],
    ['security.audit', 'Keamanan', 'Melihat audit log global, SLA, dan backup'],
    ['anonymous.break_glass', 'Keamanan', 'Mengajukan/menyetujui akses darurat identitas anonim'],
  ];
  for (const p of permissionsData) {
    permStmt.run(...p);
  }

  const roleMap: Record<string, string[]> = {
    SUPERADMIN: permissionsData.map((p) => p[0]),
    OWNER: [
      'reports.view.all',
      'investigations.manage',
      'reports.instruct',
      'analytics.view',
      'analytics.export',
      'ai.view',
      'ai.strategic',
      'anonymous.break_glass',
    ],
    MANAGER: [
      'reports.view.company',
      'investigations.manage',
      'analytics.view',
      'analytics.export',
      'ai.view',
    ],
    ADMIN: [
      'reports.view.company',
      'reports.triage',
      'analytics.view',
      'analytics.export',
      'org.manage',
    ],
    EMPLOYEE: ['reports.create', 'reports.view.own'],
  };

  const getRoleId = db.prepare('SELECT id FROM roles WHERE code = ?');
  const getPermId = db.prepare('SELECT id FROM permissions WHERE code = ?');
  const linkStmt = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)');

  for (const [roleCode, permCodes] of Object.entries(roleMap)) {
    const roleRow = getRoleId.get(roleCode) as { id: number } | undefined;
    if (!roleRow) continue;
    for (const permCode of permCodes) {
      const permRow = getPermId.get(permCode) as { id: number } | undefined;
      if (permRow) {
        linkStmt.run(roleRow.id, permRow.id);
      }
    }
  }

  // 6 Initial Companies / Units
  const companyStmt = db.prepare(`
    INSERT OR IGNORE INTO companies (code, name, unit_type, is_active) VALUES (?, ?, ?, 1)
  `);
  const initialCompanies: Array<[string, string, string]> = [
    ['KGS', 'PT. KGS', 'PERUSAHAAN'],
    ['ALTRA', 'PT. Altra', 'PERUSAHAAN'],
    ['SAKURA', 'CV. Sakura', 'PERUSAHAAN'],
    ['FGS', 'PT. FGS', 'PERUSAHAAN'],
    ['AFINDO', 'CV. Afindo', 'PERUSAHAAN'],
    ['MGMT', 'Manajemen', 'UNIT_GRUP'],
  ];
  for (const c of initialCompanies) {
    companyStmt.run(...c);
  }

  // Default departments per company
  const deptStmt = db.prepare(`
    INSERT OR IGNORE INTO departments (company_id, code, name, is_active) VALUES (?, ?, ?, 1)
  `);
  const standardDepts: Array<[string, string]> = [
    ['PROD', 'Produksi'],
    ['FIN', 'Keuangan'],
    ['WH', 'Gudang'],
    ['PROC', 'Pembelian'],
    ['SALES', 'Penjualan'],
    ['HRD', 'HRD'],
    ['ADM', 'Administrasi'],
    ['HSE', 'Keselamatan Kerja'],
    ['OPS', 'Operasional'],
  ];
  const mgmtDepts: Array<[string, string]> = [
    ['EXEC', 'Direksi & Owner'],
    ['AUDIT', 'Pengawasan & Audit Internal'],
    ['HR-GRP', 'HRD Grup'],
    ['FIN-GRP', 'Keuangan Grup'],
    ['SOP', 'Kepatuhan & SOP'],
  ];

  const allCompanies = db.prepare('SELECT id, code FROM companies').all() as Array<{ id: number; code: string }>;
  for (const comp of allCompanies) {
    const list = comp.code === 'MGMT' ? mgmtDepts : standardDepts;
    for (const [code, name] of list) {
      deptStmt.run(comp.id, code, name);
    }
  }

  // Default SLA rules
  const slaStmt = db.prepare(`
    INSERT OR IGNORE INTO sla_rules (category, urgency, first_response_hours, investigation_hours, resolution_hours, reminder_before_hours, auto_escalate_to_owner)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const defaultSlas: Array<[string, string, number, number, number, number, number]> = [
    ['ALL', 'KRITIS', 2, 12, 24, 2, 1],
    ['ALL', 'TINGGI', 6, 24, 72, 6, 1],
    ['ALL', 'SEDANG', 24, 72, 168, 12, 1],
    ['ALL', 'RENDAH', 48, 120, 336, 24, 0],
    ['Keselamatan Kerja', 'KRITIS', 1, 6, 12, 1, 1],
    ['Keuangan', 'TINGGI', 4, 24, 48, 4, 1],
  ];
  for (const s of defaultSlas) {
    slaStmt.run(...s);
  }

  // AI Budgets singleton
  db.prepare(`
    INSERT OR IGNORE INTO ai_budgets (id, master_ai_enabled, primary_provider, fallback_enabled)
    VALUES (1, 1, 'GEMINI', 1)
  `).run();

  // AI Providers
  const hasEnvGemini = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
  db.prepare(`
    INSERT OR IGNORE INTO ai_providers (
      provider_code, display_name, is_enabled, is_primary, api_key_mask,
      default_model_economy, default_model_standard, default_model_deep, last_test_status, last_test_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'GEMINI',
    'Google Gemini API',
    hasEnvGemini ? 1 : 0,
    1,
    hasEnvGemini ? 'Terkonfigurasi via Environment Server' : null,
    'gemini-3.1-flash-lite',
    'gemini-4-hydrogen',
    'gemini-4-hydrogen',
    hasEnvGemini ? 'READY' : 'UNCONFIGURED',
    hasEnvGemini ? 'Kunci environment server terdeteksi; siap diuji.' : 'Belum ada API Key tersimpan.'
  );

  db.prepare(`
    INSERT OR IGNORE INTO ai_providers (
      provider_code, display_name, is_enabled, is_primary, api_key_mask,
      default_model_economy, default_model_standard, default_model_deep, last_test_status, last_test_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'OPENAI',
    'OpenAI API',
    0,
    0,
    null,
    'gpt-4o-mini',
    'gpt-4o',
    'o3-mini',
    'UNCONFIGURED',
    'Belum ada API Key tersimpan.'
  );

  const hasEnvClaude = Boolean(
    (process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY !== 'MY_ANTHROPIC_API_KEY') ||
      (process.env.CLAUDE_API_KEY && process.env.CLAUDE_API_KEY !== 'MY_CLAUDE_API_KEY')
  );
  db.prepare(`
    INSERT OR IGNORE INTO ai_providers (
      provider_code, display_name, is_enabled, is_primary, api_key_mask,
      default_model_economy, default_model_standard, default_model_deep, last_test_status, last_test_message
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'CLAUDE',
    'Anthropic Claude AI',
    hasEnvClaude ? 1 : 0,
    0,
    hasEnvClaude ? 'Terkonfigurasi via Environment Server' : null,
    'claude-3-5-haiku-latest',
    'claude-3-7-sonnet-latest',
    'claude-sonnet-4-20250514',
    hasEnvClaude ? 'READY' : 'UNCONFIGURED',
    hasEnvClaude ? 'Kunci environment server terdeteksi; siap diuji.' : 'Belum ada API Key tersimpan.'
  );

  // Validated AI Model Catalog
  const modelStmt = db.prepare(`
    INSERT OR IGNORE INTO ai_models (
      provider_code, model_id, tier, display_name, input_price_per_1m_usd, output_price_per_1m_usd, is_available, is_verified
    ) VALUES (?, ?, ?, ?, ?, ?, 1, 1)
  `);
  const models: Array<[string, string, string, string, number, number]> = [
    ['GEMINI', 'gemini-3.1-flash-lite', 'ECONOMY', 'Gemini 3.1 Flash Lite (Ekonomis)', 0.075, 0.3],
    ['GEMINI', 'gemini-4-hydrogen', 'STANDARD', 'Gemini 4 Flash / Hydrogen (Menengah)', 0.15, 0.6],
    ['GEMINI', 'gemini-4-neon', 'DEEP', 'Gemini 4 Pro / Neon (Mendalam)', 1.25, 5.0],
    ['GEMINI', 'gemini-4-carbon', 'DEEP', 'Gemini 4 Carbon (Analisis Struktural Mendalam)', 2.5, 10.0],
    ['CLAUDE', 'claude-3-5-haiku-latest', 'ECONOMY', 'Claude 3.5 Haiku (Ekonomis)', 0.8, 4.0],
    ['CLAUDE', 'claude-3-7-sonnet-latest', 'STANDARD', 'Claude 3.7 Sonnet (Menengah)', 3.0, 15.0],
    ['CLAUDE', 'claude-sonnet-4-20250514', 'DEEP', 'Claude Sonnet 4 (Analisis Mendalam)', 3.0, 15.0],
    ['CLAUDE', 'claude-opus-4-20250514', 'DEEP', 'Claude Opus 4 (Eksekutif Mendalam)', 15.0, 75.0],
    ['OPENAI', 'gpt-4o-mini', 'ECONOMY', 'GPT-4o Mini (Ekonomis)', 0.15, 0.6],
    ['OPENAI', 'gpt-4o', 'STANDARD', 'GPT-4o (Menengah)', 2.5, 10.0],
    ['OPENAI', 'o3-mini', 'DEEP', 'o3-mini (Analisis Mendalam)', 1.1, 4.4],
  ];
  for (const m of models) {
    modelStmt.run(...m);
  }

  // System settings defaults
  const settingStmt = db.prepare(`
    INSERT OR IGNORE INTO system_settings (key, value_json) VALUES (?, ?)
  `);
  const defaultSettings: Array<[string, unknown]> = [
    ['special_recipients', ['Komite Etik Grup', 'Audit Internal', 'Tim K3 Pusat']],
    ['retention_days', 730],
    ['email_notifications', { enabled: false, smtpHost: '', fromAddress: 'noreply@altratex.local' }],
    ['telegram_notifications', { enabled: false, chatId: '', maskedBotToken: '' }],
    ['recurring_ai_schedule', { frequency: 'MANUAL', enabled: false, lastRunAt: null }],
  ];
  for (const [k, v] of defaultSettings) {
    settingStmt.run(k, JSON.stringify(v));
  }
  // Enforce manual-only AI schedule even on existing databases
  db.prepare(
    "UPDATE system_settings SET value_json = ? WHERE key = 'recurring_ai_schedule'"
  ).run(JSON.stringify({ frequency: 'MANUAL', enabled: false, lastRunAt: null }));
}
