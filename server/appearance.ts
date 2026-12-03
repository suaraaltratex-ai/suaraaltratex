import { getDb } from './db.ts';
import { sanitizeText } from './security.ts';

export interface UiAppearanceConfig {
  appName: string;
  groupName: string;
  appTagline: string;
  browserTitle: string;
  logoType: 'SHIELD' | 'INITIALS' | 'IMAGE';
  logoText: string;
  logoImageUrl: string;
  footerText: string;

  primaryColor: string;
  accentColor: string;
  sidebarBgColor: string;
  sidebarTextColor: string;
  sidebarActiveBgColor: string;
  topbarBgColor: string;
  pageBgColor: string;
  cardBgColor: string;
  cardBorderColor: string;
  textColor: string;
  borderRadius: 'sharp' | 'rounded' | 'soft';
  fontFamily: 'jakarta' | 'inter' | 'system';
  compactMode: boolean;

  heroHeadline: string;
  heroDescription: string;
  heroOverlayColor: string;
  heroImageUrl: string;
  showHeroImage: boolean;
  showCompanyGridOnLogin: boolean;
  heroFooterLeft: string;
  heroFooterRight: string;
  loginTitle: string;
  loginSubtitle: string;
  loginIdentifierLabel: string;
  loginPasswordLabel: string;
  loginButtonText: string;
  registerLinkText: string;
  registerTitle: string;
  registerNote: string;
  registerButtonText: string;

  executiveTitle: string;
  employeeTitle: string;
  topBarCreateButtonLabel: string;
  welcomeBannerEnabled: boolean;
  welcomeBannerTitle: string;
  welcomeBannerMessage: string;
  welcomeBannerTone: 'info' | 'success' | 'warning' | 'neutral';
  showKpiCards: boolean;
  showTrendCharts: boolean;
  showBreakdownCards: boolean;
  showComparisonTables: boolean;
  showFooter: boolean;

  menuLabels: Record<string, string>;
  reportModalTitle: string;
  reportModalSubtitle: string;
  reportConfidentialLabel: string;
  reportSubmitButtonLabel: string;
}

export const DEFAULT_MENU_LABELS: Record<string, string> = {
  DASHBOARD: 'Dashboard',
  REPORTS: 'Laporan Masuk',
  INVESTIGATIONS: 'Investigasi',
  AI_ANALYSIS: 'Analisis AI',
  RECAP: 'Rekap dan Evaluasi',
  COMPANIES: 'Manajemen Perusahaan',
  DEPARTMENTS: 'Manajemen Departemen',
  USERS: 'Manajemen Pengguna',
  ROLES: 'Role dan Permission',
  AI_CENTER: 'AI Integration Center',
  AI_TOKENS: 'Token dan Biaya AI',
  AUDIT: 'Audit Log',
  SETTINGS: 'Pengaturan Sistem',
  APPEARANCE: 'Tampilan Website',
  BACKUP: 'Backup dan Keamanan',
  PROFILE: 'Profil',
};

export const DEFAULT_UI_APPEARANCE: UiAppearanceConfig = {
  appName: 'ALTRATEX VOICE',
  groupName: 'Altratex Group',
  appTagline: 'Altratex Group Internal Reporting',
  browserTitle: 'ALTRATEX VOICE — Portal Pelaporan Internal',
  logoType: 'SHIELD',
  logoText: 'AV',
  logoImageUrl: '',
  footerText: 'ALTRATEX VOICE · Portal Pelaporan & Evaluasi Internal',

  primaryColor: '#0f172a',
  accentColor: '#1e3a8a',
  sidebarBgColor: '#0f172a',
  sidebarTextColor: '#f1f5f9',
  sidebarActiveBgColor: '#1e3a8a',
  topbarBgColor: '#ffffff',
  pageBgColor: '#f8fafc',
  cardBgColor: '#ffffff',
  cardBorderColor: '#e2e8f0',
  textColor: '#0f172a',
  borderRadius: 'rounded',
  fontFamily: 'jakarta',
  compactMode: false,

  heroHeadline: 'Transparansi, Investigasi, dan Pengawasan Lintas Perusahaan dalam Satu Kendali.',
  heroDescription:
    'Saluran resmi kritik, saran, dan pelaporan operasional dengan pemantauan SLA otomatis serta analisis manajemen berbasis AI yang dapat ditelusuri.',
  heroOverlayColor: '#0f172a',
  heroImageUrl: '/src/assets/images/corporate_headquarters_atrium_1796178405074.jpg',
  showHeroImage: true,
  showCompanyGridOnLogin: true,
  heroFooterLeft: 'Privasi Terjaga (Dukung Nama Samaran)',
  heroFooterRight: 'RBAC 5 Level & Audit Log Append-Only',
  loginTitle: 'Login your account',
  loginSubtitle: 'Suara anda, perubahan bersama',
  loginIdentifierLabel: 'Nama / Username',
  loginPasswordLabel: 'Password',
  loginButtonText: 'Login',
  registerLinkText: 'Daftar terlebih dahulu',
  registerTitle: 'Daftar Akun Baru',
  registerNote:
    'Untuk melindungi identitas karyawan, pendaftaran hanya memerlukan nama atau nama samaran dan password.',
  registerButtonText: 'Daftar & Masuk',

  executiveTitle: 'Dashboard Pengawasan & Analitik',
  employeeTitle: 'Ringkasan Pelaporan Karyawan',
  topBarCreateButtonLabel: 'Buat Laporan',
  welcomeBannerEnabled: false,
  welcomeBannerTitle: 'Pengumuman Manajemen',
  welcomeBannerMessage:
    'Sampaikan kritik, saran, atau kendala operasional secara objektif melalui portal resmi ini.',
  welcomeBannerTone: 'info',
  showKpiCards: true,
  showTrendCharts: true,
  showBreakdownCards: true,
  showComparisonTables: true,
  showFooter: true,

  menuLabels: { ...DEFAULT_MENU_LABELS },
  reportModalTitle: 'Buat Laporan Kritik, Saran, atau Masalah',
  reportModalSubtitle: 'ALTRATEX VOICE · Saluran Pelaporan Terenkripsi Lintas Unit',
  reportConfidentialLabel: 'Tandai sebagai laporan rahasia (dibatasi dari tampilan Admin umum)',
  reportSubmitButtonLabel: 'Kirim Laporan',
};

function sanitizeHexColor(val: unknown, fallback: string): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    return val.trim().toLowerCase();
  }
  return fallback;
}

function sanitizeImageUrl(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/src/') || trimmed.startsWith('/assets/')) {
    if (trimmed.includes('..') || /[\s"'<>]/.test(trimmed)) return fallback;
    return trimmed.slice(0, 400);
  }
  if (/^https?:\/\//i.test(trimmed)) {
    if (/[\s"'<>]/.test(trimmed)) return fallback;
    return trimmed.slice(0, 800);
  }
  if (/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) {
    return trimmed.slice(0, 350000);
  }
  return fallback;
}

function sanitizeBool(val: unknown, fallback: boolean): boolean {
  return typeof val === 'boolean' ? val : fallback;
}

function sanitizeStr(val: unknown, fallback: string, maxLen = 200): string {
  if (typeof val !== 'string') return fallback;
  const clean = sanitizeText(val, maxLen);
  return clean || fallback;
}

function sanitizeOptionalStr(val: unknown, fallback: string, maxLen = 200): string {
  if (typeof val !== 'string') return fallback;
  return sanitizeText(val, maxLen);
}

export function sanitizeUiAppearance(raw: unknown): UiAppearanceConfig {
  const input = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const d = DEFAULT_UI_APPEARANCE;

  const rawMenus =
    input.menuLabels && typeof input.menuLabels === 'object'
      ? (input.menuLabels as Record<string, unknown>)
      : {};
  const menuLabels: Record<string, string> = {};
  for (const [k, defLabel] of Object.entries(DEFAULT_MENU_LABELS)) {
    menuLabels[k] = sanitizeStr(rawMenus[k], defLabel, 48);
  }

  return {
    appName: sanitizeStr(input.appName, d.appName, 60),
    groupName: sanitizeStr(input.groupName, d.groupName, 60),
    appTagline: sanitizeOptionalStr(input.appTagline, d.appTagline, 120),
    browserTitle: sanitizeStr(input.browserTitle, d.browserTitle, 100),
    logoType:
      input.logoType === 'INITIALS' || input.logoType === 'IMAGE' || input.logoType === 'SHIELD'
        ? input.logoType
        : d.logoType,
    logoText: sanitizeStr(input.logoText, d.logoText, 4),
    logoImageUrl: sanitizeImageUrl(input.logoImageUrl, d.logoImageUrl),
    footerText: sanitizeOptionalStr(input.footerText, d.footerText, 140),

    primaryColor: sanitizeHexColor(input.primaryColor, d.primaryColor),
    accentColor: sanitizeHexColor(input.accentColor, d.accentColor),
    sidebarBgColor: sanitizeHexColor(input.sidebarBgColor, d.sidebarBgColor),
    sidebarTextColor: sanitizeHexColor(input.sidebarTextColor, d.sidebarTextColor),
    sidebarActiveBgColor: sanitizeHexColor(input.sidebarActiveBgColor, d.sidebarActiveBgColor),
    topbarBgColor: sanitizeHexColor(input.topbarBgColor, d.topbarBgColor),
    pageBgColor: sanitizeHexColor(input.pageBgColor, d.pageBgColor),
    cardBgColor: sanitizeHexColor(input.cardBgColor, d.cardBgColor),
    cardBorderColor: sanitizeHexColor(input.cardBorderColor, d.cardBorderColor),
    textColor: sanitizeHexColor(input.textColor, d.textColor),
    borderRadius:
      input.borderRadius === 'sharp' || input.borderRadius === 'soft' || input.borderRadius === 'rounded'
        ? input.borderRadius
        : d.borderRadius,
    fontFamily:
      input.fontFamily === 'inter' || input.fontFamily === 'system' || input.fontFamily === 'jakarta'
        ? input.fontFamily
        : d.fontFamily,
    compactMode: sanitizeBool(input.compactMode, d.compactMode),

    heroHeadline: sanitizeStr(input.heroHeadline, d.heroHeadline, 200),
    heroDescription: sanitizeOptionalStr(input.heroDescription, d.heroDescription, 400),
    heroOverlayColor: sanitizeHexColor(input.heroOverlayColor, d.heroOverlayColor),
    heroImageUrl: sanitizeImageUrl(input.heroImageUrl, d.heroImageUrl),
    showHeroImage: sanitizeBool(input.showHeroImage, d.showHeroImage),
    showCompanyGridOnLogin: sanitizeBool(input.showCompanyGridOnLogin, d.showCompanyGridOnLogin),
    heroFooterLeft: sanitizeOptionalStr(input.heroFooterLeft, d.heroFooterLeft, 80),
    heroFooterRight: sanitizeOptionalStr(input.heroFooterRight, d.heroFooterRight, 80),
    loginTitle: sanitizeStr(input.loginTitle, d.loginTitle, 80),
    loginSubtitle: sanitizeOptionalStr(input.loginSubtitle, d.loginSubtitle, 120),
    loginIdentifierLabel: sanitizeStr(input.loginIdentifierLabel, d.loginIdentifierLabel, 60),
    loginPasswordLabel: sanitizeStr(input.loginPasswordLabel, d.loginPasswordLabel, 60),
    loginButtonText: sanitizeStr(input.loginButtonText, d.loginButtonText, 40),
    registerLinkText: sanitizeStr(input.registerLinkText, d.registerLinkText, 60),
    registerTitle: sanitizeStr(input.registerTitle, d.registerTitle, 80),
    registerNote: sanitizeOptionalStr(input.registerNote, d.registerNote, 240),
    registerButtonText: sanitizeStr(input.registerButtonText, d.registerButtonText, 40),

    executiveTitle: sanitizeStr(input.executiveTitle, d.executiveTitle, 80),
    employeeTitle: sanitizeStr(input.employeeTitle, d.employeeTitle, 80),
    topBarCreateButtonLabel: sanitizeStr(input.topBarCreateButtonLabel, d.topBarCreateButtonLabel, 40),
    welcomeBannerEnabled: sanitizeBool(input.welcomeBannerEnabled, d.welcomeBannerEnabled),
    welcomeBannerTitle: sanitizeStr(input.welcomeBannerTitle, d.welcomeBannerTitle, 100),
    welcomeBannerMessage: sanitizeOptionalStr(input.welcomeBannerMessage, d.welcomeBannerMessage, 400),
    welcomeBannerTone:
      input.welcomeBannerTone === 'success' ||
      input.welcomeBannerTone === 'warning' ||
      input.welcomeBannerTone === 'neutral' ||
      input.welcomeBannerTone === 'info'
        ? input.welcomeBannerTone
        : d.welcomeBannerTone,
    showKpiCards: sanitizeBool(input.showKpiCards, d.showKpiCards),
    showTrendCharts: sanitizeBool(input.showTrendCharts, d.showTrendCharts),
    showBreakdownCards: sanitizeBool(input.showBreakdownCards, d.showBreakdownCards),
    showComparisonTables: sanitizeBool(input.showComparisonTables, d.showComparisonTables),
    showFooter: sanitizeBool(input.showFooter, d.showFooter),

    menuLabels,
    reportModalTitle: sanitizeStr(input.reportModalTitle, d.reportModalTitle, 100),
    reportModalSubtitle: sanitizeOptionalStr(input.reportModalSubtitle, d.reportModalSubtitle, 120),
    reportConfidentialLabel: sanitizeStr(input.reportConfidentialLabel, d.reportConfidentialLabel, 140),
    reportSubmitButtonLabel: sanitizeStr(input.reportSubmitButtonLabel, d.reportSubmitButtonLabel, 40),
  };
}

export function getUiAppearanceFromDb(): UiAppearanceConfig {
  const db = getDb();
  const row = db
    .prepare("SELECT value_json FROM system_settings WHERE key = 'ui_appearance'")
    .get() as { value_json: string } | undefined;
  if (!row) return { ...DEFAULT_UI_APPEARANCE, menuLabels: { ...DEFAULT_MENU_LABELS } };
  try {
    return sanitizeUiAppearance(JSON.parse(row.value_json));
  } catch {
    return { ...DEFAULT_UI_APPEARANCE, menuLabels: { ...DEFAULT_MENU_LABELS } };
  }
}
