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

export const APPEARANCE_PRESETS: Array<{
  id: string;
  name: string;
  description: string;
  patch: Partial<UiAppearanceConfig>;
}> = [
  {
    id: 'slate-navy',
    name: 'Altratex Navy (Default)',
    description: 'Gelap profesional slate & biru korporat klasik',
    patch: {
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
      heroOverlayColor: '#0f172a',
    },
  },
  {
    id: 'emerald-gov',
    name: 'Emerald Tata Kelola',
    description: 'Hijau zamrud tegas dengan latar abu-abu bersih',
    patch: {
      primaryColor: '#064e3b',
      accentColor: '#047857',
      sidebarBgColor: '#022c22',
      sidebarTextColor: '#ecfdf5',
      sidebarActiveBgColor: '#047857',
      topbarBgColor: '#ffffff',
      pageBgColor: '#f4f7f6',
      cardBgColor: '#ffffff',
      cardBorderColor: '#d1fae5',
      textColor: '#0f172a',
      heroOverlayColor: '#022c22',
    },
  },
  {
    id: 'ocean-indigo',
    name: 'Samudra Indigo',
    description: 'Biru laut modern dengan kontras tinggi',
    patch: {
      primaryColor: '#172554',
      accentColor: '#1d4ed8',
      sidebarBgColor: '#0f172a',
      sidebarTextColor: '#f8fafc',
      sidebarActiveBgColor: '#1d4ed8',
      topbarBgColor: '#ffffff',
      pageBgColor: '#f1f5f9',
      cardBgColor: '#ffffff',
      cardBorderColor: '#cbd5e1',
      textColor: '#0f172a',
      heroOverlayColor: '#172554',
    },
  },
  {
    id: 'graphite-amber',
    name: 'Grafit Eksekutif',
    description: 'Charcoal netral dengan aksen tembaga hangat',
    patch: {
      primaryColor: '#18181b',
      accentColor: '#b45309',
      sidebarBgColor: '#18181b',
      sidebarTextColor: '#f4f4f5',
      sidebarActiveBgColor: '#b45309',
      topbarBgColor: '#ffffff',
      pageBgColor: '#fafaf9',
      cardBgColor: '#ffffff',
      cardBorderColor: '#e4e4e7',
      textColor: '#18181b',
      heroOverlayColor: '#18181b',
    },
  },
];

const CACHE_KEY = 'altratex_ui_appearance_cache_v1';

export function mergeAppearance(raw?: Partial<UiAppearanceConfig> | null): UiAppearanceConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_UI_APPEARANCE,
      menuLabels: { ...DEFAULT_MENU_LABELS },
    };
  }
  return {
    ...DEFAULT_UI_APPEARANCE,
    ...raw,
    menuLabels: {
      ...DEFAULT_MENU_LABELS,
      ...(raw.menuLabels && typeof raw.menuLabels === 'object' ? raw.menuLabels : {}),
    },
  };
}

export function loadCachedAppearance(): UiAppearanceConfig {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return mergeAppearance(null);
    return mergeAppearance(JSON.parse(raw) as Partial<UiAppearanceConfig>);
  } catch {
    return mergeAppearance(null);
  }
}

export function saveCachedAppearance(config: UiAppearanceConfig): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage limits
  }
}

export function applyAppearanceToDocument(config: UiAppearanceConfig): void {
  if (typeof document === 'undefined') return;
  document.title = config.browserTitle || config.appName || 'ALTRATEX VOICE';

  const root = document.documentElement;
  root.style.setProperty('--ui-primary', config.primaryColor);
  root.style.setProperty('--ui-accent', config.accentColor);
  root.style.setProperty('--ui-sidebar-bg', config.sidebarBgColor);
  root.style.setProperty('--ui-sidebar-text', config.sidebarTextColor);
  root.style.setProperty('--ui-sidebar-active', config.sidebarActiveBgColor);
  root.style.setProperty('--ui-topbar-bg', config.topbarBgColor);
  root.style.setProperty('--ui-page-bg', config.pageBgColor);
  root.style.setProperty('--ui-card-bg', config.cardBgColor);
  root.style.setProperty('--ui-card-border', config.cardBorderColor);
  root.style.setProperty('--ui-text', config.textColor);
  root.style.setProperty(
    '--ui-radius',
    config.borderRadius === 'sharp' ? '2px' : config.borderRadius === 'soft' ? '14px' : '8px'
  );
  root.style.setProperty(
    '--ui-font-family',
    config.fontFamily === 'inter'
      ? '"Inter", "DM Sans", system-ui, sans-serif'
      : config.fontFamily === 'system'
      ? 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
      : '"DM Sans", system-ui, sans-serif'
  );
}
